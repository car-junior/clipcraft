"""Fontes das legendas e textos do Short.

Fontes do Google Fonts (licença OFL, livres para uso comercial) baixadas para `data/fonts` na
primeira vez, mais as fontes que já vêm no Windows. O ffmpeg (libass) acha as baixadas pelo
`fontsdir`; a interface carrega o mesmo arquivo para a prévia ficar igual ao vídeo.
"""

from __future__ import annotations

import logging
import os
import threading
from pathlib import Path

import requests

from clipcraft.settings import data_dir

logger = logging.getLogger("clipcraft")

_RAW = "https://raw.githubusercontent.com/google/fonts/main/ofl"

# nome (como aparece no ASS e na interface) -> (arquivo, url, descrição curta)
GOOGLE_FONTS: dict[str, tuple[str, str, str]] = {
    "Poppins Black": ("Poppins-Black.ttf", f"{_RAW}/poppins/Poppins-Black.ttf", "Moderna e redonda, a dos Shorts virais"),
    "Poppins ExtraBold": ("Poppins-ExtraBold.ttf", f"{_RAW}/poppins/Poppins-ExtraBold.ttf", "Moderna, um pouco mais leve"),
    "Anton": ("Anton-Regular.ttf", f"{_RAW}/anton/Anton-Regular.ttf", "Alta e condensada, cabe muito texto"),
    "Bebas Neue": ("BebasNeue-Regular.ttf", f"{_RAW}/bebasneue/BebasNeue-Regular.ttf", "Fina e elegante, só maiúsculas"),
    "Archivo Black": ("ArchivoBlack-Regular.ttf", f"{_RAW}/archivoblack/ArchivoBlack-Regular.ttf", "Pesada e larga"),
    "Bangers": ("Bangers-Regular.ttf", f"{_RAW}/bangers/Bangers-Regular.ttf", "Estilo quadrinhos, divertida"),
    "Lilita One": ("LilitaOne-Regular.ttf", f"{_RAW}/lilitaone/LilitaOne-Regular.ttf", "Arredondada e amigável"),
}

SYSTEM_FONTS: dict[str, tuple[str, str]] = {
    "Arial Black": ("ariblk.ttf", "Clássica, vem no Windows"),
    "Impact": ("impact.ttf", "Clássica de meme, vem no Windows"),
    "Segoe UI Black": ("seguibl.ttf", "Do Windows"),
}

DEFAULT_FONT = "Poppins Black"
# Fontes que já vêm com o app (instalador): a legenda nunca depende de download
BUNDLED_DIR = Path(__file__).resolve().parent / "fonts"
_lock = threading.Lock()


def fonts_dir() -> Path:
    d = data_dir() / "fonts"
    d.mkdir(parents=True, exist_ok=True)
    return d


def font_file(name: str) -> Path | None:
    """Arquivo da fonte (baixada ou do Windows), ou None se não existir."""
    if name in GOOGLE_FONTS:
        p = fonts_dir() / GOOGLE_FONTS[name][0]
        return p if p.exists() else None
    if name in SYSTEM_FONTS:
        p = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts" / SYSTEM_FONTS[name][0]
        return p if p.exists() else None
    return None


def ensure_font(name: str) -> Path | None:
    """Baixa a fonte do Google na primeira vez. Sem internet, devolve None (o vídeo usa uma fonte padrão)."""
    if name not in GOOGLE_FONTS:
        return font_file(name)
    with _lock:
        p = fonts_dir() / GOOGLE_FONTS[name][0]
        if p.exists() and p.stat().st_size > 10_000:
            return p
        bundled = BUNDLED_DIR / GOOGLE_FONTS[name][0]
        if bundled.exists():
            import shutil

            shutil.copyfile(bundled, p)
            return p
        try:
            r = requests.get(GOOGLE_FONTS[name][1], timeout=60)
            r.raise_for_status()
            tmp = p.with_suffix(".part")
            tmp.write_bytes(r.content)
            tmp.replace(p)
            logger.info("Fonte baixada: %s", name)
            return p
        except Exception as exc:
            logger.warning("Não consegui baixar a fonte %s: %s", name, exc)
            return None


def ensure_all_in_background() -> None:
    """Baixa as fontes do catálogo (menos de 2 MB no total) sem travar a abertura do app."""
    def work():
        for name in GOOGLE_FONTS:
            ensure_font(name)

    for name in GOOGLE_FONTS:  # as que vêm com o app: na hora (cópia local, sem internet)
        if (BUNDLED_DIR / GOOGLE_FONTS[name][0]).exists():
            ensure_font(name)
    threading.Thread(target=work, daemon=True, name="fonts").start()


def catalog() -> list[dict]:
    out = []
    for name, (file, _, desc) in GOOGLE_FONTS.items():
        out.append({"name": name, "file": file, "description": desc, "source": "google",
                    "available": font_file(name) is not None})
    for name, (file, desc) in SYSTEM_FONTS.items():
        out.append({"name": name, "file": file, "description": desc, "source": "system",
                    "available": font_file(name) is not None})
    return out
