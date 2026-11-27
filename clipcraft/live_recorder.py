"""Gravacao de lives em tempo real: streamlink -> ffmpeg (segmentos de N minutos).

Cada segmento fechado dispara on_segment(path), que normalmente cria um job
de corte. Assim os clipes saem enquanto a live ainda esta rodando.
"""

from __future__ import annotations

import logging
import shutil
import subprocess
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from clipcraft.utils import ensure_dir, find_ffmpeg

logger = logging.getLogger("clipcraft")


@dataclass
class RecordingConfig:
    url: str
    output_dir: Path
    segment_minutes: float = 5.0
    quality: str = "best"
    on_segment: Callable[[Path], None] | None = None
    on_stop: Callable[[str | None], None] | None = None  # recebe erro (ou None)


def _streamlink_cmd() -> list[str]:
    exe = shutil.which("streamlink")
    if exe:
        return [exe]
    import sys
    return [sys.executable, "-m", "streamlink"]


def _youtube_cookie_args(url: str) -> list[str]:
    """Passa a sessão do YouTube (salva pelo app) para o streamlink em lives do YouTube."""
    from clipcraft.downloader import cookies_file, has_youtube_session

    if "youtu" not in url or not has_youtube_session():
        return []
    args: list[str] = []
    for line in cookies_file().read_text(encoding="utf-8", errors="ignore").splitlines():
        parts = line.split("\t")
        if len(parts) == 7 and not line.startswith("#") and "youtube.com" in parts[0]:
            args += ["--http-cookie", f"{parts[5]}={parts[6]}"]
    return args


class LiveRecorder:
    def __init__(self, config: RecordingConfig):
        self.config = config
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._sl: subprocess.Popen | None = None
        self._ff: subprocess.Popen | None = None
        self.is_recording = False
        self.segments: list[Path] = []
        self.started_at: float | None = None

    def start(self) -> None:
        ensure_dir(self.config.output_dir)
        self._stop.clear()
        self.is_recording = True
        self.started_at = time.time()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        for p in (self._sl, self._ff):
            if p and p.poll() is None:
                try:
                    p.terminate()
                except Exception:
                    pass

    def _run(self) -> None:
        error: str | None = None
        seg_seconds = max(30, int(self.config.segment_minutes * 60))
        pattern = str(self.config.output_dir / "seg_%04d.ts")
        try:
            self._sl = subprocess.Popen(
                [*_streamlink_cmd(), self.config.url, self.config.quality, "-O", "--hls-live-restart",
                 *_youtube_cookie_args(self.config.url)],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            )
            self._ff = subprocess.Popen(
                [find_ffmpeg(), "-hide_banner", "-loglevel", "error", "-i", "pipe:0",
                 "-c", "copy", "-f", "segment", "-segment_time", str(seg_seconds),
                 "-reset_timestamps", "1", pattern],
                stdin=self._sl.stdout, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
            )
            self._sl.stdout.close()  # ffmpeg e o dono do pipe agora
            logger.info("Gravando live %s em segmentos de %ss", self.config.url, seg_seconds)

            emitted: set[Path] = set()
            while True:
                finished = self._ff.poll() is not None
                files = sorted(self.config.output_dir.glob("seg_*.ts"))
                # Um segmento esta fechado quando existe o proximo (ou a gravacao acabou)
                ready = files if finished else files[:-1]
                for f in ready:
                    if f not in emitted and f.stat().st_size > 0:
                        emitted.add(f)
                        self.segments.append(f)
                        logger.info("Segmento pronto: %s", f.name)
                        if self.config.on_segment:
                            try:
                                self.config.on_segment(f)
                            except Exception:
                                logger.exception("Erro ao enviar segmento para corte")
                if finished:
                    break
                if self._stop.is_set() and self._sl.poll() is None:
                    self._sl.terminate()
                time.sleep(2)

            if not self._stop.is_set():
                err = (self._sl.stderr.read() or b"").decode("utf-8", "replace").strip() if self._sl.stderr else ""
                if not self.segments:
                    error = err.splitlines()[-1] if err else "A live terminou ou não foi encontrada."
        except Exception as exc:
            logger.exception("Erro na gravação da live")
            error = str(exc)
        finally:
            self.is_recording = False
            if self.config.on_stop:
                self.config.on_stop(error)
