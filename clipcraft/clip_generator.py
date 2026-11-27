"""Renderização do Short final com ffmpeg, seguindo o template.

Monta um filter_complex com:
- o estilo (tela cheia, live + gameplay ou comparação),
- divisória, etiquetas e @ do canal,
- legendas (ASS),
- áudio: som original (ou de um dos vídeos), narração e música em loop.
"""

from __future__ import annotations

import logging
import os
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

from clipcraft.captions import generate_ass
from clipcraft.template import SHORT_H, SHORT_W, Region, Template
from clipcraft.transcriber import Transcription
from clipcraft.utils import find_ffmpeg, find_ffprobe

logger = logging.getLogger("clipcraft")

FONT_FILES = {
    "Arial Black": "ariblk.ttf",
    "Impact": "impact.ttf",
    "Segoe UI Black": "seguibl.ttf",
    "Verdana": "verdanab.ttf",
    "Arial": "arialbd.ttf",
}


@dataclass
class SecondVideo:
    path: Path
    start: float


@dataclass
class Music:
    path: Path
    volume: float = 0.15  # 0..1


def font_path(name: str) -> str | None:
    fonts = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
    f = fonts / FONT_FILES.get(name, "arialbd.ttf")
    return str(f) if f.exists() else None


def _esc_path(p: str | Path) -> str:
    """Caminho dentro de um filtro do ffmpeg: barras normais e ':' escapado."""
    return str(p).replace("\\", "/").replace(":", "\\:")


def _hex(color: str, alpha: float | None = None) -> str:
    c = color.strip()
    named = {"white": "FFFFFF", "black": "000000", "yellow": "FFFF00", "red": "FF0000"}
    c = named.get(c.lower(), c.lstrip("#"))
    if len(c) != 6:
        c = "FFFFFF"
    return f"0x{c}" + (f"@{alpha:.2f}" if alpha is not None else "")


def _even(v: float) -> int:
    return int(round(v / 2)) * 2


