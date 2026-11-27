"""Geracao de clipes aplicando templates com ffmpeg."""

from __future__ import annotations

import logging
import subprocess
from pathlib import Path

from clipcraft.captions import generate_ass
from clipcraft.template import CaptionStyle, OutputFormat, Overlay, Template
from clipcraft.transcriber import Transcription
from clipcraft.utils import find_ffmpeg

logger = logging.getLogger("clipcraft")


def build_scale_filter(
    input_width: int,
    input_height: int,
    output: OutputFormat,
    fit_with_padding: bool,
) -> str:
    target_w, target_h = output.width, output.height
    if fit_with_padding:
        return (
            f"scale={target_w}:{target_h}:force_original_aspect_ratio=decrease,"
            f"pad={target_w}:{target_h}:(ow-iw)/2:(oh-ih)/2:black"
        )
    return f"scale={target_w}:{target_h}:force_original_aspect_ratio=increase,crop={target_w}:{target_h}"


def build_overlay_filter(
    overlay: Overlay,
) -> str | None:
    end = overlay.end if overlay.end is not None else 99999
    enable = f"enable='between(t,{overlay.start},{end})'"
    if overlay.type == "text":
        text = (overlay.text or "").replace("'", "'\\''")
        return (
            f"drawtext=text='{text}':"
            f"x={overlay.x}:y={overlay.y}:"
            f"fontcolor=white:fontsize=48:borderw=4:bordercolor=black:{enable}"
        )
    return None


def _probe_dimensions(video_path: Path) -> tuple[int, int]:
    ffmpeg = find_ffmpeg()
    result = subprocess.run(
        [ffmpeg, "-i", str(video_path)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    # Procura por algo como 1920x1080 na saida de erro
    for line in result.stderr.splitlines():
        if "Stream #" in line and "Video:" in line:
            import re
            match = re.search(r"(\d{2,4})x(\d{2,4})", line)
            if match:
                return int(match.group(1)), int(match.group(2))
    return 1920, 1080


def render_clip(
    video_path: Path,
    output_path: Path,
    start: float,
    end: float,
    template: Template,
    transcription: Transcription | None = None,
) -> Path:
    """Renderiza um unico clipe aplicando o template e legendas opcionais."""
    ffmpeg = find_ffmpeg()
    duration = end - start

    input_w, input_h = _probe_dimensions(video_path)
    scale_filter = build_scale_filter(input_w, input_h, template.output, template.fit_with_padding)

    filters: list[str] = [scale_filter]

    # Overlays de texto
    for overlay in template.overlays:
        overlay_filter = build_overlay_filter(overlay)
        if overlay_filter:
            filters.append(overlay_filter)

    filters.extend(template.extra_filters)

    vf = ",".join(filters)

    cmd = [
        ffmpeg,
        "-y",
        "-ss", str(start),
        "-t", str(duration),
        "-i", str(video_path),
    ]

    # Legendas via ASS
    ass_path: Path | None = None
    if template.captions.enabled and transcription is not None:
        ass_path = output_path.with_suffix(".ass")
        generate_ass(
            transcription=transcription,
            clip_start=start,
            clip_end=end,
            captions=template.captions,
            width=template.output.width,
            height=template.output.height,
            output_path=ass_path,
        )
        if ass_path.exists() and ass_path.stat().st_size > 0:
            # Legendas sao geradas no tamanho final, entao entram depois do scale.
            ass_arg = str(ass_path).replace("\\", "/").replace(":", "\\:")
            cmd += ["-vf", f"{vf},ass='{ass_arg}'"]
        else:
            cmd += ["-vf", vf]
    else:
        cmd += ["-vf", vf]

    cmd += [
        "-c:v", template.output.video_codec,
        "-preset", template.output.preset,
        "-crf", str(template.output.crf),
        "-r", str(template.output.fps),
        "-c:a", template.output.audio_codec,
        "-b:a", "128k",
        "-avoid_negative_ts", "make_zero",
    ]
    if template.output.video_bitrate:
        cmd += ["-b:v", template.output.video_bitrate]
    cmd.append(str(output_path))

    logger.info("Renderizando clipe %s -> %s (%.1fs a %.1fs)", video_path.name, output_path.name, start, end)
    result = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
    if result.returncode != 0:
        tail = " | ".join(result.stderr.strip().splitlines()[-6:])
        raise RuntimeError(f"ffmpeg falhou ao renderizar o clipe: {tail}")
    logger.info("Clip salvo: %s", output_path)

    if ass_path and ass_path.exists():
        ass_path.unlink()

    return output_path


def make_thumbnail(clip_path: Path, thumb_path: Path, at: float = 1.0) -> Path | None:
    """Gera uma miniatura JPG do clipe para a galeria."""
    ffmpeg = find_ffmpeg()
    result = subprocess.run(
        [ffmpeg, "-y", "-ss", str(at), "-i", str(clip_path), "-frames:v", "1",
         "-vf", "scale=360:-2", "-q:v", "4", str(thumb_path)],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    return thumb_path if result.returncode == 0 and thumb_path.exists() else None
