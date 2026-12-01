"""Instalação guiada de tudo o que o app precisa, com progresso para a interface.

- ffmpeg/ffprobe: baixa uma versão portátil para <data>/bin (sem admin).
- Ollama: detecta, instala (instalador oficial, modo silencioso) e inicia.
- Modelos de visão: baixa pelo próprio Ollama (/api/pull) mostrando o progresso.
- Whisper: baixa o modelo de transcrição para ~/.cache/whisper.

Cada instalação vira uma "tarefa" com id (ex.: "ffmpeg", "model:qwen3-vl:8b-instruct")
publicada no barramento de eventos como {"type": "setup", ...}.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Callable

import requests

from clipcraft.settings import data_dir, load_settings, save_settings

logger = logging.getLogger("clipcraft")

OLLAMA_URL = os.getenv("OLLAMA_HOST_URL", "http://127.0.0.1:11434")
OLLAMA_SETUP_URL = "https://ollama.com/download/OllamaSetup.exe"
FFMPEG_ZIP_URL = "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip"
NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0

# Modelos de visão oferecidos na interface (tags do Ollama).
VISION_MODELS = [
    {
        "id": "qwen3-vl:2b-instruct",
        "name": "Qwen3-VL 2B",
        "size_gb": 1.9,
        "tier": "Rápido · PC simples",
        "description": "O mais rápido e leve. Bom para PCs sem placa de vídeo dedicada.",
    },
    {
        "id": "qwen3-vl:4b-instruct",
        "name": "Qwen3-VL 4B",
        "size_gb": 3.3,
        "tier": "Equilibrado",
        "description": "Bom equilíbrio entre velocidade e acerto. Placa de vídeo com 6 GB ou mais.",
    },
    {
        "id": "qwen3-vl:8b-instruct",
        "name": "Qwen3-VL 8B",
        "size_gb": 6.1,
        "tier": "Mais preciso · PC forte",
        "recommended": True,
        "description": "O que mais acerta. Ideal com placa de vídeo de 8 GB ou mais.",
    },
    {
        "id": "gemma3:4b",
        "name": "Gemma 3 4B",
        "size_gb": 3.3,
        "tier": "Alternativa",
        "description": "Modelo do Google. Uma segunda opção se o Qwen não for bem no seu tipo de vídeo.",
    },
]
DEFAULT_VISION_MODEL = "qwen3-vl:8b-instruct"

WHISPER_MODELS = [
    {"id": "tiny", "name": "Tiny", "size_mb": 75, "description": "Muito rápido, erra mais."},
    {"id": "base", "name": "Base", "size_mb": 140, "description": "Rápido e bom para legendas.", "recommended": True},
    {"id": "small", "name": "Small", "size_mb": 465, "description": "Mais preciso, um pouco mais lento."},
    {"id": "medium", "name": "Medium", "size_mb": 1500, "description": "Muito preciso. Melhor com placa de vídeo."},
    {"id": "turbo", "name": "Turbo", "size_mb": 1600, "description": "Quase o melhor, bem mais rápido que o large."},
]


# ---------------------------------------------------------------- tarefas
@dataclass
class Task:
    id: str
    label: str
    status: str = "running"  # running | done | error
    progress: float | None = None  # None = sem porcentagem
    message: str = ""
    error: str | None = None
    started_at: float = field(default_factory=time.time)


class Tasks:
    def __init__(self) -> None:
        self.items: dict[str, Task] = {}
        self._lock = threading.Lock()
        self.publish: Callable[[str, dict], None] = lambda kind, data: None

    def _emit(self, t: Task) -> None:
        self.publish("setup", asdict(t))

    def run(self, task_id: str, label: str, fn: Callable[[Task], None]) -> Task:
        """Roda fn numa thread. Se a mesma tarefa já estiver rodando, devolve ela."""
        with self._lock:
            cur = self.items.get(task_id)
            if cur and cur.status == "running":
                return cur
            t = Task(id=task_id, label=label, message="Começando…")
            self.items[task_id] = t
        self._emit(t)

        def target() -> None:
            try:
                fn(t)
                t.status, t.progress = "done", 1.0
                if not t.message or t.message == "Começando…":
                    t.message = "Pronto"
            except Exception as exc:
                logger.exception("Falha em %s", task_id)
                t.status, t.error, t.message = "error", str(exc), f"Erro: {exc}"
            self._emit(t)

        threading.Thread(target=target, daemon=True).start()
        return t

    def update(self, t: Task, progress: float | None, message: str) -> None:
        t.progress, t.message = progress, message
        now = time.time()
        if now - getattr(t, "_last", 0) > 0.25 or progress in (0, 1):
            t._last = now  # type: ignore[attr-defined]
            self._emit(t)


tasks = Tasks()


def _download(url: str, dest: Path, t: Task, label: str, sha256: str | None = None) -> Path:
    """Baixa url para dest mostrando progresso; usa arquivo .part até terminar."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_suffix(dest.suffix + ".part")
    h = hashlib.sha256()
    with requests.get(url, stream=True, timeout=30, headers={"User-Agent": "ClipCraft"}) as r:
        r.raise_for_status()
        total = int(r.headers.get("content-length") or 0)
        done = 0
        with open(part, "wb") as f:
            for chunk in r.iter_content(1024 * 512):
                f.write(chunk)
                h.update(chunk)
                done += len(chunk)
                if total:
                    tasks.update(t, done / total, f"{label}: {done / 1e6:.0f} de {total / 1e6:.0f} MB")
                else:
                    tasks.update(t, None, f"{label}: {done / 1e6:.0f} MB")
    if sha256 and h.hexdigest() != sha256:
        part.unlink(missing_ok=True)
        raise RuntimeError("O arquivo baixado veio corrompido. Tente de novo.")
    part.replace(dest)
    return dest


