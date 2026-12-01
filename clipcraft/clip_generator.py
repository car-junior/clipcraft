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

from clipcraft.instructions import EditPlan
from clipcraft.overlays import RankState, build_overlay_ass, ranking_geometry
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


def build_video_graph(t: Template, tf: _TextFiles | None = None, n_items: int = 5,
                      inputs: tuple[str, str] = ("0:v", "1:v")) -> tuple[list[str], int]:
    """Retorna (filtros, altura da parte de cima) gerando o rótulo [base].
    `inputs` são os rótulos dos vídeos (já preparados pela instrução de edição, se houver)."""
    v0, v1 = inputs
    W, H = SHORT_W, SHORT_H
    top_h = _even(H * t.split)
    g: list[str] = []
    if t.layout == "ranking":
        # Fundo: o próprio vídeo desfocado. Vídeo grande logo abaixo da lista.
        _, _, y0 = ranking_geometry(t, n_items)
        vh = min(_even(H * 0.5), H - y0 - _even(H * 0.12))
        g.append(f"[{v0}]{_crop(t.game_region)},split=2[rk_bg_in][rk_fg_in]")
        g.append(f"[rk_bg_in]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},gblur=sigma=40,eq=brightness=-0.18[rk_bg]")
        if t.fit == "blur":  # vídeo inteiro (16:9) na largura da tela
            g.append(f"[rk_fg_in]scale={W}:{vh}:force_original_aspect_ratio=decrease[rk_fg]")
        else:  # preenche a área cortando as laterais
            g.append(f"[rk_fg_in]scale={W}:{vh}:force_original_aspect_ratio=increase,crop={W}:{vh}[rk_fg]")
        g.append(f"[rk_bg][rk_fg]overlay=(W-w)/2:{y0},setsar=1[stack]")
        top_h = y0
    elif t.layout == "stream_gameplay":
        g.append(f"[{v0}]split=2[cam_in][game_in]")
        g.append(f"[cam_in]{_crop(t.camera_region)}[cam_c]")
        g.append(f"[game_in]{_crop(t.game_region)}[game_c]")
        g += _fit("cam_c", "top", W, top_h, "fill", "t")
        g += _fit("game_c", "bot", W, H - top_h, t.fit, "b")
        g.append("[top][bot]vstack=inputs=2[stack]")
    elif t.layout == "comparison":
        g += _fit(v0, "top", W, top_h, t.fit, "t")
        g += _fit(v1, "bot", W, H - top_h, t.fit, "b")
        g.append("[top][bot]vstack=inputs=2[stack]")
    else:
        g.append(f"[{v0}]{_crop(t.game_region)}[full_c]")
        g += _fit("full_c", "stack", W, H, t.fit, "f")

    decor: list[str] = []
    if t.stacked and t.divider:
        dw = max(2, t.divider_width)
        decor.append(f"drawbox=x=0:y={top_h - dw // 2}:w=iw:h={dw}:color={_hex(t.divider_color)}:t=fill")
    # Nomes, VS, @ do canal, ranking e legenda vão no ASS (ver overlays.py)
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
    hook_text: str = "",
    outro_text: str = "",
    rank: RankState | None = None,
    fade_audio: bool = True,
    plan: EditPlan | None = None,
    second_transcription: Transcription | None = None,
) -> Path:
    """Renderiza um Short. Para 'comparison', passe o segundo vídeo em `second`.

    `plan` (instrução de edição) muda velocidade, ordem de reprodução na comparação, som e o
    congelamento no final. A duração final pode ficar diferente de end - start.
    """
    ffmpeg = find_ffmpeg()
    src_dur = round(end - start, 3)  # quanto de cada vídeo de origem é usado
    t = template
    plan = plan or EditPlan()
    speed = min(2.0, max(0.5, plan.speed))
    seg = round(src_dur / speed, 3)  # quanto cada trecho dura no Short
    seq = t.layout == "comparison" and second is not None and plan.playback in ("top_first", "bottom_first")
    freeze = max(0.0, min(3.0, plan.end_freeze))
    dur = round((2 * seg if seq else seg) + freeze, 3)  # duração final do Short
    if t.layout == "comparison" and second is None:
        raise ValueError("O estilo comparação precisa de um segundo vídeo.")

    tf = _TextFiles()
    cmd = [ffmpeg, "-y", "-hide_banner", "-ss", f"{start:.3f}", "-t", f"{src_dur:.3f}", "-i", str(video_path)]
    n_inputs = 1
    if t.layout == "comparison" and second:
        cmd += ["-ss", f"{second.start:.3f}", "-t", f"{src_dur:.3f}", "-i", str(second.path)]
        n_inputs += 1
    narr_idx = music_idx = None
    if narration_wav:
        cmd += ["-i", str(narration_wav)]
        narr_idx, n_inputs = n_inputs, n_inputs + 1
    if music:
        cmd += ["-stream_loop", "-1", "-i", str(music.path)]
        music_idx, n_inputs = n_inputs, n_inputs + 1

    # Prepara cada vídeo conforme a instrução: velocidade, um toca enquanto o outro fica parado, final congelado
    pre: list[str] = []
    labels = ["0:v", "1:v"]
    two = t.layout == "comparison" and second is not None
    for i in range(2 if two else 1):
        chain = []
        if abs(speed - 1) > 0.01:
            chain.append(f"setpts=PTS/{speed:.4f}")
        if seq:
            plays_first = (i == 0) == (plan.playback == "top_first")
            chain.append(f"tpad=stop_mode=clone:stop_duration={seg:.3f}" if plays_first
                         else f"tpad=start_mode=clone:start_duration={seg:.3f}")
        if freeze:
            chain.append(f"tpad=stop_mode=clone:stop_duration={freeze:.3f}")
        if chain:
            pre.append(f"[{i}:v]{','.join(chain)}[pv{i}]")
            labels[i] = f"pv{i}"
    graph, top_h = build_video_graph(t, tf, len(rank.items) if rank else 5, inputs=(labels[0], labels[1]))
    graph = pre + graph
    if seq and plan.dim_paused:
        # Escurece o lado que está parado, para o olho ir para o que está tocando
        first, second_win = (0, seg), (seg, 2 * seg)
        top_win, bot_win = (second_win, first) if plan.playback == "top_first" else (first, second_win)
        graph[-1] = graph[-1].replace(
            ",fps=", f",drawbox=x=0:y=0:w=iw:h={top_h}:color=black@0.5:t=fill:enable='between(t,{top_win[0]:.3f},{top_win[1]:.3f})'"
                     f",drawbox=x=0:y={top_h}:w=iw:h=ih-{top_h}:color=black@0.5:t=fill:enable='between(t,{bot_win[0]:.3f},{bot_win[1]:.3f})'"
                     ",fps=", 1)

    # Tudo o que vai por cima (legenda, nomes, VS, títulos, ranking, @ do canal)
    # Legenda: cada trecho com o tempo certo no Short (velocidade e ordem da instrução)
    parts = []
    if t.captions.enabled:
        if seq:
            top_off, bot_off = (0.0, seg) if plan.playback == "top_first" else (seg, 0.0)
            if transcription is not None:
                parts.append((transcription, start, src_dur, top_off, speed))
            if second_transcription is not None and second is not None:
                parts.append((second_transcription, second.start, src_dur, bot_off, speed))
        elif transcription is not None:
            parts.append((transcription, start, src_dur, 0.0, speed))
    ass_path = build_overlay_ass(
        t, top_h, dur, output_path.with_suffix(".ass"),
        caption_parts=parts,
        hook_text=hook_text if t.hook.enabled else "", outro_text=outro_text if t.outro.enabled else "",
        rank=rank,
    )
    if ass_path:
        from clipcraft import fonts

        fonts.ensure_font(t.captions.font_name)
        graph.append(f"[base]ass='{_esc_path(ass_path)}':fontsdir='{_esc_path(fonts.fonts_dir())}'[v]")
    else:
        graph.append("[base]null[v]")

    # Áudio (som original conforme a instrução: lado, ordem, velocidade ou mudo)
    vol = t.narration.original_volume if narration_wav else 1.0

    def src_audio(i: int, label: str) -> None:
        path = video_path if i == 0 else second.path  # type: ignore[union-attr]
        if plan.original_audio != "mute" and has_audio(path):
            tempo = f",atempo={speed:.4f}" if abs(speed - 1) > 0.01 else ""
            graph.append(f"[{i}:a]aresample=48000{tempo},apad,atrim=0:{seg:.3f},asetpts=N/SR/TB[{label}]")
        else:
            graph.append(f"anullsrc=r=48000:cl=stereo,atrim=0:{seg:.3f}[{label}]")

    mix: list[str] = []
    if seq:
        order = (0, 1) if plan.playback == "top_first" else (1, 0)
        src_audio(order[0], "a_first")
        src_audio(order[1], "a_second")
        graph.append(f"[a_first][a_second]concat=n=2:v=0:a=1,volume={vol:.2f},apad,atrim=0:{dur}[a_orig]")
    elif two and plan.audio_side == "both":
        src_audio(0, "a_top")
        src_audio(1, "a_bot")
        graph.append(f"[a_top][a_bot]amix=inputs=2:normalize=0,volume={vol * 0.8:.2f},apad,atrim=0:{dur}[a_orig]")
    else:
        side = plan.audio_side or t.audio_source
        idx = 1 if (two and side == "bottom") else 0
        src_audio(idx, "a_src")
        graph.append(f"[a_src]volume={vol:.2f},apad,atrim=0:{dur}[a_orig]")
    mix.append("[a_orig]")
    if narr_idx is not None:
        ms = int(narration_delay * 1000)
        graph.append(f"[{narr_idx}:a]aresample=48000,adelay={ms}|{ms},volume={t.narration.volume:.2f}[a_narr]")
        mix.append("[a_narr]")
    if music_idx is not None and music:
        graph.append(f"[{music_idx}:a]aresample=48000,atrim=0:{dur},volume={music.volume:.2f}[a_music]")
        mix.append("[a_music]")
    fade_st = max(0.0, dur - 0.8)
    fade = f"afade=t=out:st={fade_st:.2f}:d=0.8" if fade_audio else "anull"
    if len(mix) > 1:
        graph.append(f"{''.join(mix)}amix=inputs={len(mix)}:duration=first:normalize=0,{fade}[a]")
    else:
        graph.append(f"[a_orig]{fade}[a]")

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
