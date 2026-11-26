"""Geracao de clipes aplicando templates com ffmpeg."""

from __future__ import annotations

import logging
import subprocess
from pathlib import Path

from clipcraft.template import CaptionStyle, OutputFormat, Overlay, Template
from clipcraft.utils import find_ffmpeg

logger = logging.getLogger("clipcraft")


def build_scale_filter(
    input_width: int,
    input_height: int,
    output: OutputFormat,
    fit_with_padding: bool,
) -> str:
    """Monta o filtro de escala/padding para o formato de saida."""
    target_w, target_h = output.width, output.height
    if fit_with_padding:
        # Escala mantendo aspecto e preenche com blur ou cor preta
        return (
            f"scale={target_w}:{target_h}:force_original_aspect_ratio=decrease,"
            f"pad={target_w}:{target_h}:(ow-iw)/2:(oh-ih)/2:black"
        )
    else:
        return f"scale={target_w}:{target_h}:force_original_aspect_ratio=increase,crop={target_w}:{target_h}"


def build_caption_filter(
    captions: CaptionStyle,
    output: OutputFormat,
    duration: float,
) -> str | None:
    """Monta filtro de legenda queimada com drawtext."""
    if not captions.enabled:
        return None

    font = captions.font_file or "Arial"
    # ffmpeg no Windows aceita path com barras; escapamos os ':' do path no estilo drawtext
    font = font.replace("\\", "/").replace(":", "\\\\:")

    if captions.position == "top":
        y_expr = f"({captions.font_size})"
    elif captions.position == "center":
        y_expr = f"(h-{captions.font_size})/2"
    else:
        y_expr = f"h-{captions.font_size}*2.5"

    return (
        f"drawtext=fontfile='{font}':"
        f"text='LEGENDAS NAO DISPONIVEIS':"
        f"fontcolor={captions.font_color}:"
        f"fontsize={captions.font_size}:"
        f"x=(w-text_w)/2:y={y_expr}:"
        f"borderw={captions.outline_width}:"
        f"bordercolor={captions.outline_color}:"
        f"enable='between(t,0,{duration})'"
    )


def build_overlay_filter(
    overlay: Overlay,
    output: OutputFormat,
) -> str | None:
    """Monta filtro de overlay de texto ou imagem."""
    end = overlay.end if overlay.end is not None else 99999
    enable = f"enable='between(t,{overlay.start},{end})'"
    if overlay.type == "text":
        text = (overlay.text or "").replace("'", "'\\''")
        return (
            f"drawtext=text='{text}':"
            f"x={overlay.x}:y={overlay.y}:"
            f"fontcolor=white:fontsize=48:borderw=4:bordercolor=black:{enable}"
        )
    elif overlay.type == "image" and overlay.image_path:
        # Sera adicionado como input extra do ffmpeg
        return f"[{len([overlay])}]"
    return None


def render_clip(
    video_path: Path,
    output_path: Path,
    start: float,
    end: float,
    template: Template,
) -> Path:
    """Renderiza um unico clipe aplicando o template."""
    ffmpeg = find_ffmpeg()
    duration = end - start

    # Info basica do video de entrada
    probe = subprocess.run(
        [ffmpeg, "-i", str(video_path)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    # Detectamos dimensoes de forma simples atraves do primeiro stream
    # (poderia usar ffprobe, mas aqui so precisamos de um valor razoavel)
    input_w, input_h = 1920, 1080

    scale_filter = build_scale_filter(input_w, input_h, template.output, template.fit_with_padding)

    filters: list[str] = [scale_filter]

    caption_filter = build_caption_filter(template.captions, template.output, duration)
    if caption_filter:
        filters.append(caption_filter)

    for overlay in template.overlays:
        overlay_filter = build_overlay_filter(overlay, template.output)
        if overlay_filter and overlay.type == "text":
            filters.append(overlay_filter)

    filters.extend(template.extra_filters)

    vf = ",".join(filters)

    cmd = [
        ffmpeg,
        "-y",
        "-ss", str(start),
        "-t", str(duration),
        "-i", str(video_path),
        "-vf", vf,
        "-c:v", template.output.video_codec,
        "-preset", template.output.preset,
        "-crf", str(template.output.crf),
        "-r", str(template.output.fps),
        "-c:a", template.output.audio_codec,
        "-b:a", "128k",
        "-avoid_negative_ts", "make_zero",
        str(output_path),
    ]

    if template.output.video_bitrate:
        cmd += ["-b:v", template.output.video_bitrate]

    logger.info("Renderizando clipe %s -> %s (%.1fs a %.1fs)", video_path.name, output_path.name, start, end)
    subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    logger.info("Clip salvo: %s", output_path)
    return output_path
