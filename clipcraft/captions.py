"""Geracao de legendas ASS sincronizadas a partir de transcricao Whisper."""

from __future__ import annotations

from pathlib import Path

from clipcraft.template import CaptionStyle
from clipcraft.transcriber import Transcription, Word


def _escape_ass(text: str) -> str:
    return text.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}")


def _format_time(t: float) -> str:
    """Formata segundos para tempo ASS H:MM:SS.cc"""
    hours = int(t // 3600)
    minutes = int((t % 3600) // 60)
    seconds = int(t % 60)
    cents = int(round((t - int(t)) * 100))
    return f"{hours}:{minutes:02d}:{seconds:02d}.{cents:02d}"


def _break_lines(words: list[Word], max_chars: int) -> list[list[Word]]:
    """Quebra palavras em linhas de no maximo max_chars caracteres."""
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
    """Agrupa as linhas em "telas" de ate max_lines linhas, mostradas uma por vez."""
    lines = _break_lines(words, max_chars)
    n = max(1, max_lines)
    return [lines[i:i + n] for i in range(0, len(lines), n)]


def _word_style(captions: CaptionStyle, is_active: bool) -> str:
    color = captions.highlight_color if is_active else captions.font_color
    scale = int(round((captions.active_scale if is_active else 1.0) * 100))
    return f"{{\\c&H{color_to_ass(color)}&\\fscx{scale}\\fscy{scale}}}"


def color_to_ass(color: str) -> str:
    """Converte nome ou #RRGGBB para o formato ASS (BBGGRR)."""
    mapping = {
        "white": "FFFFFF",
        "black": "000000",
        "yellow": "FFFF00",
        "red": "FF0000",
        "green": "00FF00",
        "blue": "0000FF",
        "cyan": "00FFFF",
        "magenta": "FF00FF",
    }
    hex_color = mapping.get(color.lower(), color.lstrip("#"))
    if len(hex_color) == 6:
        return hex_color[4:6] + hex_color[2:4] + hex_color[0:2]
    return "FFFFFF"


def _alignment(height: int, position: str) -> tuple[int, int]:
    """Retorna (Alignment ASS, MarginV). MarginV e a distancia da borda."""
    if position == "top":
        return 8, int(height * 0.12)
    if position == "center":
        return 5, 0
    return 2, int(height * 0.18)


def generate_ass(
    transcription: Transcription,
    clip_start: float,
    clip_end: float,
    captions: CaptionStyle,
    width: int,
    height: int,
    output_path: Path,
) -> Path:
    """Gera arquivo ASS com legendas sincronizadas para o clipe."""
    output_path = Path(output_path)
    words = transcription.words_in_range(clip_start, clip_end)
    if not words:
        output_path.write_text("", encoding="utf-8")
        return output_path

    align, margin_v = _alignment(height, captions.position)
    font = captions.font_file or captions.font_name or "Arial"
    font = font.replace("\\", "/")

    header = f"""[Script Info]
Title: ClipCraft Captions
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{font},{captions.font_size},&H{color_to_ass(captions.font_color)}&,&H{color_to_ass(captions.highlight_color)}&,&H{color_to_ass(captions.outline_color)}&,&H00000000&,-1,0,0,0,100,100,0,0,1,{captions.outline_width},0,{align},60,60,{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""

    events: list[str] = []

    def fmt(w: Word) -> str:
        return _escape_ass(w.text.upper() if captions.uppercase else w.text)

    pages = _pages(words, captions.max_chars_per_line, captions.max_lines)
    for p_idx, page in enumerate(pages):
        page_words = [w for line in page for w in line]
        # A tela fica visivel ate a proxima comecar (sem piscar entre palavras)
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
                        parts.append(f"{_word_style(captions, k == i)}{fmt(w)}")
                        k += 1
                    rendered.append(" ".join(parts))
                text = "\\N".join(rendered)
                events.append(
                    f"Dialogue: 0,{_format_time(active.start)},{_format_time(max(end, active.start + 0.05))},"
                    f"Default,,0,0,0,,{text}"
                )
        else:
            text = "\\N".join(" ".join(fmt(w) for w in line) for line in page)
            events.append(
                f"Dialogue: 0,{_format_time(page_words[0].start)},{_format_time(page_end)},"
                f"Default,,0,0,0,,{text}"
            )

    output_path.write_text(header + "\n".join(events), encoding="utf-8")
    return output_path
