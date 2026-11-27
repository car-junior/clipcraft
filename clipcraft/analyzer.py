"""Analise de frames com modelo de visao para encontrar momentos relevantes."""

from __future__ import annotations

import json
import logging
import os

from openai import OpenAI

from clipcraft.frame_extractor import FrameWindow, frame_to_base64
from clipcraft.template import Template

logger = logging.getLogger("clipcraft")


class ClipSuggestion:
    def __init__(
        self,
        start: float,
        end: float,
        score: float,
        reason: str,
    ):
        self.start = start
        self.end = end
        self.score = score
        self.reason = reason


def get_client(api_key: str | None = None, base_url: str | None = None) -> OpenAI:
    return OpenAI(
        api_key=api_key or os.getenv("OPENAI_API_KEY") or "sem-chave",
        base_url=base_url or os.getenv("OPENAI_BASE_URL") or None,
    )


def analyze_window(
    client: OpenAI,
    model: str,
    window: FrameWindow,
    context: str,
    duration_hint: float,
    template: Template,
    window_text: str = "",
) -> ClipSuggestion | None:
    """Analisa uma janela de frames (e texto opcional) e retorna sugestao de clipe."""
    selected = window.frames[:: max(1, len(window.frames) // 3)][:3]
    images = [
        {
            "type": "image_url",
            "image_url": {
                "url": f"data:image/jpeg;base64,{frame_to_base64(f)}",
                "detail": "low",
            },
        }
        for f in selected
    ]

    text_block = ""
    if window_text:
        text_block = f"\nTranscricao do audio nesta janela: \"{window_text}\"\n"

    prompt = (
        f"Voce esta assistindo a um video. O usuario quer extrair clipes curtos sobre: '{context}'.\n"
        f"Analise os frames desta janela de tempo (aproximadamente {window.start:.1f}s a {window.end:.1f}s)."
        f"{text_block}"
        f"Responda APENAS com um JSON no formato:\n"
        f'{{"relevant": true/false, "score": 0-10, "reason": "breve descricao", '
        f'"suggested_start": float, "suggested_end": float}}\n'
        f"Use o contexto do usuario para decidir, combinando imagem e audio quando disponivel. "
        f"Se nao for relevante, retorne relevant=false."
    )

    try:
        response = client.chat.completions.create(
            model=model,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        *images,
                    ],
                }
            ],
            max_tokens=400,
        )
        text = response.choices[0].message.content or ""
        text = text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
        data = json.loads(text)

        if not data.get("relevant"):
            return None

        start = max(0.0, float(data.get("suggested_start", window.start)))
        end = min(duration_hint, float(data.get("suggested_end", window.end)))
        if end - start < template.min_clip_duration:
            end = min(duration_hint, start + template.min_clip_duration)
        if end - start > template.max_clip_duration:
            end = start + template.max_clip_duration

        return ClipSuggestion(
            start=start,
            end=end,
            score=float(data.get("score", 5)),
            reason=str(data.get("reason", "")),
        )
    except Exception as exc:
        logger.warning("Falha ao analisar janela %s-%s: %s", window.start, window.end, exc)
        return None


def merge_suggestions(
    suggestions: list[ClipSuggestion],
    gap_seconds: float = 2.0,
) -> list[ClipSuggestion]:
    """Une sugestoes sobrepostas ou proximas em um unico clipe."""
    if not suggestions:
        return []
    ordered = sorted(suggestions, key=lambda s: s.start)
    merged = [ordered[0]]
    for current in ordered[1:]:
        last = merged[-1]
        if current.start <= last.end + gap_seconds:
            last.end = max(last.end, current.end)
            last.score = max(last.score, current.score)
            last.reason = f"{last.reason}; {current.reason}"
        else:
            merged.append(current)
    return merged