# ---------------------------------------------------------------- ffmpeg
def bin_dir() -> Path:
    return data_dir() / "bin"


def add_bin_to_path() -> None:
    """Deixa o ffmpeg portátil visível para o app, yt-dlp e subprocessos."""
    b = str(bin_dir())
    if b not in os.environ.get("PATH", "").split(os.pathsep):
        os.environ["PATH"] = b + os.pathsep + os.environ.get("PATH", "")


def ffmpeg_status() -> dict:
    add_bin_to_path()
    ff, fp = shutil.which("ffmpeg"), shutil.which("ffprobe")
    return {"installed": bool(ff and fp), "path": ff, "portable": bool(ff and str(bin_dir()) in ff)}


def install_ffmpeg() -> Task:
    def work(t: Task) -> None:
        if sys.platform != "win32":
            raise RuntimeError("Instale o ffmpeg pelo gerenciador de pacotes do sistema (brew/apt).")
        tmp = Path(tempfile.mkdtemp(prefix="clipcraft-ffmpeg-"))
        try:
            z = _download(FFMPEG_ZIP_URL, tmp / "ffmpeg.zip", t, "Baixando ffmpeg")
            tasks.update(t, None, "Extraindo…")
            bin_dir().mkdir(parents=True, exist_ok=True)
            with zipfile.ZipFile(z) as zf:
                for name in zf.namelist():
                    base = name.rsplit("/", 1)[-1]
                    if base in ("ffmpeg.exe", "ffprobe.exe") and "/bin/" in name:
                        with zf.open(name) as src, open(bin_dir() / base, "wb") as dst:
                            shutil.copyfileobj(src, dst)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        add_bin_to_path()
        if not ffmpeg_status()["installed"]:
            raise RuntimeError("ffmpeg não ficou disponível depois da instalação.")
        t.message = "ffmpeg instalado"

    return tasks.run("ffmpeg", "ffmpeg (ferramenta de vídeo)", work)


# ---------------------------------------------------------------- Ollama
_ollama_proc: subprocess.Popen | None = None


