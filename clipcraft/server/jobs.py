"""Fila de jobs de corte e sessoes de live."""

from __future__ import annotations

import json
import logging
import queue
import shutil
import threading
import time
import uuid
from dataclasses import asdict, dataclass, field
from pathlib import Path

from clipcraft.downloader import YouTubeLoginRequired
from clipcraft.live_recorder import LiveRecorder, RecordingConfig
from clipcraft.pipeline import STAGES, PipelineCancelled, PipelineConfig, is_url, run_pipeline
from clipcraft.server.events import bus, set_current_job
from clipcraft.settings import data_dir, load_settings, templates_dir
from clipcraft import setup_manager
from clipcraft.template import load_template

logger = logging.getLogger("clipcraft")


def _new_id() -> str:
    return time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:4]


@dataclass
class JobOptions:
    top_k: int = 5
    score_threshold: float = 6.0
    interval: float = 2.0
    window: float = 10.0
    stride: float = 5.0
    use_audio: bool = True
    second_source: str = ""  # comparação: vídeo de baixo
    music_path: str = ""
    music_volume: float = 0.15
    narration_mode: str = "ai"  # ai | fixed
    narration_text: str = ""
    search_mode: str = "auto"  # auto | speech | visual | both
    top_label: str = ""
    bottom_label: str = ""
    title_text: str = ""  # título na tela (vazio = a IA escreve, se o template pedir)
    instruction: str = ""  # instrução de edição livre (vira um EditPlan)


@dataclass
class Job:
    id: str
    source: str
    context: str
    template: str
    options: dict
    title: str = ""
    origin: str = "manual"  # manual | live:<id>
    status: str = "queued"  # queued | running | done | error | cancelled
    stage: str = ""
    stage_progress: float = 0.0
    progress: float = 0.0  # 0..1 geral
    message: str = "Na fila"
    error: str | None = None
    error_code: str | None = None  # ex.: "youtube_login" (a interface mostra o botão certo)
    created_at: float = field(default_factory=time.time)
    finished_at: float | None = None
    output_dir: str = ""
    clips: list[dict] = field(default_factory=list)
    logs: list[str] = field(default_factory=list)

    def public(self, with_logs: bool = False) -> dict:
        d = asdict(self)
        if not with_logs:
            d.pop("logs")
        return d


