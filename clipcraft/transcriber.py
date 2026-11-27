"""Transcricao de audio com Whisper local."""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import whisper

logger = logging.getLogger("clipcraft")

_MODEL: whisper.Whisper | None = None
_MODEL_NAME: str | None = None


def get_model(model_size: str = "base") -> whisper.Whisper:
    """Carrega o modelo Whisper uma unica vez (recarrega se o tamanho mudar)."""
    global _MODEL, _MODEL_NAME
    if _MODEL is None or _MODEL_NAME != model_size:
        logger.info("Carregando modelo Whisper: %s (o primeiro uso baixa o modelo)", model_size)
        _MODEL = whisper.load_model(model_size)
        _MODEL_NAME = model_size
    return _MODEL


@dataclass
class Word:
    text: str
    start: float
    end: float


@dataclass
class TranscriptionSegment:
    id: int
    start: float
    end: float
    text: str
    words: list[Word]


class Transcription:
    def __init__(self, segments: list[TranscriptionSegment], language: str):
        self.segments = segments
        self.language = language

    def text_in_range(self, start: float, end: float) -> str:
        """Concatena o texto falado dentro de um intervalo de tempo."""
        parts = [
            seg.text.strip()
            for seg in self.segments
            if seg.end > start and seg.start < end
        ]
        return " ".join(parts)

    def words_in_range(self, start: float, end: float) -> list[Word]:
        """Retorna palavras dentro de um intervalo, com tempo relativo ao clipe."""
        words: list[Word] = []
        for seg in self.segments:
            for w in seg.words:
                if w.end > start and w.start < end:
                    words.append(Word(w.text, w.start - start, w.end - start))
        return words


def _extract_words(segment: dict[str, Any]) -> list[Word]:
    words: list[Word] = []
    for w in segment.get("words", []):
        words.append(
            Word(
                text=w.get("word", "").strip(),
                start=float(w.get("start", 0)),
                end=float(w.get("end", 0)),
            )
        )
    return words


def transcribe(
    audio_path: str | Path,
    model_size: str = "base",
    language: str | None = None,
    device: str | None = None,
) -> Transcription:
    """Transcreve um arquivo de audio/video local com timestamps de palavras."""
    audio_path = Path(audio_path)
    if not audio_path.exists():
        raise FileNotFoundError(f"Arquivo nao encontrado: {audio_path}")

    model = get_model(model_size)

    logger.info("Transcrevendo: %s", audio_path)
    kwargs: dict[str, Any] = {"audio": str(audio_path), "word_timestamps": True}
    if language:
        kwargs["language"] = language
    if device:
        kwargs["fp16"] = device == "cuda"

    result = model.transcribe(**kwargs)

    segments = [
        TranscriptionSegment(
            id=seg.get("id", idx),
            start=float(seg["start"]),
            end=float(seg["end"]),
            text=seg.get("text", "").strip(),
            words=_extract_words(seg),
        )
        for idx, seg in enumerate(result.get("segments", []))
    ]

    logger.info("Transcricao concluida: %d segmentos", len(segments))
    return Transcription(segments=segments, language=result.get("language", "unknown"))