def ollama_exe() -> str | None:
    found = shutil.which("ollama")
    if found:
        return found
    candidates = [
        Path(os.getenv("LOCALAPPDATA", "")) / "Programs" / "Ollama" / "ollama.exe",
        Path(os.getenv("ProgramFiles", "C:/Program Files")) / "Ollama" / "ollama.exe",
    ]
    return next((str(c) for c in candidates if c.is_file()), None)


def ollama_running() -> str | None:
    """Versão do Ollama se ele estiver respondendo, senão None."""
    try:
        r = requests.get(f"{OLLAMA_URL}/api/version", timeout=2)
        return r.json().get("version") if r.ok else None
    except Exception:
        return None


def ensure_ollama_running(timeout: float = 30) -> None:
    global _ollama_proc
    if ollama_running():
        return
    exe = ollama_exe()
    if not exe:
        raise RuntimeError("O Ollama não está instalado. Abra a Configuração e clique em Instalar.")
    logger.info("Iniciando o Ollama: %s serve", exe)
    _ollama_proc = subprocess.Popen(
        [exe, "serve"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        creationflags=NO_WINDOW,
    )
    end = time.time() + timeout
    while time.time() < end:
        if ollama_running():
            return
        time.sleep(0.5)
    raise RuntimeError("O Ollama não respondeu. Tente abrir o Ollama manualmente.")


def ollama_models() -> list[dict]:
    try:
        r = requests.get(f"{OLLAMA_URL}/api/tags", timeout=5)
        r.raise_for_status()
    except Exception:
        return []
    out = []
    for m in r.json().get("models", []):
        out.append({"id": m["name"], "size_gb": round(m.get("size", 0) / 1e9, 1),
                    "families": (m.get("details") or {}).get("families") or []})
    return out


def _norm(model: str) -> str:
    return model if ":" in model else f"{model}:latest"


def is_model_installed(model: str) -> bool:
    return any(_norm(m["id"]) == _norm(model) for m in ollama_models())


def model_has_vision(model: str) -> bool | None:
    try:
        r = requests.post(f"{OLLAMA_URL}/api/show", json={"model": model}, timeout=10)
        caps = r.json().get("capabilities")
        return None if caps is None else "vision" in caps
    except Exception:
        return None


def ollama_status() -> dict:
    version = ollama_running()
    installed_models = ollama_models() if version else []
    for m in installed_models:
        m["vision"] = model_has_vision(m["id"])
    return {
        "installed": bool(ollama_exe()) or bool(version),
        "path": ollama_exe(),
        "running": bool(version),
        "version": version,
        "models": installed_models,
    }


def install_ollama() -> Task:
    def work(t: Task) -> None:
        if ollama_exe():
            tasks.update(t, None, "Já instalado, iniciando…")
        else:
            if sys.platform != "win32":
                raise RuntimeError("Instale o Ollama em https://ollama.com/download e abra o app de novo.")
            tmp = Path(tempfile.mkdtemp(prefix="clipcraft-ollama-"))
            try:
                setup = _download(OLLAMA_SETUP_URL, tmp / "OllamaSetup.exe", t, "Baixando o Ollama")
                tasks.update(t, None, "Instalando o Ollama (pode levar um minuto)…")
                r = subprocess.run([str(setup), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/SP-"],
                                   capture_output=True, creationflags=NO_WINDOW)
                if r.returncode != 0:
                    raise RuntimeError(f"O instalador do Ollama terminou com código {r.returncode}.")
            finally:
                shutil.rmtree(tmp, ignore_errors=True)
        tasks.update(t, None, "Iniciando o Ollama…")
        ensure_ollama_running(60)
        t.message = "Ollama pronto"

    return tasks.run("ollama", "Ollama (motor de IA local)", work)


def start_ollama() -> Task:
    def work(t: Task) -> None:
        ensure_ollama_running(60)
        t.message = "Ollama rodando"

    return tasks.run("ollama", "Ollama (motor de IA local)", work)


def pull_model(model: str, select: bool = True) -> Task:
    def work(t: Task) -> None:
        ensure_ollama_running(60)
        tasks.update(t, 0, "Conectando…")
        with requests.post(f"{OLLAMA_URL}/api/pull", json={"model": model, "stream": True},
                           stream=True, timeout=(10, None)) as r:
            if r.status_code == 404:
                raise RuntimeError(f"O modelo “{model}” não existe no Ollama. Confira o nome.")
            r.raise_for_status()
            layers: dict[str, tuple[int, int]] = {}
            for line in r.iter_lines():
                if not line:
                    continue
                msg = json.loads(line)
                if msg.get("error"):
                    err = msg["error"]
                    if "file does not exist" in err or "not found" in err:
                        err = f"O modelo “{model}” não existe no Ollama. Confira o nome."
                    raise RuntimeError(err)
                status = msg.get("status", "")
                if msg.get("digest") and msg.get("total"):
                    layers[msg["digest"]] = (msg.get("completed", 0), msg["total"])
                    done = sum(c for c, _ in layers.values())
                    total = sum(tt for _, tt in layers.values())
                    tasks.update(t, done / total if total else None,
                                 f"Baixando: {done / 1e9:.2f} de {total / 1e9:.2f} GB")
                elif status:
                    pretty = {"verifying sha256 digest": "Verificando…", "writing manifest": "Finalizando…",
                              "success": "Concluído"}.get(status, status if not status.startswith("pulling") else "Baixando…")
                    tasks.update(t, None if status != "success" else 1, pretty)
        if model_has_vision(model) is False:
            t.message = f"{model} pronto (modelo de texto: usado para ler conversas)"
            return
        if select:
            s = load_settings()
            s.vision_model = model
            save_settings(s)
        t.message = f"{model} pronto para usar"

    return tasks.run(f"model:{model}", f"Modelo {model}", work)


def delete_model(model: str) -> None:
    r = requests.delete(f"{OLLAMA_URL}/api/delete", json={"model": model}, timeout=30)
    if not r.ok:
        raise RuntimeError(r.text or "Não consegui apagar o modelo.")


# ---------------------------------------------------------------- Whisper
def whisper_cache() -> Path:
    return Path(os.getenv("XDG_CACHE_HOME") or Path.home() / ".cache") / "whisper"


def _whisper_url(name: str) -> str:
    import whisper  # import tardio (carrega torch)

    return whisper._MODELS[name]


def whisper_status() -> dict:
    cache = whisper_cache()
    files = {p.name for p in cache.glob("*.pt")} if cache.exists() else set()
    downloaded = []
    for m in WHISPER_MODELS:
        # turbo é salvo como large-v3-turbo.pt
        fname = "large-v3-turbo.pt" if m["id"] == "turbo" else f"{m['id']}.pt"
        if fname in files:
            downloaded.append(m["id"])
    return {"downloaded": downloaded}


def download_whisper(name: str, select: bool = True) -> Task:
    def work(t: Task) -> None:
        url = _whisper_url(name)
        sha = url.split("/")[-2]
        fname = Path(url).name  # ex.: base.pt, large-v3-turbo.pt
        dest = whisper_cache() / fname
        if not dest.exists():
            _download(url, dest, t, f"Baixando Whisper {name}", sha256=sha)
        if select:
            s = load_settings()
            s.whisper_model = name
            save_settings(s)
        t.message = f"Whisper {name} pronto"

    return tasks.run(f"whisper:{name}", f"Transcrição Whisper {name}", work)


# ---------------------------------------------------------------- visão geral
# Modelos de texto preferidos para ler conversas (do melhor para o pior)
TEXT_MODEL_PREFS = ("qwen3:8b", "qwen3:4b", "qwen3:14b", "gemma3:4b", "qwen3:1.7b")


def resolve_text_model(s=None) -> str:
    """Modelo usado para ler a transcrição. Automático: o melhor qwen3 de texto instalado, senão o de visão."""
    s = s or load_settings()
    installed = {_norm(m["id"]) for m in ollama_models()}
    if s.text_model and _norm(s.text_model) in installed:
        return s.text_model
    # Modelo de visão grande (8B+) lê conversa tão bem quanto um de texto e evita trocar de
    # modelo na placa de vídeo a cada etapa. Só os leves cedem lugar a um qwen3 de texto.
    if s.vision_model and _norm(s.vision_model) in installed and not re.search(r":(1|2|3|4)b|moondream", s.vision_model):
        return s.vision_model
    for m in TEXT_MODEL_PREFS:
        if _norm(m) in installed:
            return m
    return s.vision_model


_GPU: list = []


def gpu_info() -> dict | None:
    """Placa de vídeo NVIDIA (nome e memória), para recomendar o modelo. Lido uma vez só."""
    if not _GPU:
        info = None
        try:
            r = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
                               capture_output=True, text=True, timeout=5,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            if r.returncode == 0 and r.stdout.strip():
                name, mem = r.stdout.strip().splitlines()[0].rsplit(",", 1)
                info = {"name": name.strip(), "vram_gb": round(int(mem) / 1024, 1)}
        except Exception:
            info = None
        _GPU.append(info)
    return _GPU[0]


def recommended_model(gpu: dict | None) -> str:
    if not gpu:
        return "qwen3-vl:2b-instruct"
    if gpu["vram_gb"] >= 7.5:
        return "qwen3-vl:8b-instruct"
    if gpu["vram_gb"] >= 5.5:
        return "qwen3-vl:4b-instruct"
    return "qwen3-vl:2b-instruct"


def overview() -> dict:
    s = load_settings()
    ff = ffmpeg_status()
    ol = ollama_status()
    wh = whisper_status()
    model_ok = any(_norm(m["id"]) == _norm(s.vision_model) and m.get("vision") is not False
                   for m in ol["models"]) if s.vision_model else False
    steps = {
        "ffmpeg": ff["installed"],
        "ollama": ol["installed"],
        "model": bool(s.vision_model) and model_ok,
        "whisper": s.whisper_model in wh["downloaded"],
    }
    return {
        "ffmpeg": ff,
        "ollama": ol,
        "whisper": {**wh, "selected": s.whisper_model, "catalog": WHISPER_MODELS},
        "vision": {"selected": s.vision_model, "catalog": VISION_MODELS, "default": DEFAULT_VISION_MODEL,
                   "gpu": gpu_info(), "recommended": recommended_model(gpu_info())},
        "text": {"selected": s.text_model, "effective": resolve_text_model(s) if ol["running"] else s.text_model},
        "steps": steps,
        "ready": all(steps.values()),
        "running_tasks": [asdict(t) for t in tasks.items.values() if t.status == "running"],
    }


def install_everything() -> Task:
    """Instala, em ordem, tudo o que estiver faltando."""

    def wait(sub: Task) -> None:
        while sub.status == "running":
            time.sleep(0.5)
        if sub.status == "error":
            raise RuntimeError(sub.error or "falhou")

    def work(t: Task) -> None:
        s = load_settings()
        if not ffmpeg_status()["installed"]:
            tasks.update(t, None, "Instalando ffmpeg…")
            wait(install_ffmpeg())
        if not ollama_running():
            tasks.update(t, None, "Preparando o Ollama…")
            wait(install_ollama())
        model = s.vision_model or DEFAULT_VISION_MODEL
        if not is_model_installed(model):
            tasks.update(t, None, f"Baixando o modelo {model}…")
            wait(pull_model(model))
        elif not s.vision_model:
            s.vision_model = model
            save_settings(s)
        from clipcraft.finder import ensure_embed_model

        tasks.update(t, None, "Preparando o modelo de busca (640 MB)…")
        ensure_embed_model(OLLAMA_URL)
        wname = load_settings().whisper_model or "base"
        if wname not in whisper_status()["downloaded"]:
            tasks.update(t, None, f"Baixando Whisper {wname}…")
            wait(download_whisper(wname))
        t.message = "Tudo pronto!"

    return tasks.run("all", "Instalar tudo", work)