class JobManager:
    def __init__(self) -> None:
        self.jobs: dict[str, Job] = {}
        self._cancel: dict[str, threading.Event] = {}
        self._q: queue.Queue[str] = queue.Queue()
        self._lock = threading.RLock()
        self._file = data_dir() / "jobs.json"
        self._load()
        threading.Thread(target=self._worker, daemon=True).start()

    # ---------- persistencia ----------
    def _load(self) -> None:
        if not self._file.exists():
            return
        try:
            for raw in json.loads(self._file.read_text(encoding="utf-8")):
                job = Job(**raw)
                if job.status in ("queued", "running"):
                    job.status = "error"
                    job.error = "Interrompido: o app foi fechado durante o processamento."
                    job.message = job.error
                self.jobs[job.id] = job
        except Exception:
            logger.exception("Não consegui ler jobs.json")

    def _save(self) -> None:
        with self._lock:
            data = [j.public(with_logs=True) for j in self.jobs.values()]
        tmp = self._file.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(self._file)

    def _emit(self, job: Job) -> None:
        bus.publish("job", job.public())

    # ---------- API ----------
    def submit(self, source: str, context: str, template: str, options: dict, origin: str = "manual") -> Job:
        load_template(templates_dir() / f"{template}.json")  # valida cedo
        opts = asdict(JobOptions(**{k: v for k, v in options.items() if k in JobOptions.__dataclass_fields__}))
        job = Job(
            id=_new_id(), source=source, context=context, template=template, options=opts,
            title=source if is_url(source) else Path(source).name, origin=origin,
        )
        if opts.get("second_source"):
            sec = opts["second_source"]
            job.title += " × " + (sec if is_url(sec) else Path(sec).name)
        with self._lock:
            self.jobs[job.id] = job
            self._cancel[job.id] = threading.Event()
        self._save()
        self._emit(job)
        self._q.put(job.id)
        return job

    def cancel(self, job_id: str) -> Job:
        job = self.jobs[job_id]
        if job.status in ("queued", "running"):
            self._cancel.setdefault(job_id, threading.Event()).set()
            if job.status == "queued":
                self._finish(job, "cancelled", "Cancelado")
            else:
                job.message = "Cancelando..."
                self._emit(job)
        return job

    def delete(self, job_id: str) -> None:
        job = self.jobs.get(job_id)
        if not job:
            return
        if job.status in ("queued", "running"):
            raise ValueError("Cancele o job antes de apagar.")
        with self._lock:
            self.jobs.pop(job_id, None)
        if job.output_dir:
            shutil.rmtree(job.output_dir, ignore_errors=True)
        self._save()
        bus.publish("job_deleted", {"id": job_id})

    def delete_clip(self, job_id: str, file: str) -> None:
        job = self.jobs[job_id]
        clips_dir = Path(job.output_dir) / "clips"
        for c in list(job.clips):
            if c["file"] == file:
                (clips_dir / c["file"]).unlink(missing_ok=True)
                if c.get("thumbnail"):
                    (clips_dir / c["thumbnail"]).unlink(missing_ok=True)
                job.clips.remove(c)
        self._save()
        self._emit(job)

    def add_log(self, job_id: str, level: str, line: str) -> None:
        job = self.jobs.get(job_id)
        if not job:
            return
        job.logs.append(line)
        del job.logs[:-300]
        bus.publish("log", {"job_id": job_id, "level": level, "line": line})

    # ---------- worker ----------
    def _finish(self, job: Job, status: str, message: str, error: str | None = None, code: str | None = None) -> None:
        job.status = status
        job.message = message
        job.error = error
        job.error_code = code
        job.finished_at = time.time()
        if status == "done":
            job.progress = 1.0
        self._save()
        self._emit(job)

    def _worker(self) -> None:
        while True:
            job_id = self._q.get()
            job = self.jobs.get(job_id)
            if not job or job.status != "queued":
                continue
            self._run(job)

    def _run(self, job: Job) -> None:
        set_current_job(job.id)
        settings = load_settings()
        job.status = "running"
        job.output_dir = str(settings.resolved_output_dir() / job.id)
        job.message = "Começando..."
        self._save()
        self._emit(job)

        last_emit = [0.0]

        def progress(stage: str, frac: float, msg: str) -> None:
            idx = STAGES.index(stage) if stage in STAGES else 0
            job.stage, job.stage_progress, job.message = stage, frac, msg
            job.progress = (idx + frac) / len(STAGES)
            now = time.time()
            if now - last_emit[0] > 0.3 or frac in (0, 1):
                last_emit[0] = now
                self._emit(job)

        try:
            template = load_template(templates_dir() / f"{job.template}.json")
            o = job.options
            if not settings.base_url:  # IA local: garante Ollama ligado e modelo baixado
                if not settings.vision_model:
                    raise RuntimeError("Escolha um modelo de visão em Configurar.")
                job.message = "Ligando a IA local…"
                self._emit(job)
                setup_manager.ensure_ollama_running(60)
                if not setup_manager.is_model_installed(settings.vision_model):
                    raise RuntimeError(f"O modelo {settings.vision_model} não está baixado. Baixe em Configurar.")
                if setup_manager.model_has_vision(settings.vision_model) is False:
                    raise RuntimeError(f"O modelo {settings.vision_model} não enxerga imagens. Escolha um modelo de visão em Configurar.")
            cfg = PipelineConfig(
                source=job.source,
                context=job.context,
                template=template,
                output_dir=Path(job.output_dir),
                model=settings.vision_model,
                text_model=setup_manager.resolve_text_model(settings) if not settings.base_url else None,
                api_key=settings.api_key or "ollama",
                base_url=settings.base_url or f"{setup_manager.OLLAMA_URL}/v1",
                whisper_model=settings.whisper_model or template.whisper_model,
                whisper_language=template.whisper_language or settings.whisper_language or None,
                use_audio=bool(o.get("use_audio", True)),
                interval=float(o["interval"]),
                window=float(o["window"]),
                stride=float(o["stride"]),
                top_k=int(o["top_k"]),
                score_threshold=float(o["score_threshold"]),
                second_source=o.get("second_source") or None,
                music_path=o.get("music_path") or None,
                music_volume=float(o.get("music_volume", 0.15)),
                narration_mode=o.get("narration_mode", "ai"),
                narration_text=o.get("narration_text", ""),
                search_mode=o.get("search_mode", "auto"),
                top_label=o.get("top_label", ""),
                bottom_label=o.get("bottom_label", ""),
                title_text=o.get("title_text", ""),
                instruction=o.get("instruction", ""),
                keep_video=settings.keep_source_video,
                cancel_event=self._cancel.setdefault(job.id, threading.Event()),
            )
            result = run_pipeline(cfg, progress)
            job.clips = [c.to_dict() for c in result.clips]
            msg = f"{len(job.clips)} clipe(s) gerado(s)" if job.clips else \
                "Nenhum trecho combinou com o contexto. Tente baixar a nota mínima."
            self._finish(job, "done", msg)
        except PipelineCancelled:
            self._finish(job, "cancelled", "Cancelado")
        except YouTubeLoginRequired as exc:
            self._finish(job, "error", str(exc), str(exc), code="youtube_login")
        except Exception as exc:
            logger.exception("Job %s falhou", job.id)
            self._finish(job, "error", f"Erro: {exc}", str(exc))
        finally:
            set_current_job(None)