def has_audio(path: Path) -> bool:
    r = subprocess.run(
        [find_ffprobe(), "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True,
    )
    return bool(r.stdout.strip())


def _crop(r: Region) -> str:
    if r.x == 0 and r.y == 0 and r.w >= 0.999 and r.h >= 0.999:
        return "null"
    return f"crop=trunc(iw*{r.w:.4f}/2)*2:trunc(ih*{r.h:.4f}/2)*2:iw*{r.x:.4f}:ih*{r.y:.4f}"


def _fit(src: str, out: str, w: int, h: int, mode: str, tag: str) -> list[str]:
    """Encaixa [src] num quadro w x h: 'fill' corta as sobras, 'blur' mostra tudo com fundo desfocado."""
    if mode == "blur":
        return [
            f"[{src}]split=2[{tag}bg][{tag}fg]",
            f"[{tag}bg]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},gblur=sigma=40,eq=brightness=-0.08[{tag}bgb]",
            f"[{tag}fg]scale={w}:{h}:force_original_aspect_ratio=decrease[{tag}fgs]",
            f"[{tag}bgb][{tag}fgs]overlay=(W-w)/2:(H-h)/2,setsar=1[{out}]",
        ]
    return [f"[{src}]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1[{out}]"]


class _TextFiles:
    """drawtext lê o texto de arquivos (evita problemas com acentos e aspas)."""

    def __init__(self) -> None:
        self.dir = Path(tempfile.mkdtemp(prefix="clipcraft-txt-"))
        self.n = 0

    def add(self, text: str) -> str:
        self.n += 1
        p = self.dir / f"t{self.n}.txt"
        p.write_text(text, encoding="utf-8")
        return _esc_path(p)

    def cleanup(self) -> None:
        for f in self.dir.glob("*"):
            f.unlink(missing_ok=True)
        self.dir.rmdir()


def _drawtext(tf: _TextFiles, text: str, *, x: str, y: str, size: int, color: str,
              box_color: str | None, box_alpha: float, font: str | None) -> str:
    parts = [f"textfile='{tf.add(text)}'", f"x={x}", f"y={y}", f"fontsize={size}", f"fontcolor={_hex(color)}"]
    if font:
        parts.append(f"fontfile='{_esc_path(font)}'")
    if box_color:
        parts += ["box=1", f"boxcolor={_hex(box_color, box_alpha)}", f"boxborderw={max(10, size // 3)}"]
    else:
        parts += ["borderw=3", "bordercolor=0x000000"]
    return "drawtext=" + ":".join(parts)


def build_video_graph(t: Template, tf: _TextFiles) -> tuple[list[str], int]:
    """Retorna (filtros, altura da parte de cima) gerando o rótulo [base]."""
    W, H = SHORT_W, SHORT_H
    top_h = _even(H * t.split)
    g: list[str] = []
    if t.layout == "stream_gameplay":
        g.append("[0:v]split=2[cam_in][game_in]")
        g.append(f"[cam_in]{_crop(t.camera_region)}[cam_c]")
        g.append(f"[game_in]{_crop(t.game_region)}[game_c]")
        g += _fit("cam_c", "top", W, top_h, "fill", "t")
        g += _fit("game_c", "bot", W, H - top_h, t.fit, "b")
        g.append("[top][bot]vstack=inputs=2[stack]")
    elif t.layout == "comparison":
        g += _fit("0:v", "top", W, top_h, t.fit, "t")
        g += _fit("1:v", "bot", W, H - top_h, t.fit, "b")
        g.append("[top][bot]vstack=inputs=2[stack]")
    else:
        g.append(f"[0:v]{_crop(t.game_region)}[full_c]")
        g += _fit("full_c", "stack", W, H, t.fit, "f")

    font = font_path(t.captions.font_name)
    decor: list[str] = []
    if t.layout != "fullscreen" and t.divider:
        decor.append(f"drawbox=x=0:y={top_h - 4}:w=iw:h=8:color={_hex(t.divider_color)}:t=fill")
    if t.layout == "comparison" and t.labels.enabled:
        lb = t.labels
        for text, y in ((lb.top_text, "40"), (lb.bottom_text, str(top_h + 40))):
            if text.strip():
                decor.append(_drawtext(tf, text.strip(), x="40", y=y, size=lb.font_size, color=lb.color,
                                       box_color=lb.bg_color, box_alpha=0.95, font=font))
    ch = t.channel
    if ch.enabled and ch.text.strip():
        y = "70" if ch.position == "top" else f"h-text_h-90"
        if ch.position == "top" and t.layout == "comparison" and t.labels.enabled:
            y = "150"  # não colar na etiqueta de cima
        decor.append(_drawtext(tf, ch.text.strip(), x="(w-text_w)/2", y=y, size=ch.font_size, color=ch.color,
                               box_color=ch.bg_color if ch.bg_opacity > 0 else None, box_alpha=ch.bg_opacity, font=font))
    decor += [f for f in t.extra_filters if f.strip()]
    g.append(f"[stack]{','.join(decor) if decor else 'null'},fps={t.output.fps}[base]")
    return g, top_h


def render_clip(
    video_path: Path,
    output_path: Path,
    start: float,
    end: float,
    template: Template,
    transcription: Transcription | None = None,
    second: SecondVideo | None = None,
    narration_wav: Path | None = None,
    narration_delay: float = 0.3,
    music: Music | None = None,
) -> Path:
    """Renderiza um Short. Para 'comparison', passe o segundo vídeo em `second`."""
    ffmpeg = find_ffmpeg()
    dur = round(end - start, 3)
    t = template
    if t.layout == "comparison" and second is None:
        raise ValueError("O estilo comparação precisa de um segundo vídeo.")

    tf = _TextFiles()
    cmd = [ffmpeg, "-y", "-hide_banner", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", str(video_path)]
    n_inputs = 1
    if t.layout == "comparison" and second:
        cmd += ["-ss", f"{second.start:.3f}", "-t", f"{dur:.3f}", "-i", str(second.path)]
        n_inputs += 1
    narr_idx = music_idx = None
    if narration_wav:
        cmd += ["-i", str(narration_wav)]
        narr_idx, n_inputs = n_inputs, n_inputs + 1
    if music:
        cmd += ["-stream_loop", "-1", "-i", str(music.path)]
        music_idx, n_inputs = n_inputs, n_inputs + 1

    graph, _ = build_video_graph(t, tf)

    # Legendas
    ass_path: Path | None = None
    if t.captions.enabled and transcription is not None:
        ass_path = output_path.with_suffix(".ass")
        generate_ass(transcription=transcription, clip_start=start, clip_end=end, captions=t.captions,
                     width=SHORT_W, height=SHORT_H, output_path=ass_path)
        if ass_path.stat().st_size > 0:
            graph.append(f"[base]ass='{_esc_path(ass_path)}'[v]")
        else:
            graph.append("[base]null[v]")
    else:
        graph.append("[base]null[v]")

    # Áudio
    audio_src_idx = 1 if (t.layout == "comparison" and t.audio_source == "bottom" and second) else 0
    src_path = second.path if audio_src_idx == 1 and second else video_path
    mix: list[str] = []
    if has_audio(src_path):
        vol = t.narration.original_volume if narration_wav else 1.0
        graph.append(f"[{audio_src_idx}:a]aresample=48000,volume={vol:.2f},apad,atrim=0:{dur}[a_orig]")
    else:
        graph.append(f"anullsrc=r=48000:cl=stereo,atrim=0:{dur}[a_orig]")
    mix.append("[a_orig]")
    if narr_idx is not None:
        ms = int(narration_delay * 1000)
        graph.append(f"[{narr_idx}:a]aresample=48000,adelay={ms}|{ms},volume={t.narration.volume:.2f}[a_narr]")
        mix.append("[a_narr]")
    if music_idx is not None and music:
        graph.append(f"[{music_idx}:a]aresample=48000,atrim=0:{dur},volume={music.volume:.2f}[a_music]")
        mix.append("[a_music]")
    fade_st = max(0.0, dur - 0.8)
    if len(mix) > 1:
        graph.append(f"{''.join(mix)}amix=inputs={len(mix)}:duration=first:normalize=0,afade=t=out:st={fade_st:.2f}:d=0.8[a]")
    else:
        graph.append(f"[a_orig]afade=t=out:st={fade_st:.2f}:d=0.8[a]")

    o = t.output
    cmd += [
        "-filter_complex", ";".join(graph),
        "-map", "[v]", "-map", "[a]", "-t", f"{dur:.3f}",
        "-c:v", o.video_codec, "-preset", o.preset, "-crf", str(o.crf), "-pix_fmt", "yuv420p",
        "-c:a", o.audio_codec, "-b:a", "160k", "-movflags", "+faststart",
    ]
    if o.video_bitrate:
        cmd += ["-b:v", o.video_bitrate]
    cmd.append(str(output_path))

    logger.info("Renderizando %s (%s, %.1fs a %.1fs)", output_path.name, t.layout, start, end)
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
        if r.returncode != 0:
            tail = " | ".join(r.stderr.strip().splitlines()[-6:])
            raise RuntimeError(f"ffmpeg falhou ao renderizar: {tail}")
    finally:
        tf.cleanup()
        if ass_path:
            ass_path.unlink(missing_ok=True)
    logger.info("Clip salvo: %s", output_path)
    return output_path


def make_thumbnail(clip_path: Path, thumb_path: Path, at: float = 1.0) -> Path | None:
    """Miniatura JPG do clipe para a galeria."""
    r = subprocess.run(
        [find_ffmpeg(), "-y", "-ss", str(at), "-i", str(clip_path), "-frames:v", "1",
         "-vf", "scale=360:-2", "-q:v", "4", str(thumb_path)],
        capture_output=True,
    )
    return thumb_path if r.returncode == 0 and thumb_path.exists() else None


def grab_frame(video: Path, at: float, out: Path, width: int = 960) -> Path:
    """Um frame do vídeo (para escolher a região da câmera e pré-visualizar)."""
    r = subprocess.run(
        [find_ffmpeg(), "-y", "-ss", f"{at:.2f}", "-i", str(video), "-frames:v", "1",
         "-vf", f"scale={width}:-2", "-q:v", "3", str(out)],
        capture_output=True, text=True, errors="replace",
    )
    if r.returncode != 0 or not out.exists():
        raise RuntimeError("Não consegui tirar uma imagem desse vídeo.")
    return out
