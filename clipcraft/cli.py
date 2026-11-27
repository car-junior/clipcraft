"""Interface de linha de comando do ClipCraft."""

from __future__ import annotations

import logging
import os
from pathlib import Path

import click
from dotenv import load_dotenv

from clipcraft import __version__
from clipcraft.pipeline import PipelineConfig, run_pipeline
from clipcraft.template import Template, load_template, save_template
from clipcraft.utils import ensure_dir, setup_logging

load_dotenv()
logger = logging.getLogger("clipcraft")


@click.group()
@click.version_option(version=__version__)
def main() -> None:
    """ClipCraft - corte inteligente de videos com contexto e templates."""
    setup_logging()


@main.command()
@click.argument("source")
@click.option(
    "--context",
    "-c",
    required=True,
    help="O que voce quer extrair do video. Ex: 'carros batendo', 'gol de bicycle'.",
)
@click.option(
    "--template",
    "-t",
    required=True,
    type=click.Path(exists=True),
    help="Caminho do arquivo de template JSON.",
)
@click.option(
    "--output-dir",
    "-o",
    default="./output",
    type=click.Path(),
    help="Pasta onde os clipes serao salvos.",
)
@click.option(
    "--interval",
    default=2.0,
    show_default=True,
    help="Intervalo em segundos entre frames extraidos.",
)
@click.option(
    "--window",
    default=10.0,
    show_default=True,
    help="Tamanho da janela de analise em segundos.",
)
@click.option(
    "--stride",
    default=5.0,
    show_default=True,
    help="Avanco entre janelas em segundos.",
)
@click.option(
    "--top-k",
    default=5,
    show_default=True,
    help="Numero maximo de clipes a gerar.",
)
@click.option(
    "--score-threshold",
    default=6.0,
    show_default=True,
    help="Nota minima (0-10) para um clipe ser gerado.",
)
@click.option(
    "--model",
    default=lambda: os.getenv("VISION_MODEL", "gpt-4o-mini"),
    show_default=True,
    help="Modelo de visao usado para analisar frames.",
)
@click.option(
    "--whisper-model",
    default=lambda: os.getenv("WHISPER_MODEL", "base"),
    show_default=True,
    help="Modelo Whisper para legendas/transcricao.",
)
@click.option(
    "--whisper-language",
    default=lambda: os.getenv("WHISPER_LANGUAGE") or None,
    show_default=True,
    help="Idioma do audio (ex: pt, en). Deixe em branco para auto.",
)
@click.option(
    "--keep-frames",
    is_flag=True,
    help="Mantem os frames extraidos apos a geracao.",
)
def clip(
    source: str,
    context: str,
    template: str,
    output_dir: str,
    interval: float,
    window: float,
    stride: float,
    top_k: int,
    score_threshold: float,
    model: str,
    whisper_model: str,
    whisper_language: str | None,
    keep_frames: bool,
) -> None:
    """Baixa/analisa um video e gera clipes com base no contexto e template."""
    tmpl = load_template(template)
    config = PipelineConfig(
        source=source,
        context=context,
        template=tmpl,
        output_dir=Path(output_dir),
        model=model,
        whisper_model=whisper_model,
        whisper_language=whisper_language,
        interval=interval,
        window=window,
        stride=stride,
        top_k=top_k,
        score_threshold=score_threshold,
        keep_frames=keep_frames,
    )

    def progress(stage: str, frac: float, msg: str) -> None:
        logger.info("[%s %3.0f%%] %s", stage, frac * 100, msg)

    result = run_pipeline(config, progress)
    logger.info("Pronto! %d clipes salvos em: %s", len(result.clips), config.output_dir / "clips")


@main.command()
@click.argument("name")
@click.option(
    "--format",
    type=click.Choice(["9:16", "1:1", "16:9"]),
    default="9:16",
    show_default=True,
)
@click.option(
    "--captions/--no-captions",
    default=False,
    help="Ativa legendas sincronizadas no template.",
)
def init_template(name: str, format: str, captions: bool) -> None:
    """Cria um template de exemplo na pasta templates/."""
    mapping = {
        "9:16": (1080, 1920),
        "1:1": (1080, 1080),
        "16:9": (1920, 1080),
    }
    width, height = mapping[format]
    template = Template(
        name=name,
        description=f"Template {format} gerado automaticamente",
        output={"width": width, "height": height},
        captions={"enabled": captions, "mode": "word"},
    )
    path = Path("templates") / f"{name}.json"
    ensure_dir(path.parent)
    save_template(template, path)
    logger.info("Template criado: %s", path)


if __name__ == "__main__":
    main()
