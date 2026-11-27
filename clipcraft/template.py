"""Carregamento e aplicacao de templates de video."""

from __future__ import annotations

import json
from pathlib import Path

from pydantic import BaseModel, Field


class OutputFormat(BaseModel):
    width: int = 1080
    height: int = 1920
    fps: int = 30
    video_codec: str = "libx264"
    video_bitrate: str | None = None
    audio_codec: str = "aac"
    preset: str = "fast"
    crf: int = 23


class CaptionStyle(BaseModel):
    enabled: bool = False
    # Modo de legenda: line (linha atual) ou word (palavra por palavra)
    mode: str = "line"  # line | word
    font_file: str | None = None
    font_size: int = 48
    font_color: str = "white"
    outline_color: str = "black"
    outline_width: int = 4
    highlight_color: str = "yellow"  # cor da palavra ativa no modo word
    position: str = "bottom"  # bottom, top, center
    max_chars_per_line: int = 24
    max_lines: int = 2
    uppercase: bool = True
    # Animacao simples: scale da palavra ativa (apenas word)
    active_scale: float = 1.2


class Overlay(BaseModel):
    type: str = "text"  # text | image
    text: str | None = None
    image_path: str | None = None
    x: str = "0"
    y: str = "0"
    start: float = 0.0
    end: float | None = None


class Template(BaseModel):
    name: str
    description: str = ""
    output: OutputFormat = Field(default_factory=OutputFormat)
    captions: CaptionStyle = Field(default_factory=CaptionStyle)
    overlays: list[Overlay] = Field(default_factory=list)
    # Filtros extras do ffmpeg aplicados ao final
    extra_filters: list[str] = Field(default_factory=list)
    # Se verdadeiro, preenche com padding preto ao inves de esticar/cortar
    fit_with_padding: bool = True
    # Duracao minima e maxima de cada clipe em segundos
    min_clip_duration: float = 5.0
    max_clip_duration: float = 60.0
    # Modelo whisper usado para legendas/transcricao
    whisper_model: str = "base"
    # Idioma do audio (None = auto)
    whisper_language: str | None = None


def load_template(path: str | Path) -> Template:
    path = Path(path)
    if not path.exists():
        raise FileNotFoundError(f"Template nao encontrado: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    return Template(**data)


def save_template(template: Template, path: str | Path) -> None:
    path = Path(path)
    path.write_text(template.model_dump_json(indent=2), encoding="utf-8")
