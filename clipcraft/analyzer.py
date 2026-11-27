"""Analise de frames com modelo de visao para encontrar momentos relevantes."""

from __future__ import annotations

import json
import re
import logging
import os

from openai import BadRequestError, OpenAI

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

    step = (window.end - window.start) / max(1, len(window.frames))
    times = [window.start + window.frames.index(f) * step for f in selected]
    frames_desc = ", ".join(f"imagem {i + 1} ≈ {t:.0f}s" for i, t in enumerate(times))

    text_block = ""
    if window_text:
        text_block = f'\nO que é falado neste trecho: "{window_text[:600]}"\n'

    prompt = (
        f'O usuário quer cortar do vídeo: "{context}".\n'
        f"Estas {len(selected)} imagens são do trecho entre {window.start:.0f}s e {window.end:.0f}s "
        f"({frames_desc}).{text_block}\n"
        "Primeiro descreva em poucas palavras o que as imagens mostram (seen). Depois decida: as imagens mostram "
        "CLARAMENTE o que o usuário pediu? Seja rigoroso: na dúvida, relevant=false. Uma conversa comum, "
        "uma tela parada ou algo só parecido NÃO conta.\n"
        "score de 0 a 10 (10 = exatamente o pedido). reason com no máximo 15 palavras, em português."
    )
    schema = {
        "type": "object",
        "properties": {
            "seen": {"type": "string", "maxLength": 160},
            "relevant": {"type": "boolean"},
            "score": {"type": "number"},
            "reason": {"type": "string", "maxLength": 140},
            "suggested_start": {"type": "number"},
            "suggested_end": {"type": "number"},
        },
        "required": ["seen", "relevant", "score", "reason", "suggested_start", "suggested_end"],
    }
    messages = [{"role": "user", "content": [{"type": "text", "text": prompt}, *images]}]

    try:
        try:
            response = client.chat.completions.create(
                model=model, messages=messages, max_tokens=700, temperature=0,
                response_format={"type": "json_schema", "json_schema": {"name": "analise", "schema": schema}},
            )
        except BadRequestError:
            response = client.chat.completions.create(
                model=model, messages=messages, max_tokens=700, temperature=0,
                response_format={"type": "json_object"},
            )
        text = response.choices[0].message.content or ""
        data = _parse_json(text)

        if not data.get("relevant"):
            return None

        start = _num(data.get("suggested_start"), window.start)
        end = _num(data.get("suggested_end"), window.end)
        # Modelos pequenos às vezes inventam tempos fora do trecho: corrige.
        if not (window.start - 3 <= start < end <= window.end + 3):
            start, end = window.start, window.end
        start, end = max(0.0, start), min(duration_hint, end)
        if end - start < template.min_clip_duration:
            end = min(duration_hint, start + template.min_clip_duration)
        if end - start > template.max_clip_duration:
            end = start + template.max_clip_duration

        return ClipSuggestion(
            start=start,
            end=end,
            score=max(0.0, min(10.0, _num(data.get("score"), 5))),
            reason=str(data.get("reason", "")),
        )
    except (ValueError, json.JSONDecodeError) as exc:
        # Resposta fora do formato: ignora só esta janela.
        logger.warning("Resposta inválida da IA em %.0fs–%.0fs: %s", window.start, window.end, exc)
        return None


def _parse_json(text: str) -> dict:
    """Aceita JSON puro, dentro de ``` ou com texto em volta."""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", text, flags=re.S)
        if m:
            try:
                return json.loads(m.group(0))
            except json.JSONDecodeError:
                pass
        # Resposta cortada no meio: aproveita os campos simples que chegaram completos
        salvaged: dict = {}
        for key, val in re.findall(r'"(\w+)"\s*:\s*(true|false|-?\d+(?:\.\d+)?)\s*[,}\n]', text):
            salvaged[key] = {"true": True, "false": False}.get(val, None) if val in ("true", "false") else float(val)
        for key, val in re.findall(r'"(\w+)"\s*:\s*"([^"]*)"', text):
            salvaged.setdefault(key, val)
        if "relevant" in salvaged or "matches" in text:
            return salvaged
        raise ValueError(f"resposta sem JSON: {text[:120]!r}")


def _num(v, default: float) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return float(default)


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


TONES = {
    "empolgado": "empolgado, com energia, como quem mostra algo incrível para um amigo",
    "informativo": "claro e informativo, explicando o que está acontecendo",
    "engraçado": "bem-humorado, com uma piada leve",
    "dramático": "dramático, criando suspense",
}


def write_narration(
    client: OpenAI,
    model: str,
    frames: list,
    context: str,
    seconds: float,
    tone: str = "empolgado",
    language: str = "pt",
    extra: str = "",
) -> str:
    """Pede para o modelo de visão escrever o texto curto da narração do clipe."""
    max_words = max(6, int(seconds * 2.4))
    lang = "português do Brasil" if language == "pt" else "English"
    images = [
        {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{frame_to_base64(f)}"}}
        for f in frames[:4]
    ]
    prompt = (
        f"Estas imagens são de um clipe curto (Short) de {seconds:.0f} segundos sobre: \"{context}\". {extra}\n"
        f"Escreva o texto que um narrador vai FALAR por cima do clipe, em {lang}, tom "
        f"{TONES.get(tone, tone)}. No máximo {max_words} palavras. Comente o que aparece nas imagens. "
        f"Sem emojis, sem hashtags, sem aspas, sem título. Responda só com o texto da fala."
    )
    r = client.chat.completions.create(
        model=model,
        messages=[{"role": "user", "content": [{"type": "text", "text": prompt}, *images]}],
        max_tokens=200,
        temperature=0.7,
    )
    text = re.sub(r"<think>.*?</think>", "", r.choices[0].message.content or "", flags=re.S)
    text = text.strip().strip('"“”').replace("\n", " ")
    words = text.split()
    if len(words) > max_words:  # corta na última frase completa que couber
        cut = " ".join(words[:max_words])
        end = max(cut.rfind("."), cut.rfind("!"), cut.rfind("?"))
        text = cut[: end + 1] if end > len(cut) * 0.5 else cut
    return text
