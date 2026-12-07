"""API local usada pela interface Electron. Escuta so em 127.0.0.1."""

from __future__ import annotations

import asyncio
import logging
import os
import re
import shutil
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from clipcraft import __version__, setup_manager
from clipcraft.server.events import BusLogHandler, bus
from clipcraft.server.jobs import JobManager, LiveManager
from clipcraft.settings import Settings, load_settings, save_settings, templates_dir
from clipcraft.template import Template

logger = logging.getLogger("clipcraft")
TOKEN = os.getenv("CLIPCRAFT_TOKEN", "")
NAME_RE = re.compile(r"^[A-Za-z0-9_\-]{1,60}$")

jobs: JobManager
lives: LiveManager


@asynccontextmanager
async def lifespan(app: FastAPI):
    global jobs, lives
    bus.bind_loop(asyncio.get_running_loop())
    jobs = JobManager()
    lives = LiveManager(jobs)
    handler = BusLogHandler(jobs.add_log)
    handler.setFormatter(logging.Formatter("%(asctime)s  %(message)s", "%H:%M:%S"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    templates_dir()
    from clipcraft import fonts

    fonts.ensure_all_in_background()
    setup_manager.add_bin_to_path()
    setup_manager.tasks.publish = bus.publish
    # Liga o Ollama em segundo plano se ele já estiver instalado
    if setup_manager.ollama_exe() and not setup_manager.ollama_running():
        setup_manager.start_ollama()
    yield
    lives.stop_all()


app = FastAPI(title="ClipCraft", version=__version__, lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def check_token(request: Request, call_next):
    if TOKEN and request.method != "OPTIONS" and request.url.path != "/api/ping":
        given = request.headers.get("x-clipcraft-token") or request.query_params.get("token")
        if given != TOKEN:
            return JSONResponse({"detail": "não autorizado"}, status_code=401)
    return await call_next(request)


# ---------------- saude ----------------
@app.get("/api/ping")
def ping():
    return {"ok": True}


@app.get("/api/health")
def health():
    ov = setup_manager.overview()
    return {
        "version": __version__,
        "ffmpeg": ov["ffmpeg"]["path"],
        "ready": ov["ready"],
        "steps": ov["steps"],
        "output_dir": str(load_settings().resolved_output_dir()),
    }


# ---------------- instalação guiada ----------------
@app.get("/api/setup")
def setup_overview():
    return setup_manager.overview()


class ModelIn(BaseModel):
    model: str = Field(min_length=2, max_length=120, pattern=r"^[A-Za-z0-9._\-/:]+$")


def _task(t) -> dict:
    from dataclasses import asdict

    return asdict(t)


@app.post("/api/setup/all")
def setup_all():
    return _task(setup_manager.install_everything())


@app.post("/api/setup/ffmpeg")
def setup_ffmpeg():
    return _task(setup_manager.install_ffmpeg())


@app.post("/api/setup/ollama")
def setup_ollama():
    return _task(setup_manager.install_ollama())


@app.post("/api/setup/ollama/start")
def setup_ollama_start():
    return _task(setup_manager.start_ollama())


@app.post("/api/setup/models/pull")
def setup_pull(body: ModelIn):
    return _task(setup_manager.pull_model(body.model.strip()))


@app.post("/api/setup/models/select")
def setup_select(body: ModelIn):
    if not setup_manager.is_model_installed(body.model):
        raise HTTPException(400, "Esse modelo ainda não foi baixado.")
    if setup_manager.model_has_vision(body.model) is False:
        raise HTTPException(400, "Esse modelo só entende texto e não consegue analisar os frames.")
    s = load_settings()
    s.vision_model = body.model
    save_settings(s)
    return setup_manager.overview()


@app.post("/api/setup/models/delete")
def setup_delete(body: ModelIn):
    try:
        setup_manager.delete_model(body.model)
    except Exception as exc:
        raise HTTPException(400, str(exc))
    s = load_settings()
    if s.vision_model == body.model:
        s.vision_model = ""
        save_settings(s)
    return setup_manager.overview()


class WhisperIn(BaseModel):
    model: str


@app.post("/api/setup/whisper")
def setup_whisper(body: WhisperIn):
    if body.model not in {m["id"] for m in setup_manager.WHISPER_MODELS}:
        raise HTTPException(400, "Modelo de transcrição desconhecido.")
    return _task(setup_manager.download_whisper(body.model))


# ---------------- configuracoes ----------------
class SettingsIn(BaseModel):
    # Tudo opcional: só o que vier é alterado.
    cookies_browser: str | None = Field(None, pattern=r"^(|chrome|edge|firefox|brave|opera|vivaldi|chromium)$")
    text_model: str | None = Field(None, pattern=r"^[A-Za-z0-9._\-/:]*$")
    whisper_language: str | None = None
    output_dir: str | None = None
    keep_source_video: bool | None = None


@app.get("/api/settings")
def get_settings():
    return load_settings().public()


@app.put("/api/settings")
def put_settings(body: SettingsIn):
    new = load_settings().model_copy(update=body.model_dump(exclude_none=True))
    save_settings(new)
    return new.public()


@app.post("/api/settings/test")
def test_ai():
    """Manda uma imagem vermelha e pergunta a cor: confirma que o modelo enxerga."""
    import base64
    import io

    from PIL import Image

    from clipcraft.analyzer import get_client

    s = load_settings()
    if not s.vision_model:
        return {"ok": False, "error": "Escolha um modelo de visão primeiro."}
    buf = io.BytesIO()
    Image.new("RGB", (96, 96), (220, 20, 20)).save(buf, format="JPEG")
    img = base64.b64encode(buf.getvalue()).decode()
    try:
        if not s.base_url:
            setup_manager.ensure_ollama_running(60)
        client = get_client(s.api_key or "ollama", s.base_url or f"{setup_manager.OLLAMA_URL}/v1")
        r = client.chat.completions.create(
            model=s.vision_model,
            messages=[{"role": "user", "content": [
                {"type": "text", "text": "Qual é a cor desta imagem? Responda com uma palavra."},
                {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{img}"}},
            ]}],
            max_tokens=30,
            temperature=0,
        )
        reply = (r.choices[0].message.content or "").strip()
        sees = any(w in reply.lower() for w in ("vermelh", "red", "rojo"))
        return {"ok": True, "reply": reply, "sees": sees}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:400]}


# ---------------- YouTube ----------------
@app.get("/api/youtube")
def youtube_status():
    from clipcraft.downloader import has_youtube_session, js_runtimes

    return {
        "session": has_youtube_session(),
        "browser": load_settings().cookies_browser,
        "js_runtime": next(iter(js_runtimes())),
    }


@app.post("/api/youtube/test")
def youtube_test():
    """Tenta ler as informações de um vídeo público para ver se o YouTube libera."""
    import yt_dlp

    from clipcraft.downloader import _friendly, auth_options

    opts = {"quiet": True, "no_warnings": True, "skip_download": True, **auth_options()}
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info("https://www.youtube.com/watch?v=jNQXAC9IVRw", download=False)
        return {"ok": True, "title": info.get("title")}
    except Exception as exc:
        return {"ok": False, "error": str(_friendly(exc))[:400]}


# ---------------- câmera do streamer ----------------
class CameraIn(BaseModel):
    video: str
    at: float = -1  # segundo do vídeo (-1 = meio)


@app.post("/api/camera/detect")
def camera_detect(body: CameraIn):
    """Acha a câmera do streamer num vídeo (para testar ou marcar no estilo)."""
    from clipcraft.analyzer import get_client
    from clipcraft.camfinder import find_camera
    from clipcraft.utils import video_duration

    p = Path(body.video)
    if not p.exists():
        raise HTTPException(404, "Vídeo não encontrado.")
    s = load_settings()
    if not s.base_url and (not setup_manager.ollama_running() or not s.vision_model):
        raise HTTPException(400, "Ligue a IA em Ajustes para achar a câmera.")
    dur = video_duration(p)
    at = body.at if body.at >= 0 else dur / 2
    client = get_client(s.api_key or "ollama", s.base_url or f"{setup_manager.OLLAMA_URL}/v1")
    cam = find_camera(client, s.vision_model, p, max(0, at - 6), min(dur, at + 6))
    return {"found": cam is not None, "region": cam.model_dump() if cam else None, "at": at}


# ---------------- instrução de edição ----------------
class InstructionIn(BaseModel):
    text: str = Field(max_length=600)
    template: str = ""


@app.post("/api/instruction")
def instruction_preview(body: InstructionIn):
    """Mostra o que a IA entendeu da instrução antes de gerar."""
    from clipcraft.analyzer import get_client
    from clipcraft.instructions import parse_instruction
    from clipcraft.template import load_template

    s = load_settings()
    layout = "fullscreen"
    if body.template and NAME_RE.match(body.template):
        try:
            layout = load_template(templates_dir() / f"{body.template}.json").layout
        except Exception:
            pass
    client = None
    model = s.vision_model
    if setup_manager.ollama_running() and s.vision_model:
        client = get_client(s.api_key or "ollama", s.base_url or f"{setup_manager.OLLAMA_URL}/v1")
        model = setup_manager.resolve_text_model(s)
    return parse_instruction(client, model, body.text, layout).to_dict()


# ---------------- dúvidas ----------------
@app.get("/api/help")
def help_sections():
    from clipcraft import helpdesk

    return helpdesk.sections()


class AskIn(BaseModel):
    question: str = Field(min_length=2, max_length=500)


@app.post("/api/help/ask")
def help_ask(body: AskIn):
    from clipcraft import helpdesk

    s = load_settings()
    running = setup_manager.ollama_running()
    installed = [m["id"] for m in setup_manager.ollama_models()] if running else []
    return helpdesk.ask(body.question, setup_manager.OLLAMA_URL, installed, s.vision_model if running else "")


# ---------------- fontes ----------------
@app.get("/api/fonts")
def list_fonts():
    from clipcraft import fonts

    return fonts.catalog()


@app.get("/api/fonts/file/{name}")
def font_file(name: str):
    """O arquivo da fonte, para a prévia da interface ficar igual ao vídeo."""
    from clipcraft import fonts

    p = fonts.ensure_font(name)
    if not p:
        raise HTTPException(404, "Fonte não encontrada")
    return FileResponse(p, media_type="font/ttf", headers={"Cache-Control": "max-age=86400"})


# ---------------- vozes (narração) ----------------
@app.get("/api/voices")
def list_voices():
    from clipcraft import narrator

    return [{**v, "downloaded": narrator.is_voice_downloaded(v["id"])} for v in narrator.VOICES]


class VoiceIn(BaseModel):
    voice: str
    speed: float = 1.0
    text: str = ""


@app.post("/api/voices/download")
def download_voice(body: VoiceIn):
    from clipcraft import narrator

    narrator.voice_info(body.voice)

    def work(t):
        narrator.download_voice(body.voice, lambda f, msg: setup_manager.tasks.update(t, f, msg))
        t.message = "Voz pronta"

    return _task(setup_manager.tasks.run(f"voice:{body.voice}", f"Voz {body.voice}", work))


@app.post("/api/voices/sample")
def voice_sample(body: VoiceIn):
    """Gera uma amostra curta da voz e devolve o .wav."""
    import tempfile

    from clipcraft import narrator

    info = narrator.voice_info(body.voice)
    text = body.text.strip()[:300] or (
        "Olha só esse momento! Ninguém esperava que isso fosse acontecer." if body.voice.startswith("pt")
        else "Check this out! Nobody expected that to happen.")
    out = Path(tempfile.gettempdir()) / f"clipcraft-sample-{info['id']}.wav"
    try:
        narrator.synthesize(text, body.voice, out, body.speed)
    except Exception as exc:
        raise HTTPException(400, f"Não consegui gerar a voz: {exc}")
    return FileResponse(out, media_type="audio/wav")


# ---------------- imagem de exemplo (editor de templates) ----------------
@app.get("/api/frame")
def video_frame(path: str, at: float = -1):
    """Um frame do vídeo de exemplo, para marcar a câmera e pré-visualizar."""
    import hashlib
    import tempfile

    from clipcraft.clip_generator import grab_frame
    from clipcraft.utils import video_duration

    p = Path(path)
    if not p.is_file():
        raise HTTPException(404, "Vídeo não encontrado.")
    if at < 0:
        at = min(30.0, video_duration(p) * 0.3)
    key = hashlib.md5(f"{p}{p.stat().st_mtime}{at}".encode()).hexdigest()[:12]
    out = Path(tempfile.gettempdir()) / f"clipcraft-frame-{key}.jpg"
    if not out.exists():
        try:
            grab_frame(p, at, out)
        except Exception as exc:
            raise HTTPException(400, str(exc))
    return FileResponse(out, media_type="image/jpeg")


# ---------------- templates ----------------
def _tpl_path(name: str) -> Path:
    if not NAME_RE.match(name):
        raise HTTPException(400, "Nome inválido: use letras, números, - e _")
    return templates_dir() / f"{name}.json"


@app.get("/api/templates")
def list_templates():
    out = []
    for f in sorted(templates_dir().glob("*.json")):
        try:
            out.append(Template.model_validate_json(f.read_text(encoding="utf-8")).model_dump())
        except Exception as exc:
            logger.warning("Template inválido %s: %s", f.name, exc)
    return out


@app.put("/api/templates/{name}")
def save_template(name: str, tpl: Template):
    new_path = _tpl_path(tpl.name)
    old_path = _tpl_path(name)
    if tpl.name != name and new_path.exists():
        raise HTTPException(409, "Já existe um template com esse nome.")
    new_path.write_text(tpl.model_dump_json(indent=2), encoding="utf-8")
    if tpl.name != name and old_path.exists():
        old_path.unlink()
    return tpl.model_dump()


@app.delete("/api/templates/{name}")
def delete_template(name: str):
    p = _tpl_path(name)
    if len(list(templates_dir().glob("*.json"))) <= 1:
        raise HTTPException(400, "Mantenha pelo menos um template.")
    p.unlink(missing_ok=True)
    return {"ok": True}


# ---------------- jobs ----------------
class JobIn(BaseModel):
    source: str = Field(min_length=1)
    context: str = Field(min_length=2)
    template: str
    options: dict = Field(default_factory=dict)


def _check_source(src: str, what: str) -> str:
    src = (src or "").strip().strip('"')
    if not src:
        raise HTTPException(400, f"Falta {what}.")
    if not src.startswith(("http://", "https://")) and not Path(src).is_file():
        raise HTTPException(400, f"Não achei {what}: {src}")
    return src


@app.post("/api/jobs")
def create_job(body: JobIn):
    from clipcraft.template import load_template

    try:
        tpl = load_template(_tpl_path(body.template))
    except FileNotFoundError:
        raise HTTPException(400, "Template não encontrado.")
    src = _check_source(body.source, "o vídeo")
    opts = dict(body.options)
    if tpl.layout == "comparison":
        opts["second_source"] = _check_source(opts.get("second_source", ""), "o segundo vídeo (de baixo)")
    else:
        opts.pop("second_source", None)
    if opts.get("music_path"):
        if not Path(opts["music_path"]).is_file():
            raise HTTPException(400, "Não achei o arquivo da música.")
    return jobs.submit(src, body.context.strip(), body.template, opts).public()


@app.get("/api/jobs")
def list_jobs():
    return sorted((j.public() for j in jobs.jobs.values()), key=lambda j: j["created_at"], reverse=True)


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    if job_id not in jobs.jobs:
        raise HTTPException(404, "Job não encontrado")
    return jobs.jobs[job_id].public(with_logs=True)


@app.post("/api/jobs/{job_id}/cancel")
def cancel_job(job_id: str):
    if job_id not in jobs.jobs:
        raise HTTPException(404, "Job não encontrado")
    return jobs.cancel(job_id).public()


@app.post("/api/jobs/{job_id}/retry")
def retry_job(job_id: str):
    j = jobs.jobs.get(job_id)
    if not j:
        raise HTTPException(404, "Job não encontrado")
    return jobs.submit(j.source, j.context, j.template, j.options, origin=j.origin).public()


@app.delete("/api/jobs/{job_id}")
def delete_job(job_id: str):
    try:
        jobs.delete(job_id)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"ok": True}


@app.delete("/api/jobs/{job_id}/clips/{file}")
def delete_clip(job_id: str, file: str):
    if job_id not in jobs.jobs:
        raise HTTPException(404, "Job não encontrado")
    jobs.delete_clip(job_id, file)
    return {"ok": True}


@app.get("/media/{job_id}/{file}")
def media(job_id: str, file: str):
    j = jobs.jobs.get(job_id)
    if not j or not j.output_dir:
        raise HTTPException(404)
    base = (Path(j.output_dir) / "clips").resolve()
    path = (base / file).resolve()
    if base not in path.parents or not path.is_file():
        raise HTTPException(404)
    return FileResponse(path)


# ---------------- lives ----------------
class LiveIn(BaseModel):
    url: str = Field(min_length=8)
    context: str = Field(min_length=2)
    template: str
    segment_minutes: float = Field(default=5, ge=1, le=60)
    options: dict = Field(default_factory=dict)


@app.post("/api/lives")
def start_live(body: LiveIn):
    from dataclasses import asdict

    return asdict(lives.start(body.url.strip(), body.context.strip(), body.template,
                              body.options, body.segment_minutes))


@app.get("/api/lives")
def list_lives():
    from dataclasses import asdict

    return sorted((asdict(s) for s in lives.sessions.values()), key=lambda s: s["started_at"], reverse=True)


@app.post("/api/lives/{sid}/stop")
def stop_live(sid: str):
    from dataclasses import asdict

    if sid not in lives.sessions:
        raise HTTPException(404)
    return asdict(lives.stop(sid))


# ---------------- tempo real ----------------
@app.websocket("/ws")
async def ws(socket: WebSocket):
    if TOKEN and socket.query_params.get("token") != TOKEN:
        await socket.close(code=4401)
        return
    await socket.accept()
    q = bus.subscribe()
    try:
        while True:
            msg = await q.get()
            await socket.send_text(msg)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        bus.unsubscribe(q)
