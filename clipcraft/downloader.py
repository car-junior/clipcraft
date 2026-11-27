"""Download de videos e lives usando yt-dlp."""

from __future__ import annotations

import logging
from pathlib import Path

import yt_dlp

from clipcraft.utils import ensure_dir

logger = logging.getLogger("clipcraft")


def download_video(
    url: str,
    output_dir: Path,
    filename: str | None = None,
    quality: str = "bestvideo[height<=1080]+bestaudio/best",
    progress_hook=None,
) -> Path:
    """Baixa um video/live para output_dir. Retorna o caminho do arquivo."""
    ensure_dir(output_dir)

    outtmpl = str(output_dir / (filename or "%(title)s.%(ext)s"))

    ydl_opts: dict = {
        "format": quality,
        "outtmpl": outtmpl,
        "merge_output_format": "mp4",
        "postprocessors": [
            {
                "key": "FFmpegVideoConvertor",
                "preferedformat": "mp4",
            }
        ],
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "restrictfilenames": True,
    }
    if progress_hook:
        ydl_opts["progress_hooks"] = [progress_hook]

    logger.info("Baixando: %s", url)
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=True)
        if info is None:
            raise RuntimeError("Nao foi possivel obter informacoes do video.")
        downloaded = Path(ydl.prepare_filename(info))
        # Pode ter mudado extensao apos merge
        if not downloaded.exists():
            candidates = list(output_dir.glob(downloaded.stem + ".*"))
            if candidates:
                downloaded = candidates[0]
        logger.info("Download concluido: %s", downloaded)
        return downloaded
