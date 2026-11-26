"""Interface de linha de comando do ClipCraft."""

from __future__ import annotations

import logging
import os
from pathlib import Path

import click
from dotenv import load_dotenv

from clipcraft import __version__
from clipcraft.analyzer import ClipSuggestion, analyze_window, get_client, merge_suggestions
from clipcraft.clip_generator import render_clip
from clipcraft.downloader import download_video
from clipcraft.frame_extractor import build_windows, extract_frames
from clipcraft.template import Template, load_template
from clipcraft.utils import ensure_dir, setup_logging, video_duration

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
    keep_frames: bool,
) -> None:
    """Baixa/analisa um video e gera clipes com base no contexto e template."""
    out_root = Path(output_dir)
    ensure_dir(out_root)

    tmpl = load_template(template)
    client = get_client()

    # 1. Obter video
    if source.startswith("http://") or source.startswith("https://"):
        work_dir = out_root / "downloads"
        video_path = download_video(source, work_dir)
    else:
        video_path = Path(source)
        if not video_path.exists():
            raise click.ClickException(f"Arquivo nao encontrado: {video_path}")

    duration = video_duration(video_path)

    # 2. Extrair frames
    frames_dir = out_root / "frames"
    frames = extract_frames(video_path, frames_dir, interval_seconds=interval)

    # 3. Montar janelas
    windows = build_windows(frames, interval, window_seconds=window, stride_seconds=stride)

    # 4. Analisar cada janela
    suggestions: list[ClipSuggestion] = []
    for idx, win in enumerate(windows, 1):
        logger.info("Analisando janela %d/%d (%.1fs - %.1fs)", idx, len(windows), win.start, win.end)
        suggestion = analyze_window(
            client=client,
            model=model,
            window=win,
            context=context,
            duration_hint=duration,
            template=tmpl,
        )
        if suggestion and suggestion.score >= score_threshold:
            suggestions.append(suggestion)

    if not suggestions:
        logger.warning("Nenhum momento relevante encontrado para: %s", context)
        return

    # 5. Mesclar e ranquear
    merged = merge_suggestions(suggestions)
    merged.sort(key=lambda s: s.score, reverse=True)
    selected = merged[:top_k]

    logger.info("%d clipes selecionados para renderizacao", len(selected))

    # 6. Renderizar clipes
    clips_dir = out_root / "clips"
    ensure_dir(clips_dir)
    for idx, sugg in enumerate(selected, 1):
        output_path = clips_dir / f"clip_{idx:02d}_{sugg.start:.0f}-{sugg.end:.0f}.mp4"
        render_clip(video_path, output_path, sugg.start, sugg.end, tmpl)

    logger.info("Pronto! Clipes salvos em: %s", clips_dir)

    if not keep_frames:
        import shutil

        shutil.rmtree(frames_dir, ignore_errors=True)


@main.command()
@click.argument("name")
@click.option(
    "--format",
    type=click.Choice(["9:16", "1:1", "16:9"]),
    default="9:16",
    show_default=True,
)
def init_template(name: str, format: str) -> None:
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
    )
    path = Path("templates") / f"{name}.json"
    ensure_dir(path.parent)
    path.write_text(template.model_dump_json(indent=2), encoding="utf-8")
    logger.info("Template criado: %s", path)


if __name__ == "__main__":
    main()
