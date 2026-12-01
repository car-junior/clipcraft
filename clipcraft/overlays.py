"""Tudo o que é desenhado por cima do vídeo, num único arquivo ASS (libass via ffmpeg).

Inspirado nos formatos mais vistos de Shorts:
- comparação: nome de cada lado no canto, selo "VS" no meio da divisória;
- live + gameplay: nome do streamer numa etiqueta no pé da câmera, legenda na divisória;
- ranking: título de 2 cores no topo e a lista numerada (1 ouro, 2 prata, 3 bronze),
  revelada do 5 ao 1, com o item atual aceso e os anteriores apagados;
- título de abertura (gancho) nos primeiros segundos e pergunta no final.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from pathlib import Path

from clipcraft.captions import ass_header, caption_events, caption_style_line, color_to_ass, escape_ass, fmt_time
from clipcraft.template import SHORT_H, SHORT_W, Template
from clipcraft.transcriber import Transcription

BOLD_FONT = "Arial Black"
RANK_COLORS = ["#FACC15", "#E5E7EB", "#F97316"]  # 1º ouro, 2º prata, 3º bronze
TOP_SAFE = 110  # o YouTube põe ícones no topo; os textos começam abaixo disso
_FONT = [BOLD_FONT]  # fonte dos textos do clipe atual (a mesma da legenda)


@dataclass
class RankState:
    items: list[str]  # items[0] = 1º lugar
    current: int  # índice (0 = 1º) do momento que está passando
    revealed: set[int] = field(default_factory=set)  # já mostrados antes deste


def _c(color: str) -> str:
    return f"&H{color_to_ass(color)}&"


def _alpha(opacity: float) -> str:
    return f"&H{int(round((1 - max(0.0, min(1.0, opacity))) * 255)):02X}&"


def _style(name: str, size: int, color: str, outline_color: str, *, outline: float, shadow: float = 0,
           box: bool = False, align: int = 5, margin_lr: int = 60, font: str | None = None,
           back: str = "&H96000000") -> str:
    return (f"Style: {name},{font or _FONT[0]},{size},&H00{color_to_ass(color)},&H00FFFFFF,&H00{color_to_ass(outline_color)},"
            f"{back},-1,0,0,0,100,100,0,0,{3 if box else 1},{outline},{shadow},{align},{margin_lr},{margin_lr},0,1")


def _emph(text: str, base: str, accent: str) -> str:
    """'RANKING DOS *MELHORES*' → palavra entre * na cor de destaque."""
    out = []
    for i, part in enumerate(re.split(r"\*", text)):
        if part:
            out.append(("{\\1c" + _c(accent) + "}" if i % 2 else "{\\1c" + _c(base) + "}") + escape_ass(part))
    return "".join(out)


def _lines_needed(text: str, size: int, width: int) -> int:
    chars = len(text.replace("*", ""))
    return max(1, math.ceil(chars * size * 0.66 / width))


def ranking_geometry(t: Template, n: int) -> tuple[int, int, int]:
    """(y da lista, passo entre itens, y onde começa o vídeo) no estilo ranking."""
    rk = t.ranking
    title = rk.title.replace("{n}", str(n))
    y_list = TOP_SAFE + int(_lines_needed(title, rk.title_size, SHORT_W - 120) * rk.title_size * 1.2) + 24
    step = int(rk.item_size * 1.36)
    return y_list, step, _even(y_list + n * step + 24)


def _even(v: float) -> int:
    return int(round(v / 2)) * 2


def build_overlay_ass(t: Template, top_h: int, duration: float, out_path: Path, *,
                      transcription: Transcription | None = None, clip_start: float = 0.0,
                      caption_parts: list | None = None,
                      hook_text: str = "", outro_text: str = "", rank: RankState | None = None,
                      show_channel: bool = True) -> Path | None:
    """Escreve o ASS do clipe. Retorna None se não houver nada a desenhar."""
    W, H = SHORT_W, SHORT_H
    _FONT[0] = t.captions.font_name or BOLD_FONT
    end = fmt_time(duration + 0.5)
    styles: list[str] = []
    ev: list[str] = []

    def add(layer: int, start: float, stop: float | None, style: str, text: str) -> None:
        ev.append(f"Dialogue: {layer},{fmt_time(start)},{fmt_time(stop) if stop is not None else end},{style},,0,0,0,,{text}")

    stacked = t.stacked
    lb = t.labels

    # --- Textos de abertura e final --------------------------------------------------------
    hook_text = hook_text.strip()
    outro_text = outro_text.strip()
    hook_end = min(t.hook.duration, duration * 0.6) if hook_text else 0.0
    outro_start = max(hook_end, duration - t.outro.duration) if outro_text else duration + 1
    # Comparação: o VS fica na divisória o tempo todo, então os textos vão logo acima dele.
    # Live: acima da etiqueta do streamer. Ranking: no rodapé do vídeo.
    card_y = {"comparison": top_h - 170, "stream_gameplay": top_h - 230,
              "ranking": int((top_h + H * 0.86) / 2)}.get(t.layout, int(H * 0.30))
    for name, card, text, s0, s1 in (("Hook", t.hook, hook_text, 0.0, hook_end),
                                     ("Outro", t.outro, outro_text, outro_start, duration + 0.5)):
        if not text:
            continue
        styles.append(_style(name, card.font_size, card.color, card.bg_color, outline=22, box=True, margin_lr=120,
                             back=f"&H00{color_to_ass(card.bg_color)}"))
        add(8, s0, s1, name, f"{{\\an5\\pos({W // 2},{card_y})\\fscx60\\fscy60\\t(0,140,\\fscx100\\fscy100)}}"
                             f"{escape_ass(text.upper())}")

    # --- Nomes (comparação) / nome do streamer (live + gameplay) ---------------------------
    if stacked and lb.enabled:
        x = {"left": 40, "center": W // 2, "right": W - 40}[lb.position]
        an_top, an_bot = {"left": (7, 7), "center": (8, 8), "right": (9, 9)}[lb.position]
        vs_on = t.layout == "comparison" and t.vs.enabled
        if lb.style == "tag":
            styles.append(_style("LabelTop", lb.font_size, lb.color, lb.accent("top"), outline=14, box=True,
                                 back=f"&H00{color_to_ass(lb.accent('top'))}"))
            styles.append(_style("LabelBot", lb.font_size, lb.color, lb.accent("bottom"), outline=14, box=True,
                                 back=f"&H00{color_to_ass(lb.accent('bottom'))}"))
            pad = 14
        else:
            size = int(lb.font_size * 1.3)
            styles.append(_style("LabelTop", size, lb.accent("top"), "#000000", outline=6, shadow=3))
            styles.append(_style("LabelBot", size, lb.accent("bottom"), "#000000", outline=6, shadow=3))
            pad = 0
        if t.layout == "stream_gameplay":
            # Etiqueta no pé da câmera, como as clipadas de live
            an = {"left": 1, "center": 2, "right": 3}[lb.position]
            # legenda na divisória? a etiqueta sobe para não encostar nela
            lift = int(t.captions.font_size * 0.6) + 24 if (t.captions.enabled and t.captions.position == "split") else 30
            if lb.top_text.strip():
                add(4, 0, None, "LabelTop", f"{{\\an{an}\\pos({x},{top_h - lift - pad})}}{escape_ass(lb.top_text.upper())}")
            if lb.bottom_text.strip():
                add(4, 0, None, "LabelBot", f"{{\\an{an_bot}\\pos({x},{top_h + 30 + pad})}}{escape_ass(lb.bottom_text.upper())}")
        else:
            y_bot = top_h + 40 + pad + (90 if vs_on and lb.position == "center" else 0)
            if lb.top_text.strip():
                add(4, 0, None, "LabelTop", f"{{\\an{an_top}\\pos({x},{TOP_SAFE + pad})}}{escape_ass(lb.top_text.upper())}")
            if lb.bottom_text.strip():
                add(4, 0, None, "LabelBot", f"{{\\an{an_bot}\\pos({x},{y_bot})}}{escape_ass(lb.bottom_text.upper())}")

    # --- Selo VS ---------------------------------------------------------------------------
    if t.layout == "comparison" and t.vs.enabled and t.vs.text.strip():
        v = t.vs
        styles.append(_style("Vs", v.font_size, v.color, v.outline_color, outline=9, shadow=5))
        tilt = "\\frz6" if v.tilt else ""
        add(6, 0, None, "Vs", f"{{\\an5\\pos({W // 2},{top_h}){tilt}\\fscx40\\fscy40\\t(0,160,\\fscx100\\fscy100)}}"
                                  f"{escape_ass(v.text.upper())}")

    # --- Ranking: título e lista -----------------------------------------------------------
    rk = t.ranking
    if t.layout == "ranking" and rank is not None:
        n = len(rank.items)
        title = rk.title.replace("{n}", str(n))
        styles.append(_style("RankTitle", rk.title_size, rk.title_color, "#000000", outline=6, shadow=3, align=8))
        add(4, 0, None, "RankTitle", f"{{\\an8\\pos({W // 2},{TOP_SAFE})}}{_emph(title, rk.title_color, rk.accent_color)}")
        y, step, _ = ranking_geometry(t, n)
        styles.append(_style("RankItem", rk.item_size, rk.item_color, "#000000", outline=5, shadow=2, align=7))
        for i in range(n):
            num_color = RANK_COLORS[i] if i < 3 else rk.item_color
            label = f"{{\\1c{_c(num_color)}}}{i + 1}."
            if i == rank.current:
                label += (f"{{\\1c{_c(rk.item_color)}\\t(0,180,\\1c{_c(rk.accent_color)})\\t(500,900,\\1c{_c(rk.item_color)})}}"
                          f" {escape_ass(rank.items[i].upper())}")
            elif i in rank.revealed:
                label += f"{{\\1c{_c(rk.item_color)}\\1a&H70&\\3a&H70&\\4a&HB0&}} {escape_ass(rank.items[i].upper())}"
            add(4, 0, None, "RankItem", f"{{\\an7\\pos(60,{y + i * step})}}{label}")

    # --- @ do canal ------------------------------------------------------------------------
    ch = t.channel
    if show_channel and ch.enabled and ch.text.strip():
        boxed = ch.bg_opacity > 0.01
        styles.append(_style("Channel", ch.font_size, ch.color, ch.bg_color if boxed else "#000000",
                             outline=12 if boxed else 3, box=boxed,
                             back=f"{_alpha(ch.bg_opacity)[:-1]}{color_to_ass(ch.bg_color)}" if boxed else "&H96000000"))
        if ch.position == "top" and t.layout != "ranking":
            y_top = TOP_SAFE - 50 if (stacked and lb.enabled and lb.position == "center") or t.layout == "comparison" else TOP_SAFE
            pos = f"\\an8\\pos({W // 2},{max(40, y_top)})"
        else:
            pos = f"\\an2\\pos({W // 2},{int(H * 0.87)})"
        alpha = "" if boxed else "\\1a&H30&\\3a&H30&"
        add(3, 0, None, "Channel", f"{{{pos}{alpha}}}{escape_ass(ch.text.strip())}")

    # --- Legenda ---------------------------------------------------------------------------
    cap = t.captions
    if caption_parts is None:
        caption_parts = [(transcription, clip_start, duration, 0.0, 1.0)] if transcription is not None else []
    if cap.enabled and caption_parts:
        styles.append(caption_style_line(cap, H))
        pos = None
        if cap.position == "split":
            if stacked:
                pos = (W // 2, top_h + (190 if t.layout == "comparison" and t.vs.enabled else 0))
            else:
                pos = (W // 2, int(H * 0.62))
        for tr, src_start, src_dur, offset, speed in caption_parts:
            ev += caption_events(tr, src_start, src_start + src_dur, cap, pos, offset=offset, speed=speed)

    if not ev:
        return None
    out_path.write_text(ass_header(W, H, styles) + "\n".join(ev) + "\n", encoding="utf-8")
    return out_path