@dataclass
class LiveSession:
    id: str
    url: str
    context: str
    template: str
    options: dict
    segment_minutes: float
    status: str = "recording"  # recording | stopping | stopped | error
    error: str | None = None
    started_at: float = field(default_factory=time.time)
    stopped_at: float | None = None
    segments: int = 0
    job_ids: list[str] = field(default_factory=list)


class LiveManager:
    def __init__(self, jobs: JobManager) -> None:
        self.jobs = jobs
        self.sessions: dict[str, LiveSession] = {}
        self._rec: dict[str, LiveRecorder] = {}

    def _emit(self, s: LiveSession) -> None:
        bus.publish("live", asdict(s))

    def start(self, url: str, context: str, template: str, options: dict, segment_minutes: float) -> LiveSession:
        load_template(templates_dir() / f"{template}.json")
        s = LiveSession(id=_new_id(), url=url, context=context, template=template,
                        options=options, segment_minutes=segment_minutes)
        out = load_settings().resolved_output_dir() / f"live-{s.id}"

        def on_segment(path: Path) -> None:
            s.segments += 1
            job = self.jobs.submit(str(path), context, template, options, origin=f"live:{s.id}")
            job.title = f"Live · parte {s.segments}"
            s.job_ids.append(job.id)
            self._emit(s)

        def on_stop(error: str | None) -> None:
            s.status = "error" if error else "stopped"
            s.error = error
            s.stopped_at = time.time()
            self._emit(s)

        rec = LiveRecorder(RecordingConfig(url=url, output_dir=out, segment_minutes=segment_minutes,
                                           on_segment=on_segment, on_stop=on_stop))
        self.sessions[s.id] = s
        self._rec[s.id] = rec
        rec.start()
        self._emit(s)
        return s

    def stop(self, sid: str) -> LiveSession:
        s = self.sessions[sid]
        if s.status == "recording":
            s.status = "stopping"
            self._rec[sid].stop()
            self._emit(s)
        return s

    def stop_all(self) -> None:
        for sid, s in self.sessions.items():
            if s.status == "recording":
                self._rec[sid].stop()
