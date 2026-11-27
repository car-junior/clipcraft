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


def align_script(script: str, heard: Transcription, offset: float = 0.0) -> Transcription:
    """Legenda com o TEXTO EXATO da narração, usando só os tempos do Whisper.

    Se o número de palavras bate, usa o tempo de cada uma; senão distribui as
    palavras do texto pelos trechos falados, proporcional ao tamanho de cada uma.
    """
    words = script.split()
    heard_words = [w for s in heard.segments for w in s.words]
    out: list[Word] = []
    if words and len(heard_words) == len(words):
        out = [Word(t, h.start + offset, h.end + offset) for t, h in zip(words, heard_words)]
    elif words:
        spans = [(s.start, s.end) for s in heard.segments if s.end > s.start] or [(0.0, len(script) / 14)]
        total_speech = sum(e - s for s, e in spans)
        total_chars = sum(len(w) + 1 for w in words)
        si, (s0, e0) = 0, spans[0]
        cursor = s0
        for w in words:
            dur = total_speech * (len(w) + 1) / total_chars
            if cursor + dur > e0 + 0.05 and si + 1 < len(spans):
                si += 1
                s0, e0 = spans[si]
                cursor = s0
            out.append(Word(w, cursor + offset, cursor + dur + offset))
            cursor += dur
    seg = TranscriptionSegment(0, out[0].start if out else offset, out[-1].end if out else offset, script, out)
    return Transcription([seg], heard.language)


def shift(t: Transcription, offset: float) -> Transcription:
    """Copia da transcrição com todos os tempos somados a offset."""
    segs = [
        TranscriptionSegment(s.id, s.start + offset, s.end + offset, s.text,
                             [Word(w.text, w.start + offset, w.end + offset) for w in s.words])
        for s in t.segments
    ]
    return Transcription(segs, t.language)
