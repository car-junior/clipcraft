"""Legendas ASS sincronizadas a partir da transcrição (Whisper ou narração)."""

from __future__ import annotations

from pathlib import Path

from clipcraft.template import CaptionStyle
from clipcraft.transcriber import Transcription, Word


def escape_ass(text: str) -> str:
    return text.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}").replace("\n", " ")


_escape_ass = escape_ass  # compatibilidade


def fmt_time(t: float) -> str:
    """Segundos → tempo ASS H:MM:SS.cc"""
    t = max(0.0, t)
    cs = int(round(t * 100))
    h, cs = divmod(cs, 360000)
    m, cs = divmod(cs, 6000)
    s, cs = divmod(cs, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


_format_time = fmt_time


def _break_lines(words: list[Word], max_chars: int) -> list[list[Word]]:
    """Quebra palavras em linhas de no máximo max_chars caracteres."""
    lines: list[list[Word]] = []
    current: list[Word] = []
    current_len = 0
    for w in words:
        add = len(w.text) + (1 if current else 0)
        if current and current_len + add > max_chars:
            lines.append(current)
            current, current_len = [w], len(w.text)
        else:
            current.append(w)
            current_len += add
    if current:
        lines.append(current)
    return lines


def _pages(words: list[Word], max_chars: int, max_lines: int) -> list[list[list[Word]]]:
    """Agrupa as linhas em "telas" de até max_lines linhas, mostradas uma por vez."""
    lines = _break_lines(words, max_chars)
    n = max(1, max_lines)
    return [lines[i:i + n] for i in range(0, len(lines), n)]


def color_to_ass(color: str) -> str:
    """Converte nome ou #RRGGBB para o formato ASS (BBGGRR)."""
    mapping = {
        "white": "FFFFFF", "black": "000000", "yellow": "FFFF00", "red": "FF0000",
        "green": "00FF00", "blue": "0000FF", "cyan": "00FFFF", "magenta": "FF00FF",
    }
    hex_color = mapping.get(color.lower().strip(), color.strip().lstrip("#"))
    if len(hex_color) == 6:
        return (hex_color[4:6] + hex_color[2:4] + hex_color[0:2]).upper()
    return "FFFFFF"


def _alignment(height: int, position: str) -> tuple[int, int]:
    """Retorna (Alignment ASS, MarginV). MarginV é a distância da borda."""
    if position == "top":
        return 8, int(height * 0.12)
    if position in ("center", "split"):
        return 5, 0
    return 2, int(height * 0.18)


def caption_style_line(captions: CaptionStyle, height: int) -> str:
    align, margin_v = _alignment(height, captions.position)
    font = captions.font_name or "Arial Black"
    if captions.box:  # faixa atrás do texto (BorderStyle 3: a caixa usa a cor do contorno)
        alpha = f"{int(round((1 - captions.box_opacity) * 255)):02X}"
        box = f"&H{alpha}{color_to_ass(captions.box_color)}"
        return (f"Style: Caption,{font},{captions.font_size},&H00{color_to_ass(captions.font_color)},"
                f"&H00{color_to_ass(captions.highlight_color)},{box},{box},-1,0,0,0,100,100,0,0,3,"
                f"{max(8, captions.font_size // 6)},0,{align},60,60,{margin_v},1")
    return (f"Style: Caption,{font},{captions.font_size},&H00{color_to_ass(captions.font_color)},"
            f"&H00{color_to_ass(captions.highlight_color)},&H00{color_to_ass(captions.outline_color)},"
            f"&H96000000,-1,0,0,0,100,100,0,0,1,{captions.outline_width},2,{align},60,60,{margin_v},1")


def caption_events(transcription: Transcription, clip_start: float, clip_end: float,
                   captions: CaptionStyle, pos: tuple[int, int] | None = None,
                   offset: float = 0.0, speed: float = 1.0) -> list[str]:
    """Eventos ASS da legenda. `pos` fixa o centro do texto (ex.: em cima da divisória).
    `offset` e `speed` põem o trecho no tempo do Short (ex.: câmera lenta, vídeo de baixo tocando depois)."""
    words = [Word(w.text, offset + w.start / speed, offset + w.end / speed)
             for w in transcription.words_in_range(clip_start, clip_end)]
    if not words:
        return []
    lead = f"{{\\an5\\pos({pos[0]},{pos[1]})}}" if pos else ""
    hi = color_to_ass(captions.highlight_color)
    base = color_to_ass(captions.font_color)
    scale = int(round(captions.active_scale * 100))

    def fmt(w: Word) -> str:
        return escape_ass(w.text.upper() if captions.uppercase else w.text)

    events: list[str] = []
    pages = _pages(words, captions.max_chars_per_line, captions.max_lines)
    for p_idx, page in enumerate(pages):
        page_words = [w for line in page for w in line]
        # A tela fica visível até a próxima começar (sem piscar entre palavras)
        next_start = pages[p_idx + 1][0][0].start if p_idx + 1 < len(pages) else page_words[-1].end + 0.3
        page_end = min(next_start, page_words[-1].end + 0.8)

        if captions.mode == "word":
            for i, active in enumerate(page_words):
                end = page_words[i + 1].start if i + 1 < len(page_words) else page_end
                k = 0
                rendered = []
                for line in page:
                    parts = []
                    for w in line:
                        if k == i:
                            pop = (f"\\fscx{int(scale * 0.8)}\\fscy{int(scale * 0.8)}\\t(0,90,\\fscx{scale}\\fscy{scale})"
                                   if captions.animation else f"\\fscx{scale}\\fscy{scale}")
                            parts.append(f"{{\\1c&H{hi}&{pop}}}{fmt(w)}")
                        else:
                            parts.append(f"{{\\1c&H{base}&\\fscx100\\fscy100}}{fmt(w)}")
                        k += 1
                    rendered.append(" ".join(parts))
                joined = "\\N".join(rendered)
                events.append(f"Dialogue: 5,{fmt_time(active.start)},{fmt_time(max(end, active.start + 0.05))},"
                              f"Caption,,0,0,0,,{lead}{joined}")
        else:
            pop = "{\\fscx80\\fscy80\\t(0,100,\\fscx100\\fscy100)}" if captions.animation else ""
            text = "\\N".join(" ".join(fmt(w) for w in line) for line in page)
            events.append(f"Dialogue: 5,{fmt_time(page_words[0].start)},{fmt_time(page_end)},"
                          f"Caption,,0,0,0,,{lead}{pop}{text}")
    return events


def ass_header(width: int, height: int, styles: list[str]) -> str:
    return (
        "[Script Info]\nTitle: ClipCraft\nScriptType: v4.00+\nWrapStyle: 0\nScaledBorderAndShadow: yes\n"
        f"PlayResX: {width}\nPlayResY: {height}\n\n[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, "
        "Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, "
        "MarginL, MarginR, MarginV, Encoding\n"
        + "\n".join(styles)
        + "\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    )


def generate_ass(transcription: Transcription, clip_start: float, clip_end: float, captions: CaptionStyle,
                 width: int, height: int, output_path: Path) -> Path:
    """Só a legenda (usado por ferramentas antigas e testes)."""
    output_path = Path(output_path)
    events = caption_events(transcription, clip_start, clip_end, captions)
    if not events:
        output_path.write_text("", encoding="utf-8")
        return output_path
    output_path.write_text(ass_header(width, height, [caption_style_line(captions, height)]) + "\n".join(events),
                           encoding="utf-8")
    return output_path
