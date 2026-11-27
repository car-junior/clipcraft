"""Download de vídeos com yt-dlp.

Para o YouTube não bloquear ("Sign in to confirm you're not a bot"):
- usa a sessão do YouTube salva pelo próprio app (janela "Entrar no YouTube"),
  exportada para <data>/cookies/youtube.txt; ou, se preferir, os cookies de um
  navegador instalado (Ajustes > YouTube);
- ativa um motor JavaScript (Deno, Node ou o Node embutido no Electron), que o
  YouTube passou a exigir para liberar os formatos.
"""

from __future__ import annotations

import logging
import os
import shutil
from pathlib import Path

import yt_dlp

from clipcraft.settings import data_dir, load_settings
from clipcraft.utils import ensure_dir

logger = logging.getLogger("clipcraft")

BOT_MARKERS = ("confirm you", "not a bot", "sign in to confirm", "use --cookies", "cookies-from-browser")


class YouTubeLoginRequired(RuntimeError):
    """O site pediu login (anti-robô, idade ou vídeo privado)."""


def cookies_file() -> Path:
    return data_dir() / "cookies" / "youtube.txt"


def has_youtube_session() -> bool:
    f = cookies_file()
    try:
        return f.is_file() and "LOGIN_INFO" in f.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return False


def js_runtimes() -> dict:
    """Motor JavaScript para o yt-dlp resolver os desafios do YouTube."""
    if shutil.which("deno"):
        return {"deno": {}}
    if shutil.which("node"):
        return {"node": {}}
    # Dentro do app: o executável do Electron funciona como Node (ELECTRON_RUN_AS_NODE=1)
    embedded = os.getenv("CLIPCRAFT_NODE")
    if embedded and os.getenv("ELECTRON_RUN_AS_NODE") == "1":
        return {"node": {"path": embedded}}
    return {"deno": {}}


def auth_options() -> dict:
    opts: dict = {"js_runtimes": js_runtimes()}
    if has_youtube_session():
        opts["cookiefile"] = str(cookies_file())
    else:
        browser = load_settings().cookies_browser
        if browser:
            opts["cookiesfrombrowser"] = (browser,)
    return opts


def _friendly(exc: Exception) -> Exception:
    msg = str(exc)
    low = msg.lower()
    if any(m in low for m in BOT_MARKERS) or "sign in to confirm your age" in low or "private video" in low:
        if has_youtube_session():
            return YouTubeLoginRequired(
                "O YouTube ainda pediu login. Sua sessão pode ter expirado: clique em “Entrar no YouTube” de novo."
            )
        return YouTubeLoginRequired(
            "O YouTube pediu para confirmar que você não é um robô. Clique em “Entrar no YouTube”, faça login "
            "na janela que abrir e o corte é repetido sozinho."
        )
    if "could not copy" in low and "cookie" in low:
        return RuntimeError(
            "Não consegui ler os cookies do navegador (ele precisa estar fechado). Prefira “Entrar no YouTube”."
        )
    return exc


def download_video(
    url: str,
    output_dir: Path,
    filename: str | None = None,
    quality: str = "bestvideo[height<=1080]+bestaudio/best",
    progress_hook=None,
) -> Path:
    """Baixa um vídeo para output_dir. Retorna o caminho do arquivo."""
    ensure_dir(output_dir)
    outtmpl = str(output_dir / (filename or "%(title).80s.%(ext)s"))

    ydl_opts: dict = {
        "format": quality,
        "outtmpl": outtmpl,
        "merge_output_format": "mp4",
        "postprocessors": [{"key": "FFmpegVideoConvertor", "preferedformat": "mp4"}],
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "restrictfilenames": True,
        "noplaylist": True,
        **auth_options(),
    }
    if progress_hook:
        ydl_opts["progress_hooks"] = [progress_hook]

    logger.info("Baixando: %s%s", url, " (com sessão do YouTube)" if "cookiefile" in ydl_opts else "")
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=True)
            if info is None:
                raise RuntimeError("Não foi possível obter informações do vídeo.")
            downloaded = Path(ydl.prepare_filename(info))
    except yt_dlp.utils.DownloadError as exc:
        raise _friendly(exc) from None
    if not downloaded.exists():  # a extensão pode mudar depois do merge
        candidates = list(output_dir.glob(downloaded.stem + ".*"))
        if candidates:
            downloaded = candidates[0]
    logger.info("Download concluído: %s", downloaded.name)
    return downloaded
