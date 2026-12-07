"""Teste de ponta a ponta da API, sem chave de IA e sem internet.

Sobe uma IA falsa (compatível com OpenAI) e o servidor do ClipCraft numa pasta
temporária, cria um job com legendas e confere se o clipe sai renderizado.
Também testa as legendas palavra por palavra com uma transcrição falsa.

Uso: python tests/test_e2e.py
"""

import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def start_mock_ai(port: int) -> None:
    import uvicorn
    from fastapi import FastAPI, Request

    app = FastAPI()

    @app.post("/v1/chat/completions")
    async def chat(req: Request):
        body = await req.json()
        content = body["messages"][0]["content"]
        text = content[0]["text"] if isinstance(content, list) else content
        m = re.search(r"\(1 ≈ ([\d.]+)s", text)  # varredura em grade (analyzer.analyze_window)
        if m:
            s = float(m.group(1))
            # dois trechos separados (0–8 s e 16–20 s) para o ranking ter 2 momentos
            answer = json.dumps({"relevant": int(s // 8) % 2 == 0, "score": 8.5 if s < 8 else 7.5, "tiles": [1, 2]})
        elif "WEBCAM" in text:  # câmera do streamer (camfinder): canto de cima à esquerda
            answer = json.dumps({"found": True, "box": [0, 0, 300, 300]})
        elif "diga o que esta grade" in text:  # motivo dos escolhidos (describe_moment)
            answer = json.dumps({"reason": "carro batendo na parede"})
        elif "narrador" in text:
            answer = "Olha só que momento incrível, ninguém esperava por isso!"
        else:
            answer = "ok"
        return {"id": "x", "object": "chat.completion", "created": 0, "model": body["model"],
                "choices": [{"index": 0, "message": {"role": "assistant", "content": answer}, "finish_reason": "stop"}]}

    threading.Thread(target=uvicorn.run, args=(app,), kwargs={"port": port, "log_level": "warning"}, daemon=True).start()


def make_video(path: Path, src: str = "testsrc2=size=1280x720:rate=30:duration=20") -> None:
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", src,
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=20", "-shortest",
                    "-c:v", "libx264", "-c:a", "aac", str(path)], check=True)


def test_captions(tmp: Path, video: Path) -> None:
    from clipcraft.clip_generator import render_clip
    from clipcraft.template import Template
    from clipcraft.transcriber import Transcription, TranscriptionSegment, Word

    t = Template(name="cap")
    t.captions.enabled = True
    t.captions.mode = "word"
    txt = "olha esse carro voando pela pista agora mesmo que loucura"
    words = [Word(w, i * 0.5, i * 0.5 + 0.4) for i, w in enumerate(txt.split())]
    tr = Transcription([TranscriptionSegment(0, 0, 5, txt, words)], "pt")
    out = render_clip(video, tmp / "legenda teste.mp4", 0, 5, t, tr)
    assert out.exists() and out.stat().st_size > 10_000
    print("ok  legendas palavra por palavra")


def main() -> int:
    tmp = Path(tempfile.mkdtemp(prefix="clipcraft-e2e-"))
    video = tmp / "video.mp4"
    make_video(video)
    video2 = tmp / "video2.mp4"
    make_video(video2, "mandelbrot=size=1280x720:rate=30,trim=duration=20")
    music = tmp / "musica.mp3"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=300:duration=3", str(music)], check=True)
    test_captions(tmp, video)

    ai_port, port, token = free_port(), free_port(), "teste"
    start_mock_ai(ai_port)
    env = {**os.environ, "CLIPCRAFT_TOKEN": token}
    # Aponta para a IA falsa (o app normalmente usa o Ollama local)
    (tmp / "data").mkdir()
    (tmp / "data" / "settings.json").write_text(json.dumps({
        "api_key": "falsa", "base_url": f"http://127.0.0.1:{ai_port}/v1",
        "vision_model": "mock", "whisper_model": "tiny"}), encoding="utf-8")
    server = subprocess.Popen([sys.executable, "-m", "clipcraft.server", "--port", str(port), "--data", str(tmp / "data")],
                              cwd=ROOT, env=env)
    base = f"http://127.0.0.1:{port}"
    headers = {"x-clipcraft-token": token, "Content-Type": "application/json"}

    def call(method: str, path: str, body=None):
        req = urllib.request.Request(base + path, method=method, headers=headers,
                                     data=json.dumps(body).encode() if body is not None else None)
        with urllib.request.urlopen(req) as r:
            return json.loads(r.read())

    try:
        for _ in range(60):
            try:
                call("GET", "/api/ping")
                break
            except Exception:
                time.sleep(0.5)

        try:
            urllib.request.urlopen(base + "/api/health")
            raise AssertionError("aceitou pedido sem token")
        except urllib.error.HTTPError as e:
            assert e.code == 401
        print("ok  token obrigatório")

        assert call("POST", "/api/settings/test")["ok"]
        print("ok  teste de conexão com a IA")

        templates = {t["name"]: t for t in call("GET", "/api/templates")}
        assert {"gameplay_tela_cheia", "live_gameplay", "comparacao", "ranking"} <= set(templates), templates.keys()
        print("ok  4 templates de exemplo")

        # Sem o segundo vídeo, a comparação deve ser recusada
        try:
            call("POST", "/api/jobs", {"source": str(video), "context": "x carros", "template": "comparacao", "options": {}})
            raise AssertionError("aceitou comparação sem 2º vídeo")
        except urllib.error.HTTPError as e:
            assert e.code == 400

        base_opts = {"top_k": 1, "interval": 2, "window": 6, "stride": 6, "use_audio": False,
                     "music_path": str(music), "music_volume": 0.2}
        cases = [
            ("gameplay_tela_cheia", {}),  # narração com voz + legenda + música
            ("live_gameplay", {}),
            ("comparacao", {"second_source": str(video2), "top_label": "GTA 5", "bottom_label": "GTA 6",
                            "instruction": "primeiro o de cima toca e o de baixo fica parado, depois o de baixo toca"}),
            ("ranking", {"top_k": 3}),  # vários momentos num Short só
        ]
        for name, extra in cases:
            job = call("POST", "/api/jobs", {"source": str(video), "context": "carros batendo", "template": name,
                                             "options": {**base_opts, **extra}})
            for _ in range(400):
                job = call("GET", f"/api/jobs/{job['id']}")
                if job["status"] in ("done", "error", "cancelled"):
                    break
                time.sleep(1)
            assert job["status"] == "done", f"{name}: {job['message']}"
            assert job["clips"], f"{name}: nenhum clipe gerado"
            c = job["clips"][0]
            clip = Path(job["output_dir"]) / "clips" / c["file"]
            probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height",
                                    "-of", "csv=p=0", str(clip)], capture_output=True, text=True).stdout
            assert "1080,1920" in probe and "audio" in probe, probe
            if extra.get("instruction"):
                dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0",
                                            str(clip)], capture_output=True, text=True).stdout)
                assert dur >= 1.8 * (c["end"] - c["start"]), f"um de cada vez deveria dobrar a duração: {dur}"
                print(f"ok  instrução: um vídeo de cada vez ({dur:.1f}s)")
            urllib.request.urlopen(f"{base}/media/{job['id']}/{clip.name}?token={token}").read(100)
            extra_info = f" · narração: {c['narration']!r}" if c.get("narration") else ""
            if name == "ranking":
                assert len(job["clips"]) == 1 and c["reason"].startswith("1. "), c
                extra_info = f" · {c['reason']}"
            print(f"ok  {name}: Short 1080x1920 com áudio{extra_info}")
    finally:
        server.terminate()

    print("\nTodos os testes passaram!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
