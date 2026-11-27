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


GRID_FRAMES = 4  # frames por pergunta (grade 2x2)


def _ollama_root(client: OpenAI) -> str | None:
    base = str(client.base_url).rstrip("/")
    return base[: -len("/v1")] if base.endswith("/v1") and ":11434" in base else None


def make_grid(frames: list, cell: tuple[int, int] = (640, 360)) -> str:
    """Junta até 4 frames numa imagem 2x2 numerada (1 a 4). Retorna JPEG em base64.

    Cada imagem custa ~1000 tokens de leitura no Ollama, qualquer que seja o tamanho;
    uma grade com 4 frames custa o mesmo que 1 frame — por isso é ~4x mais rápido.
    """
    import base64
    import io

    from PIL import Image, ImageDraw

    g = Image.new("RGB", (cell[0] * 2, cell[1] * 2))
    d = ImageDraw.Draw(g)
    for i, f in enumerate(frames[:GRID_FRAMES]):
        im = Image.open(f).convert("RGB").resize(cell)
        x, y = (i % 2) * cell[0], (i // 2) * cell[1]
        g.paste(im, (x, y))
        d.rectangle([x, y, x + 46, y + 30], fill=(0, 0, 0))
        d.text((x + 8, y + 6), str(i + 1), fill=(255, 255, 0))
    buf = io.BytesIO()
    g.save(buf, format="JPEG", quality=85)
    return base64.b64encode(buf.getvalue()).decode()


def _vision_json(client: OpenAI, model: str, prompt: str, images_b64: list[str], schema: dict, max_tokens: int) -> dict:
    """Igual a _vision_json_once, com uma nova tentativa se o servidor falhar ou vier vazio."""
    try:
        return _vision_json_once(client, model, prompt, images_b64, schema, max_tokens)
    except (RuntimeError, ValueError) as exc:
        logger.info("Repetindo pergunta à IA (%s)", str(exc)[:80])
        import time

        time.sleep(1.5)
        return _vision_json_once(client, model, prompt, images_b64, schema, max_tokens)


def _vision_json_once(client: OpenAI, model: str, prompt: str, images_b64: list[str], schema: dict, max_tokens: int) -> dict:
    """Pergunta com imagens e resposta em JSON. No Ollama usa a API nativa (contexto menor =
    cabe mais na placa de vídeo, sem "raciocínio"); fora dele, a API compatível com OpenAI."""
    root = _ollama_root(client)
    if root:
        import requests

        body = {"model": model, "stream": False, "format": schema, "think": False, "keep_alive": "15m",
                "messages": [{"role": "user", "content": prompt, "images": images_b64}],
                "options": {"temperature": 0, "num_predict": max_tokens, "num_ctx": 4096}}
        r = requests.post(f"{root}/api/chat", json=body, timeout=300)
        if r.status_code == 400 and "think" in r.text:
            body.pop("think")
            r = requests.post(f"{root}/api/chat", json=body, timeout=300)
        if not r.ok:
            raise RuntimeError(f"Ollama {r.status_code}: {r.text[:200]}")
        d = r.json()
        content = d.get("message", {}).get("content", "")
        if not content.strip():
            raise ValueError(f"resposta vazia (done_reason={d.get('done_reason')}, tokens={d.get('eval_count')})")
        return _parse_json(content)
    content = [{"type": "text", "text": prompt}] + [
        {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b}"}} for b in images_b64
    ]
    try:
        resp = client.chat.completions.create(
            model=model, messages=[{"role": "user", "content": content}], max_tokens=max_tokens, temperature=0,
            response_format={"type": "json_schema", "json_schema": {"name": "r", "schema": schema}},
        )
    except BadRequestError:
        resp = client.chat.completions.create(
            model=model, messages=[{"role": "user", "content": content}], max_tokens=max_tokens, temperature=0,
            response_format={"type": "json_object"},
        )
    return _parse_json(resp.choices[0].message.content or "")


GRID_SCHEMA = {
    "type": "object",
    "properties": {
        "relevant": {"type": "boolean"},
        "score": {"type": "number"},
        "tiles": {"type": "array", "items": {"type": "integer"}, "maxItems": 4},
    },
    "required": ["relevant", "score", "tiles"],
}


def analyze_window(
    client: OpenAI,
    model: str,
    window: FrameWindow,
    context: str,
    duration_hint: float,
    template: Template,
    window_text: str = "",
) -> ClipSuggestion | None:
    """Analisa um trecho: os frames vão numa grade 2x2 e a IA diz se (e em quais quadros)
    aparece o que o usuário pediu. Resposta curta = rápido; o motivo é escrito depois,
    só para os clipes escolhidos (describe_moment)."""
    frames = window.frames[:GRID_FRAMES]
    n = len(frames)
    step = (window.end - window.start) / max(1, n - 1) if n > 1 else 0.0
    times = [window.start + i * step for i in range(n)]
    text_block = f'\nO que é falado neste trecho: "{window_text[:500]}"' if window_text else ""
    prompt = (
        f"Esta imagem é uma grade com {n} momentos seguidos de um vídeo, numerados de 1 a {n} "
        f"({', '.join(f'{i + 1} ≈ {t:.0f}s' for i, t in enumerate(times))}).{text_block}\n"
        f'O usuário quer cortar: "{context}".\n'
        "Algum desses momentos mostra isso CLARAMENTE? Seja rigoroso: na dúvida, relevant=false. Uma conversa "
        "comum, uma tela parada ou algo só parecido NÃO conta. tiles = números dos quadros onde aparece. "
        "score de 0 a 10 (10 = exatamente o pedido)."
    )
    try:
        data = _vision_json(client, model, prompt, [make_grid(frames)], GRID_SCHEMA, max_tokens=60)
    except (ValueError, json.JSONDecodeError) as exc:
        logger.warning("Resposta inválida da IA em %.0fs–%.0fs: %s", window.start, window.end, exc)
        return None
    if not data.get("relevant"):
        return None
    tiles = sorted({int(x) for x in data.get("tiles", []) if isinstance(x, (int, float)) and 1 <= int(x) <= n})
    interval = step or 2.0
    if tiles:
        start = times[tiles[0] - 1] - interval * 0.5
        end = times[tiles[-1] - 1] + interval * 1.5
    else:
        start, end = window.start, window.end + interval
    start, end = max(0.0, start), min(duration_hint, end)
    if end - start < template.min_clip_duration:  # dá contexto: um pouco antes e depois
        pad = (template.min_clip_duration - (end - start)) / 2
        start, end = max(0.0, start - pad), min(duration_hint, end + pad)
        if end - start < template.min_clip_duration:
            end = min(duration_hint, start + template.min_clip_duration)
    if end - start > template.max_clip_duration:
        end = start + template.max_clip_duration
    return ClipSuggestion(start=start, end=end, score=max(0.0, min(10.0, _num(data.get("score"), 5))), reason="")


def describe_moment(client: OpenAI, model: str, frames: list, context: str) -> str:
    """Motivo curto (para a galeria) de por que o trecho combina com o pedido."""
    if not frames:
        return ""
    try:
        data = _vision_json(
            client, model,
            f'Esta grade mostra momentos seguidos de um vídeo, relacionados a: "{context}". Em no máximo 15 '
            "palavras, em português, descreva de forma ESPECÍFICA o que acontece (ex.: o tipo exato da jogada, "
            "do movimento ou da ação), sem repetir o pedido.",
            [make_grid(frames)],
            {"type": "object", "properties": {"reason": {"type": "string", "maxLength": 140}}, "required": ["reason"]},
            max_tokens=80,
        )
        return str(data.get("reason", "")).strip()
    except Exception as exc:
        logger.warning("Não consegui descrever o trecho: %s", exc)
        return ""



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
            last.reason = "; ".join(r for r in (last.reason, current.reason) if r)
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
