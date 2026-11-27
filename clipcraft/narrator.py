"""Narração com voz gerada localmente (Piper TTS).

As vozes são baixadas na primeira vez (~60 MB cada) para <data>/voices.
"""

from __future__ import annotations

import logging
import wave
from pathlib import Path

import requests

from clipcraft.settings import data_dir

logger = logging.getLogger("clipcraft")

HF = "https://huggingface.co/rhasspy/piper-voices/resolve/main"

VOICES = [
    {"id": "pt_BR-faber-medium", "name": "Faber", "lang": "Português (BR)", "gender": "masculina", "path": "pt/pt_BR/faber/medium"},
    {"id": "pt_BR-cadu-medium", "name": "Cadu", "lang": "Português (BR)", "gender": "masculina", "path": "pt/pt_BR/cadu/medium"},
    {"id": "pt_BR-jeff-medium", "name": "Jeff", "lang": "Português (BR)", "gender": "masculina", "path": "pt/pt_BR/jeff/medium"},
    {"id": "en_US-lessac-medium", "name": "Lessac", "lang": "Inglês (EUA)", "gender": "feminina", "path": "en/en_US/lessac/medium"},
    {"id": "en_US-ryan-medium", "name": "Ryan", "lang": "Inglês (EUA)", "gender": "masculina", "path": "en/en_US/ryan/medium"},
]


def voices_dir() -> Path:
    d = data_dir() / "voices"
    d.mkdir(parents=True, exist_ok=True)
    return d


def voice_info(voice_id: str) -> dict:
    v = next((v for v in VOICES if v["id"] == voice_id), None)
    if not v:
        raise ValueError(f"Voz desconhecida: {voice_id}")
    return v


def voice_language(voice_id: str) -> str:
    return "pt" if voice_id.startswith("pt") else "en"


def is_voice_downloaded(voice_id: str) -> bool:
    d = voices_dir()
    return (d / f"{voice_id}.onnx").exists() and (d / f"{voice_id}.onnx.json").exists()


def download_voice(voice_id: str, progress=None) -> Path:
    """Baixa a voz se ainda não existir. progress(frac|None, msg)."""
    v = voice_info(voice_id)
    d = voices_dir()
    for suffix in (".onnx.json", ".onnx"):
        dest = d / f"{voice_id}{suffix}"
        if dest.exists():
            continue
        url = f"{HF}/{v['path']}/{voice_id}{suffix}"
        part = dest.with_suffix(dest.suffix + ".part")
        with requests.get(url, stream=True, timeout=30) as r:
            r.raise_for_status()
            total = int(r.headers.get("content-length") or 0)
            done = 0
            with open(part, "wb") as f:
                for chunk in r.iter_content(1024 * 256):
                    f.write(chunk)
                    done += len(chunk)
                    if progress and total and suffix == ".onnx":
                        progress(done / total, f"Baixando a voz {v['name']}: {done / 1e6:.0f} de {total / 1e6:.0f} MB")
        part.replace(dest)
    return d / f"{voice_id}.onnx"


_cache: dict[str, object] = {}


def synthesize(text: str, voice_id: str, out_wav: Path, speed: float = 1.0) -> float:
    """Gera o áudio da narração. Retorna a duração em segundos."""
    from piper import PiperVoice, SynthesisConfig

    model = download_voice(voice_id)
    voice = _cache.get(voice_id)
    if voice is None:
        voice = PiperVoice.load(model)
        _cache[voice_id] = voice
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out_wav), "wb") as wf:
        voice.synthesize_wav(text, wf, syn_config=SynthesisConfig(length_scale=1.0 / max(0.5, speed)))
    with wave.open(str(out_wav), "rb") as wf:
        return wf.getnframes() / float(wf.getframerate())
