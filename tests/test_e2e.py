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
        m = re.search(r"entre ([\d.]+)s e ([\d.]+)s", text)
        if m:
            s, e = float(m.group(1)), float(m.group(2))
            answer = json.dumps({"relevant": s < 12, "score": 8.5, "reason": f"trecho {s:.0f}s",
                                 "suggested_start": s, "suggested_end": e})
        else:
            answer = "ok"
        return {"id": "x", "object": "chat.completion", "created": 0, "model": body["model"],
                "choices": [{"index": 0, "message": {"role": "assistant", "content": answer}, "finish_reason": "stop"}]}

    threading.Thread(target=uvicorn.run, args=(app,), kwargs={"port": port, "log_level": "warning"}, daemon=True).start()


def make_video(path: Path) -> None:
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=20",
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

        tpl = call("GET", "/api/templates")[0]
        job = call("POST", "/api/jobs", {"source": str(video), "context": "carros batendo", "template": tpl["name"],
                                         "options": {"top_k": 2, "interval": 2, "window": 6, "stride": 6, "use_audio": False}})
        for _ in range(180):
            job = call("GET", f"/api/jobs/{job['id']}")
            if job["status"] in ("done", "error", "cancelled"):
                break
            time.sleep(1)
        assert job["status"] == "done", job["message"]
        assert job["clips"], "nenhum clipe gerado"
        clip = Path(job["output_dir"]) / "clips" / job["clips"][0]["file"]
        assert clip.exists()
        urllib.request.urlopen(f"{base}/media/{job['id']}/{clip.name}?token={token}").read(100)
        print(f"ok  job completo: {len(job['clips'])} clipe(s)")
    finally:
        server.terminate()

    print("\nTodos os testes passaram!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
