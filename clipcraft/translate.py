"""Legenda em outro idioma: traduz as falas de um trecho mantendo o tempo de cada frase.

O Whisper transcreve no idioma falado. Se a pessoa escolheu outro idioma para a legenda, cada
frase (segmento) do trecho é traduzida pela IA local, e as palavras traduzidas são espalhadas
pelo tempo que a frase original ocupava (proporcional ao tamanho de cada palavra).
"""

from __future__ import annotations

import logging

from clipcraft.transcriber import Transcription, TranscriptionSegment, Word

logger = logging.getLogger("clipcraft")

LANG_NAMES = {"pt": "português do Brasil", "en": "inglês", "es": "espanhol", "fr": "francês", "it": "italiano",
              "de": "alemão", "ja": "japonês", "ko": "coreano"}


def spoken_language(tr: Transcription | None) -> str:
    return ((tr.language if tr else "") or "").split("-")[0].lower()


def needs_translation(tr: Transcription | None, target: str) -> bool:
    return bool(tr) and target not in ("", "auto") and spoken_language(tr) != target


def _spread(text: str, start: float, end: float) -> list[Word]:
    words = text.split()
    if not words:
        return []
    total = sum(len(w) + 1 for w in words)
    out, t = [], start
    for w in words:
        d = (end - start) * (len(w) + 1) / total
        out.append(Word(w, t, t + d * 0.92))
        t += d
    return out


def translate_range(client, model: str, tr: Transcription, start: float, end: float, target: str) -> Transcription:
    """Cópia só com as frases que tocam [start, end], traduzidas para `target` (tempos absolutos)."""
    from clipcraft.finder import _chat_json

    segs = [s for s in tr.segments if s.end > start and s.start < end and s.text.strip()]
    if not segs:
        return Transcription([], target)
    lines = [s.text.strip() for s in segs]
    lang = LANG_NAMES.get(target, target)
    prompt = (
        f"Traduza cada frase abaixo para {lang}. São falas de um vídeo e vão virar legenda: use linguagem "
        "natural e falada, curta, sem explicar nada. Devolva a mesma quantidade de frases, na mesma ordem.\n\n"
        + "\n".join(f"{i + 1}. {t}" for i, t in enumerate(lines))
    )
    try:
        data = _chat_json(client, model, prompt, {
            "type": "object", "properties": {"lines": {"type": "array", "items": {"type": "string"}}},
            "required": ["lines"]}, max_tokens=60 * len(lines) + 80)
        out_lines = [str(x).strip() for x in data.get("lines", [])]
    except Exception as exc:
        logger.warning("Não consegui traduzir a legenda (%s); ela sai no idioma falado.", exc)
        return tr
    if len(out_lines) != len(lines):
        logger.warning("A tradução veio incompleta; a legenda sai no idioma falado.")
        return tr
    new_segs = []
    for i, (s, txt) in enumerate(zip(segs, out_lines)):
        txt = txt or s.text
        new_segs.append(TranscriptionSegment(i, s.start, s.end, txt, _spread(txt, s.start, s.end)))
    logger.info("Legenda traduzida para %s (%d frases)", lang, len(new_segs))
    return Transcription(new_segs, target)
