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

from clipcraft import __version__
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
    s = load_settings()
    whisper_cache = Path.home() / ".cache" / "whisper"
    cached = sorted(p.stem for p in whisper_cache.glob("*.pt")) if whisper_cache.exists() else []
    return {
        "version": __version__,
        "ffmpeg": shutil.which("ffmpeg"),
        "ffprobe": shutil.which("ffprobe"),
        "has_api_key": bool(s.api_key) or bool(s.base_url),
        "whisper_cached": cached,
        "output_dir": str(s.resolved_output_dir()),
    }


# ---------------- configuracoes ----------------
class SettingsIn(BaseModel):
    api_key: str | None = None  # None = manter a atual
    base_url: str = ""
    vision_model: str = "gpt-4o-mini"
    whisper_model: str = "base"
    whisper_language: str = ""
    output_dir: str = ""
    keep_source_video: bool = True


@app.get("/api/settings")
def get_settings():
    return load_settings().public()


@app.put("/api/settings")
def put_settings(body: SettingsIn):
    cur = load_settings()
    data = body.model_dump()
    if data["api_key"] is None:
        data["api_key"] = cur.api_key
    new = Settings(**data)
    save_settings(new)
    return new.public()


@app.post("/api/settings/test")
def test_ai():
    from clipcraft.analyzer import get_client

    s = load_settings()
    try:
        client = get_client(s.api_key or None, s.base_url or None)
        r = client.chat.completions.create(
            model=s.vision_model,
            messages=[{"role": "user", "content": "Responda só: ok"}],
            max_tokens=5,
        )
        return {"ok": True, "reply": (r.choices[0].message.content or "").strip()}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:400]}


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


@app.post("/api/jobs")
def create_job(body: JobIn):
    src = body.source.strip().strip('"')
    if not src.startswith(("http://", "https://")) and not Path(src).exists():
        raise HTTPException(400, "Arquivo não encontrado.")
    try:
        return jobs.submit(src, body.context.strip(), body.template, body.options).public()
    except FileNotFoundError:
        raise HTTPException(400, "Template não encontrado.")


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
