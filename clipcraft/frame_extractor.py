"""Extracao de frames de video para analise de IA."""

from __future__ import annotations

import base64
import io
import logging
import subprocess
from pathlib import Path

from PIL import Image

from clipcraft.utils import ensure_dir, find_ffmpeg, video_duration

logger = logging.getLogger("clipcraft")


def extract_frames(
    video_path: str | Path,
    output_dir: Path,
    interval_seconds: float = 2.0,
    max_size: int = 1024,
) -> list[Path]:
    """Extrai frames a cada interval_seconds e salva em output_dir."""
    video_path = Path(video_path)
    ensure_dir(output_dir)

    duration = video_duration(video_path)
    logger.info("Duracao do video: %.1fs", duration)

    ffmpeg = find_ffmpeg()
    pattern = str(output_dir / "frame_%05d.jpg")

    cmd = [
        ffmpeg,
        "-y",
        "-i", str(video_path),
        "-vf", f"fps=1/{interval_seconds},scale='min({max_size},iw)':-1",
        "-q:v", "2",
        pattern,
    ]
    logger.info("Extraindo frames a cada %.1fs...", interval_seconds)
    subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    frames = sorted(output_dir.glob("frame_*.jpg"))
    logger.info("%d frames extraidos", len(frames))
    return frames


def frame_to_base64(path: Path, max_size: int = 768) -> str:
    """Converte um frame para JPEG base64, redimensionando se necessario."""
    img = Image.open(path)
    img.thumbnail((max_size, max_size))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    return base64.b64encode(buf.getvalue()).decode("utf-8")


class FrameWindow:
    """Agrupa frames consecutivos em uma janela de tempo."""

    def __init__(self, start: float, end: float, frames: list[Path]):
        self.start = start
        self.end = end
        self.frames = frames

    def midpoint(self) -> float:
        return (self.start + self.end) / 2


def build_windows(
    frames: list[Path],
    interval_seconds: float,
    window_seconds: float = 10.0,
    stride_seconds: float = 5.0,
) -> list[FrameWindow]:
    """Divide a lista de frames em janelas sobrepostas para analise."""
    frames_per_window = max(1, int(window_seconds / interval_seconds))
    stride = max(1, int(stride_seconds / interval_seconds))

    windows: list[FrameWindow] = []
    for i in range(0, len(frames), stride):
        chunk = frames[i : i + frames_per_window]
        if not chunk:
            continue
        start = i * interval_seconds
        end = min((i + len(chunk) - 1) * interval_seconds, len(frames) * interval_seconds)
        windows.append(FrameWindow(start, end, chunk))
    return windows
