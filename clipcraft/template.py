"""Templates de Short: definem como o clipe final é montado.

Quatro estilos (layout):
- fullscreen       gameplay ocupando a tela toda (9:16)
- stream_gameplay  câmera do streamer em cima, jogo embaixo (do mesmo vídeo)
- comparison       dois vídeos empilhados (ex.: GTA 5 em cima, GTA 6 embaixo), com selo "VS"
- ranking          os melhores momentos num Short só, com a lista numerada no topo (5 → 1)

Todos saem em 1080x1920. Legenda, título de abertura, pergunta final, @ do canal,
narração com voz e música são opcionais em qualquer estilo.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, model_validator

SHORT_W, SHORT_H = 1080, 1920


class OutputFormat(BaseModel):
    width: int = SHORT_W
    height: int = SHORT_H
    fps: int = 30
    video_codec: str = "libx264"
    video_bitrate: str | None = None
    audio_codec: str = "aac"
    preset: str = "fast"
    crf: int = 21


class Region(BaseModel):
    """Retângulo em frações do quadro original (0 a 1)."""

    x: float = Field(0, ge=0, le=1)
    y: float = Field(0, ge=0, le=1)
    w: float = Field(1, gt=0, le=1)
    h: float = Field(1, gt=0, le=1)

    @model_validator(mode="after")
    def _inside(self) -> "Region":
        self.w = min(self.w, 1 - self.x) or 0.05
        self.h = min(self.h, 1 - self.y) or 0.05
        return self


class CaptionStyle(BaseModel):
    enabled: bool = True
    mode: Literal["line", "word"] = "word"
    font_name: str = "Arial Black"  # também usada nos títulos, nomes, VS e ranking
    font_file: str | None = None
    font_size: int = 76
    font_color: str = "#FFFFFF"
    outline_color: str = "#000000"
    outline_width: int = 5
    highlight_color: str = "#FACC15"
    # split = em cima da divisória (estilos empilhados), como nos clipes de streamer
    position: Literal["bottom", "center", "top", "split"] = "bottom"
    max_chars_per_line: int = 18
    max_lines: int = 2
    uppercase: bool = True
    active_scale: float = 1.15
    animation: bool = True  # cada tela de legenda "salta" ao aparecer
    box: bool = False  # texto sobre uma faixa (caixa) em vez de só contorno
    box_color: str = "#000000"
    box_opacity: float = Field(0.75, ge=0, le=1)
    preset: str = ""  # nome do estilo pronto escolhido (só para a interface)
    # Idioma da legenda: "auto" = o que é falado no vídeo; ou um idioma (a fala é traduzida pela IA)
    language: str = "auto"


class ChannelStyle(BaseModel):
    """O @ do canal, sempre visível."""

    enabled: bool = True
    text: str = "@seu_canal"
    position: Literal["top", "bottom"] = "top"
    font_size: int = 44
    color: str = "#FFFFFF"
    bg_color: str = "#000000"
    bg_opacity: float = Field(0.55, ge=0, le=1)


class LabelStyle(BaseModel):
    """Nome de cada metade (comparação) ou do streamer (live + gameplay).

    style "tag": texto numa etiqueta colorida; "text": texto grande colorido com contorno.
    """

    enabled: bool = True
    top_text: str = "VÍDEO 1"
    bottom_text: str = "VÍDEO 2"
    font_size: int = 56
    color: str = "#FFFFFF"  # cor do texto na etiqueta
    bg_color: str = "#8B5CF6"  # legado: cor única das etiquetas
    top_color: str = ""  # cor de destaque de cima (vazio = bg_color)
    bottom_color: str = ""  # cor de destaque de baixo (vazio = bg_color)
    style: Literal["tag", "text"] = "tag"
    position: Literal["left", "center", "right"] = "left"

    def accent(self, which: str) -> str:
        c = self.top_color if which == "top" else self.bottom_color
        return c or self.bg_color


class VsStyle(BaseModel):
    """Selo "VS" no meio da divisória (comparação)."""

    enabled: bool = True
    text: str = "VS"
    font_size: int = 130
    color: str = "#FFFFFF"
    outline_color: str = "#EF4444"
    tilt: bool = True


class TextCard(BaseModel):
    """Texto de destaque por alguns segundos (título de abertura ou pergunta final)."""

    enabled: bool = False
    text: str = ""
    auto: bool = False  # a IA escreve o texto quando ele estiver vazio
    duration: float = Field(3.0, ge=1, le=10)
    font_size: int = 60
    color: str = "#111111"
    bg_color: str = "#FFFFFF"


class RankingStyle(BaseModel):
    """Lista numerada no topo; *palavra* no título sai na cor de destaque."""

    title: str = "RANKING DOS *MELHORES* MOMENTOS"
    title_size: int = 108
    title_color: str = "#FFFFFF"
    accent_color: str = "#22C55E"
    item_size: int = 60
    item_color: str = "#FFFFFF"
    order: Literal["countdown", "countup"] = "countdown"  # countdown = do 5 ao 1 (o melhor por último)
    clip_seconds: float = Field(7.0, ge=3, le=30)  # duração de cada momento


class NarrationStyle(BaseModel):
    """Voz gerada (Piper, local) narrando o clipe."""

    enabled: bool = False
    voice: str = "pt_BR-faber-medium"
    speed: float = Field(1.05, ge=0.7, le=1.5)
    tone: Literal["empolgado", "informativo", "engraçado", "dramático"] = "empolgado"
    volume: float = Field(1.0, ge=0, le=2)
    original_volume: float = Field(0.25, ge=0, le=1)  # som do vídeo durante a narração


class Overlay(BaseModel):
    """Legado (versão antiga): texto livre posicionado com expressões do ffmpeg."""

    type: str = "text"
    text: str | None = None
    image_path: str | None = None
    x: str = "0"
    y: str = "0"
    start: float = 0.0
    end: float | None = None


Layout = Literal["fullscreen", "stream_gameplay", "comparison", "ranking"]


class Template(BaseModel):
    name: str
    description: str = ""
    layout: Layout = "fullscreen"

    # Enquadramento
    fit: Literal["fill", "blur"] = "fill"  # preencher cortando | inteiro com fundo desfocado
    split: float = Field(0.5, ge=0.25, le=0.75)  # altura da parte de cima
    camera_region: Region = Field(default_factory=lambda: Region(x=0.0, y=0.0, w=0.3, h=0.3))
    # Live + gameplay: acha a câmera sozinho em cada corte (cada streamer põe num lugar).
    # Desligado = usa sempre camera_region, marcada à mão.
    camera_auto: bool = True
    game_region: Region = Field(default_factory=Region)
    divider: bool = True
    divider_color: str = "#FFFFFF"
    divider_width: int = 6

    # Comparação
    labels: LabelStyle = Field(default_factory=LabelStyle)
    vs: VsStyle = Field(default_factory=VsStyle)
    audio_source: Literal["top", "bottom"] = "top"

    # Textos de retenção
    hook: TextCard = Field(default_factory=lambda: TextCard(auto=True))  # título nos primeiros segundos
    outro: TextCard = Field(default_factory=lambda: TextCard(duration=2.5))  # pergunta no final
    ranking: RankingStyle = Field(default_factory=RankingStyle)

    channel: ChannelStyle = Field(default_factory=ChannelStyle)
    captions: CaptionStyle = Field(default_factory=CaptionStyle)
    narration: NarrationStyle = Field(default_factory=NarrationStyle)

    # Vídeo de exemplo usado só para a pré-visualização no editor
    sample_video: str | None = None

    output: OutputFormat = Field(default_factory=OutputFormat)
    overlays: list[Overlay] = Field(default_factory=list)
    extra_filters: list[str] = Field(default_factory=list)
    min_clip_duration: float = 8.0
    max_clip_duration: float = 45.0
    whisper_model: str = "base"
    whisper_language: str | None = None

    @model_validator(mode="before")
    @classmethod
    def _migrate(cls, data):
        """Converte templates da versão antiga (sem layout) para o formato novo."""
        if isinstance(data, dict) and "layout" not in data:
            data = dict(data)
            data["layout"] = "fullscreen"
            data["fit"] = "blur" if data.get("fit_with_padding") else "fill"
            texts = [o for o in data.get("overlays", []) if o.get("type") == "text" and o.get("text")]
            if texts:
                data["channel"] = {"enabled": True, "text": texts[0]["text"]}
                data["overlays"] = []
            data.pop("fit_with_padding", None)
        if isinstance(data, dict) and isinstance(data.get("labels"), dict):
            lb = data["labels"]
            if lb.get("bg_color") and not lb.get("top_color"):
                data = dict(data)
                data["labels"] = {**lb, "top_color": lb["bg_color"], "bottom_color": lb.get("bottom_color") or lb["bg_color"]}
        return data

    @model_validator(mode="after")
    def _short(self) -> "Template":
        # Tudo é Short: 1080x1920 sempre.
        self.output.width, self.output.height = SHORT_W, SHORT_H
        return self

    @property
    def needs_second_video(self) -> bool:
        return self.layout == "comparison"

    @property
    def stacked(self) -> bool:
        return self.layout in ("comparison", "stream_gameplay")


def load_template(path: str | Path) -> Template:
    path = Path(path)
    if not path.exists():
        raise FileNotFoundError(f"Template não encontrado: {path}")
    return Template(**json.loads(path.read_text(encoding="utf-8")))


def save_template(template: Template, path: str | Path) -> None:
    Path(path).write_text(template.model_dump_json(indent=2), encoding="utf-8")
