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
    fps = f"fps=1/{interval_seconds}"
    cpu_scale = f"scale='min({max_size},iw)':-2"

    # Do mais rápido para o mais compatível. Vídeos do YouTube (AV1/VP9 1080p) são pesados
    # de decodificar no processador; na placa de vídeo fica ~6x mais rápido.
    attempts = [
        ("placa NVIDIA", ["-hwaccel", "cuda", "-hwaccel_output_format", "cuda"],
         f"{fps},scale_cuda={max_size}:-2,hwdownload,format=nv12"),
        ("aceleração de vídeo", ["-hwaccel", "auto"], f"{fps},{cpu_scale}"),
        ("processador", [], f"{fps},{cpu_scale}"),
    ]
    global _BEST_DECODER
    if _BEST_DECODER is not None:
        attempts = attempts[_BEST_DECODER:]

    logger.info("Extraindo frames a cada %.1fs...", interval_seconds)
    for i, (label, pre, vf) in enumerate(attempts):
        for old in output_dir.glob("frame_*.jpg"):
            old.unlink()
        cmd = [ffmpeg, "-y", "-v", "error", *pre, "-i", str(video_path), "-an", "-vf", vf, "-q:v", "2", pattern]
        r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
        frames = sorted(output_dir.glob("frame_*.jpg"))
        expected = max(1, int(duration / interval_seconds) - 2)
        if r.returncode == 0 and len(frames) >= expected:
            if _BEST_DECODER is None:
                _BEST_DECODER = (3 - len(attempts)) + i
                logger.info("Decodificando vídeo com: %s", label)
            break
        logger.info("Extração com %s não funcionou, tentando outra forma", label)
    else:
        raise RuntimeError(f"Não consegui extrair frames do vídeo: {r.stderr.strip()[-300:]}")

    logger.info("%d frames extraidos", len(frames))
    return frames


_BEST_DECODER: int | None = None  # lembra qual forma de decodificar funcionou neste PC


def frame_to_base64(path: Path, max_size: int = 640) -> str:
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


def dhash(path: Path, size: int = 8) -> int:
    """Hash perceptual (diferença): imagens parecidas têm hashes com poucos bits diferentes."""
    img = Image.open(path).convert("L").resize((size + 1, size))
    px = list(img.getdata())
    bits = 0
    for row in range(size):
        for col in range(size):
            if px[row * (size + 1) + col] > px[row * (size + 1) + col + 1]:
                bits |= 1 << (row * size + col)
    return bits


def same_scene(a: list[int], b: list[int], max_bits: int = 6) -> bool:
    """Dois trechos são quase idênticos se cada frame correspondente difere em poucos bits."""
    return len(a) == len(b) and all(bin(x ^ y).count("1") <= max_bits for x, y in zip(a, b))


def detect_cuts(video_path: str | Path, threshold: float = 0.3) -> list[float]:
    """Instantes (s) em que a cena muda (corte de câmera). Usado para cada momento ser um lance só."""
    import re as _re

    ffmpeg = find_ffmpeg()
    attempts = [
        ["-hwaccel", "cuda", "-hwaccel_output_format", "cuda", "-i", str(video_path), "-an",
         "-vf", f"scale_cuda=320:-2,hwdownload,format=nv12,select='gt(scene,{threshold})',showinfo"],
        ["-i", str(video_path), "-an", "-vf", f"scale=320:-2,select='gt(scene,{threshold})',showinfo"],
    ]
    if _BEST_DECODER is not None and _BEST_DECODER > 0:
        attempts = attempts[1:]
    for args in attempts:
        r = subprocess.run([ffmpeg, "-hide_banner", *args, "-f", "null", "-"],
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
        if r.returncode == 0:
            raw = sorted({round(float(t), 2) for t in _re.findall(r"pts_time:([\d.]+)", r.stderr)})
            # Flashes e efeitos de edição geram "cortes" colados: mantém só os que distam >= 1,5s
            cuts: list[float] = []
            for c in raw:
                if not cuts or c - cuts[-1] >= 1.5:
                    cuts.append(c)
            logger.info("%d cortes de cena detectados", len(cuts))
            return cuts
    logger.warning("Não consegui detectar os cortes de cena; seguindo sem eles.")
    return []
