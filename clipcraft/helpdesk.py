"""Central de dúvidas: o guia de ajuda (help/ajuda.md) e respostas de um modelo local pequeno.

Para não pesar no computador:
- a busca no guia é por palavras (sem modelo nenhum);
- a resposta usa o menor modelo de texto bom que estiver instalado, com contexto curto, e ele sai
  da memória 2 minutos depois (keep_alive).
"""

from __future__ import annotations

import logging
import re
import unicodedata
from pathlib import Path

import requests

logger = logging.getLogger("clipcraft")

HELP_FILE = Path(__file__).parent / "help" / "ajuda.md"
# Só modelos "instruct" (respondem direto). O qwen3:4b comum escreve o raciocínio em inglês antes da resposta.
HELP_MODEL_PREFS = ("qwen3-vl:2b-instruct", "qwen3-vl:4b-instruct", "qwen3:4b-instruct-2507", "gemma3:4b", "qwen3-vl:8b-instruct")
STOP = set("a o e de da do das dos um uma para por com que como no na nos nas em é eu meu minha se ao à os as "
           "isso esse essa este esta qual quais quando onde porque pra pro não sim mais muito ter tem faz fazer "
           "ser está estou the".split())


def _norm_words(text: str) -> list[str]:
    t = unicodedata.normalize("NFKD", text.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    return [w for w in re.findall(r"[a-z0-9]+", t) if w not in STOP and len(w) > 1]


def sections() -> list[dict]:
    """[{title, body}] na ordem do guia."""
    text = HELP_FILE.read_text(encoding="utf-8")
    out = []
    for block in re.split(r"^## ", text, flags=re.M)[1:]:
        title, _, body = block.partition("\n")
        out.append({"title": title.strip(), "body": body.strip()})
    return out


def retrieve(question: str, k: int = 3) -> list[dict]:
    q = set(_norm_words(question))
    if not q:
        return []
    scored = []
    for s in sections():
        title_words = set(_norm_words(s["title"]))
        body_words = _norm_words(s["body"])
        # radical simples (primeiras 5 letras) para "baixar"/"baixo", "legenda"/"legendas"
        stems = {w[:5] for w in body_words} | {w[:5] for w in title_words}
        title_stems = {w[:5] for w in title_words}
        score = sum(3 for w in q if w[:5] in title_stems) + sum(1 for w in q if w in body_words) \
            + sum(0.5 for w in q if w[:5] in stems)
        if score:
            scored.append((score, s))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [s for _, s in scored[:k]]


def _pick_model(installed: list[str], vision_model: str) -> str | None:
    """O modelo de visão escolhido vem primeiro: ele já fica na memória durante os cortes, então
    responder dúvidas não carrega um segundo modelo (e ele acerta mais que os pequenos)."""
    names = {m.split(":latest")[0]: m for m in installed}
    if vision_model and vision_model.split(":latest")[0] in names and "instruct" in vision_model:
        return names[vision_model.split(":latest")[0]]
    for m in HELP_MODEL_PREFS:
        if m in names:
            return names[m]
    return vision_model or None


def ask(question: str, ollama_url: str, installed: list[str], vision_model: str) -> dict:
    """Responde com base no guia. Sem IA disponível, devolve só as seções encontradas."""
    found = retrieve(question)
    sources = [s["title"] for s in found]
    if not found:
        return {"answer": "Não achei isso no guia. Tente com outras palavras (ex.: “como baixar do YouTube”, "
                          "“qual modelo usar”, “legenda”).", "sources": [], "ai": False}
    model = _pick_model(installed, vision_model)
    context = "\n\n".join(f"## {s['title']}\n{s['body']}" for s in found)
    if not model:
        return {"answer": found[0]["body"], "sources": sources, "ai": False}
    prompt = (
        "Você é o assistente do app ClipCraft. Responda a dúvida do usuário em português do Brasil, de forma "
        "curta e prática (no máximo 5 frases ou uma lista de até 5 passos), usando SOMENTE as informações do guia "
        "abaixo. Cite os nomes de botões e telas como aparecem no guia, em **negrito**. Se o guia não tiver a "
        "resposta, diga que não sabe e sugira onde procurar no app. Não acrescente passos que não estão no guia "
        "e não escreva o seu raciocínio.\n\n"
        f"GUIA:\n{context}\n\nDÚVIDA: {question}"
    )
    if model.startswith("qwen3:"):  # modelos qwen3 "pensantes": desliga o raciocínio também pelo texto
        prompt += " /no_think"
    try:
        body = {"model": model, "stream": False, "think": False, "keep_alive": "2m",
                "messages": [{"role": "user", "content": prompt}],
                "options": {"temperature": 0.2, "num_ctx": 4096, "num_predict": 320}}
        r = requests.post(f"{ollama_url}/api/chat", json=body, timeout=180)
        if r.status_code == 400 and "think" in r.text:
            body.pop("think")
            r = requests.post(f"{ollama_url}/api/chat", json=body, timeout=180)
        r.raise_for_status()
        answer = re.sub(r"<think>.*?</think>", "", r.json().get("message", {}).get("content", ""), flags=re.S).strip()
        thinking = re.match(r"\s*(okay|ok,|alright|let me|let's|first,|the user)", answer, re.I)
        if answer and not thinking:
            return {"answer": answer, "sources": sources, "ai": True, "model": model}
    except Exception as exc:
        logger.warning("Assistente de dúvidas sem IA: %s", exc)
    return {"answer": found[0]["body"], "sources": sources, "ai": False}
