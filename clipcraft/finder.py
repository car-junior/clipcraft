"""Busca de momentos pelo que é FALADO (transcrição), com verificação.

Por que existe: perguntar "este trecho de 8s é relevante?" janela por janela
faz modelos pequenos dizerem "sim" para quase tudo e cortar histórias no meio.
Aqui o modelo lê blocos grandes da transcrição numerada e aponta:
  - a linha onde o assunto começa e a linha onde termina (história completa);
  - uma citação exata que prova o assunto — conferida no texto real, então
    respostas inventadas são descartadas.
No fim, os melhores candidatos são comparados entre si (o modelo compara
melhor do que julga um trecho isolado).
"""

from __future__ import annotations

import json
import logging
import re
import unicodedata
from difflib import SequenceMatcher

from openai import BadRequestError, OpenAI

from clipcraft.analyzer import ClipSuggestion, _parse_json
from clipcraft.transcriber import Transcription

logger = logging.getLogger("clipcraft")

CHUNK_CHARS = 6000  # ~2 mil tokens; usamos contexto de 8 mil no Ollama
OVERLAP_LINES = 8


# ------------------------------------------------------------------ utilidades
def _ollama_root(client: OpenAI) -> str | None:
    base = str(client.base_url).rstrip("/")
    return base[: -len("/v1")] if base.endswith("/v1") and ":11434" in base else None


def _chat_json(client: OpenAI, model: str, prompt: str, schema: dict, max_tokens: int = 700) -> dict:
    """Pede JSON no formato `schema`.

    No Ollama usa a API nativa: desliga o "raciocínio" (modelos como o qwen3 gastariam a
    resposta inteira pensando), aumenta o contexto e garante o formato. Em outros servidores
    usa a API compatível com OpenAI.
    """
    messages = [
        {"role": "system", "content": "Você analisa transcrições de vídeos. Responda somente com JSON válido."},
        {"role": "user", "content": prompt},
    ]
    root = _ollama_root(client)
    if root:
        import requests

        r = requests.post(f"{root}/api/chat", timeout=600, json={
            "model": model, "messages": messages, "stream": False, "think": False, "format": schema,
            "options": {"temperature": 0, "num_ctx": 8192, "num_predict": max_tokens},
        })
        if r.status_code == 400 and "think" in r.text:  # modelo sem suporte a "think"
            r = requests.post(f"{root}/api/chat", timeout=600, json={
                "model": model, "messages": messages, "stream": False, "format": schema,
                "options": {"temperature": 0, "num_ctx": 8192, "num_predict": max_tokens},
            })
        r.raise_for_status()
        return _parse_json(r.json().get("message", {}).get("content", ""))
    try:
        r = client.chat.completions.create(
            model=model, messages=messages, max_tokens=max_tokens, temperature=0,
            response_format={"type": "json_schema", "json_schema": {"name": "resposta", "schema": schema}},
        )
    except BadRequestError:
        r = client.chat.completions.create(
            model=model, messages=messages, max_tokens=max_tokens, temperature=0,
            response_format={"type": "json_object"},
        )
    return _parse_json(r.choices[0].message.content or "")


def _norm(text: str) -> list[str]:
    t = unicodedata.normalize("NFKD", text.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    return re.findall(r"[a-z0-9]+", t)


def _quote_score(quote: str, text: str) -> float:
    """0..1: quanto a citação aparece no texto (tolerante a pequenas diferenças)."""
    q, words = _norm(quote), _norm(text)
    if len(q) < 3 or not words:
        return 0.0
    n = len(q)
    best = 0.0
    for i in range(0, max(1, len(words) - n + 1)):
        r = SequenceMatcher(None, q, words[i:i + n]).ratio()
        if r > best:
            best = r
            if best > 0.95:
                break
    return best


def _fmt(t: float) -> str:
    return f"{int(t // 60)}:{int(t % 60):02d}"


# ------------------------------------------------------------------ modo de busca
SPEECH_HINTS = ("fala", "falando", "diz", "dizendo", "conta", "contando", "explica", "comenta", "relata", "história",
                "historia", "pergunta", "responde", "entrevista", "podcast", "opinião", "opiniao", "assunto", "papo",
                "menciona", "cita", "discute", "debate", "revela", "says", "talks", "explains")
VISUAL_HINTS = ("aparece", "mostra", "batida", "batendo", "bate", "explode", "explosão", "gol", "cai", "caindo",
                "pulo", "pula", "jogada", "drift", "voando", "andando", "correndo", "luta", "kill", "crash",
                "dança", "dancando", "dançando", "acidente de carro", "capota", "drible", "dribla", "finta",
                "chapéu", "caneta", "lance", "golaço", "defesa", "manobra", "combo", "clutch")


def classify_mode(client: OpenAI | None, model: str, context: str) -> str:
    """'speech' (o que é dito), 'visual' (o que aparece) ou 'both'."""
    low = context.lower()
    s = any(h in low for h in SPEECH_HINTS)
    v = any(h in low for h in VISUAL_HINTS)
    if s and not v:
        return "speech"
    if v and not s:
        return "visual"
    if client is None:
        return "both"
    try:
        data = _chat_json(
            client, model,
            f'Pedido de corte de vídeo: "{context}".\n'
            "Para achar esse momento, o que importa mais: o que é FALADO (speech), o que APARECE na imagem (visual) "
            'ou os dois (both)? Responda {"mode": "speech" | "visual" | "both"}.',
            {"type": "object", "properties": {"mode": {"type": "string", "enum": ["speech", "visual", "both"]}},
             "required": ["mode"]},
            max_tokens=40,
        )
        mode = str(data.get("mode", "both"))
        return mode if mode in ("speech", "visual", "both") else "both"
    except Exception as exc:
        logger.warning("Não consegui classificar o pedido (%s); usando fala + imagem.", exc)
        return "both"


class Request:
    """O pedido do usuário traduzido para o que procurar em CADA vídeo."""

    def __init__(self, mode: str, visual: str, speech: str):
        self.mode, self.visual, self.speech = mode, visual, speech


def understand_request(client: OpenAI | None, model: str, context: str, comparison: bool = False) -> Request:
    """Transforma instruções ("pegue os 2 melhores dribles de cada e compare") em alvos concretos:
    o que deve APARECER nas imagens e o que deve ser FALADO, e qual dos dois importa."""
    fallback = Request(classify_mode(None, model, context), context, context)
    if client is None:
        return fallback
    extra = (" São DOIS vídeos diferentes (um em cima, outro embaixo); a busca é feita em cada vídeo "
             "separadamente e depois os momentos são colocados lado a lado.") if comparison else ""
    try:
        data = _chat_json(
            client, model,
            f'Um app procura momentos em vídeos para cortar Shorts.{extra}\nPedido do usuário: "{context}"\n\n'
            "Traduza o pedido para a busca:\n"
            "- visual: o que deve APARECER nas imagens de UM vídeo, em poucas palavras concretas, sem instruções "
            "(ex.: 'jogador driblando um adversário com a bola', 'carro batendo em outro carro'). SEM nomes de "
            "pessoas, times ou canais: quem olha as imagens não reconhece rostos, então descreva a AÇÃO "
            "('Ronaldinho driblando' vira 'jogador driblando um adversário'). Vazio se não depender da imagem.\n"
            "- speech: o que deve ser FALADO nesse momento, em poucas palavras (ex.: 'ele conta como perdeu o "
            "dedo'). Vazio se não depender da fala.\n"
            "- mode: 'visual' se o momento se reconhece pela imagem (lances, jogadas, batidas, gameplay); "
            "'speech' se pelo que é dito (histórias, falas, podcast); 'both' é raro: só se o pedido citar "
            "explicitamente algo dito E algo que aparece.",
            {"type": "object", "properties": {
                "mode": {"type": "string", "enum": ["speech", "visual", "both"]},
                "visual": {"type": "string", "maxLength": 160},
                "speech": {"type": "string", "maxLength": 160}},
             "required": ["mode", "visual", "speech"]},
            max_tokens=200,
        )
    except Exception as exc:
        logger.warning("Não consegui interpretar o pedido (%s); usando o texto original.", exc)
        return fallback
    mode = str(data.get("mode", "")).strip()
    if mode not in ("speech", "visual", "both"):
        mode = fallback.mode
    visual = str(data.get("visual", "")).strip() or context
    speech = str(data.get("speech", "")).strip() or context
    if mode == "both" and not str(data.get("speech", "")).strip():
        mode = "visual"
    # "Fala + imagem" é caro (transcreve tudo). Se o alvo é claramente de ação e nada no pedido
    # fala de conversa, fica só a imagem.
    if mode == "both" and classify_mode(None, model, f"{context} {visual}") == "visual":
        mode = "visual"
    if mode == "both" and not str(data.get("visual", "")).strip():
        mode = "speech"
    logger.info("Pedido interpretado: busca %s · imagem: “%s” · fala: “%s”",
                {"speech": "pela fala", "visual": "pela imagem", "both": "fala + imagem"}[mode], visual, speech)
    return Request(mode, visual, speech)


# ------------------------------------------------------------------ busca na fala
MATCH_SCHEMA = {
    "type": "object",
    "properties": {
        "matches": {
            "type": "array",
            "maxItems": 3,
            "items": {
                "type": "object",
                "properties": {
                    "start": {"type": "integer"},
                    "end": {"type": "integer"},
                    "quote": {"type": "string", "maxLength": 160},
                    "score": {"type": "number"},
                    "reason": {"type": "string", "maxLength": 140},
                },
                "required": ["start", "end", "quote", "score", "reason"],
            },
        }
    },
    "required": ["matches"],
}


def _chunks(n_lines: int, lines: list[str]) -> list[tuple[int, int]]:
    out, i = [], 0
    while i < n_lines:
        size, j = 0, i
        while j < n_lines and (size + len(lines[j]) < CHUNK_CHARS or j == i):
            size += len(lines[j]) + 1
            j += 1
        out.append((i, j))
        if j >= n_lines:
            break
        i = max(i + 1, j - OVERLAP_LINES)
    return out


EMBED_MODEL = "qwen3-embedding:0.6b"  # ~640 MB, multilíngue
EMBED_INSTRUCT = ("Instruct: Dado um pedido de corte de vídeo, encontre o trecho da transcrição em que isso "
                  "acontece ou é contado\nQuery: ")


def ensure_embed_model(root: str, progress=None) -> bool:
    """Baixa o modelo de busca na primeira vez. Retorna False se não der."""
    import requests

    try:
        tags = requests.get(f"{root}/api/tags", timeout=10).json().get("models", [])
        if any(m["name"] == EMBED_MODEL for m in tags):
            return True
        if progress:
            progress(0.02, "Baixando o modelo de busca (640 MB, só na primeira vez)…")
        with requests.post(f"{root}/api/pull", json={"model": EMBED_MODEL, "stream": True}, stream=True,
                           timeout=(10, None)) as r:
            r.raise_for_status()
            for line in r.iter_lines():
                if line and json.loads(line).get("error"):
                    return False
        return True
    except Exception as exc:
        logger.warning("Modelo de busca indisponível (%s); lendo a conversa inteira.", exc)
        return False


def _imagine_speech(client: OpenAI, model: str, context: str) -> str:
    """Reescreve o pedido como a fala que provavelmente aparece nesse momento do vídeo.
    Buscar por essa "fala imaginada" acha a história, e não só quem cita o assunto."""
    try:
        data = _chat_json(
            client, model,
            f'Pedido de corte de vídeo: "{context}"\n\n'
            "Escreva, em 1 ou 2 frases em português, o que a pessoa provavelmente FALA nesse momento do vídeo, "
            "como se fosse a transcrição (primeira pessoa quando for alguém contando algo que viveu). "
            "Não explique, só a fala.",
            {"type": "object", "properties": {"fala": {"type": "string", "maxLength": 300}}, "required": ["fala"]},
            max_tokens=150,
        )
        fala = str(data.get("fala", "")).strip()
        if fala:
            logger.info("Fala imaginada para a busca: %s", fala[:160])
        return fala
    except Exception as exc:
        logger.warning("Não consegui reescrever o pedido (%s)", exc)
        return ""


def _retrieve_regions(client: OpenAI, model: str, segs, context: str, progress=None, top: int = 6,
                      win: float = 30.0, step: float = 10.0, pad: float = 15.0) -> list[tuple[int, int, float]]:
    """Janelas de ~30s da conversa comparadas ao pedido por significado (embeddings).
    Retorna até 5 regiões (início, fim exclusivo, similaridade), da mais parecida para a menos."""
    import math

    import requests

    root = _ollama_root(client)
    if not root or not ensure_embed_model(root, progress):
        return []
    if progress:
        progress(0.05, "Procurando os trechos mais parecidos com o pedido…")
    queries = [EMBED_INSTRUCT + context]
    fala = _imagine_speech(client, model, context)
    if fala:
        queries.append(EMBED_INSTRUCT + fala)

    windows: list[tuple[int, int, str]] = []
    t0, last = 0.0, segs[-1].end
    while t0 < last:
        idx = [i for i, s in enumerate(segs) if s.end > t0 and s.start < t0 + win]
        if idx:
            windows.append((idx[0], idx[-1], " ".join(segs[i].text.strip() for i in idx)))
        t0 += step
    try:
        vecs: list[list[float]] = []
        inputs = queries + [w[2] for w in windows]
        for i in range(0, len(inputs), 64):
            r = requests.post(f"{root}/api/embed", json={"model": EMBED_MODEL, "input": inputs[i:i + 64]}, timeout=300)
            r.raise_for_status()
            vecs += r.json()["embeddings"]
    except Exception as exc:
        logger.warning("Busca por significado falhou (%s); lendo a conversa inteira.", exc)
        return []

    def norm(v):
        n = math.sqrt(sum(x * x for x in v)) or 1.0
        return [x / n for x in v]

    qs = [norm(v) for v in vecs[: len(queries)]]
    scored = []
    for v, w in zip(vecs[len(queries):], windows):
        nv = norm(v)
        scored.append((max(sum(a * b for a, b in zip(q, nv)) for q in qs), w))
    scored.sort(key=lambda x: x[0], reverse=True)

    regions: list[list] = []
    for sim, (a, b, _) in scored[:top]:
        lo = next((i for i in range(a, -1, -1) if segs[i].start <= segs[a].start - pad), 0)
        hi = next((i for i in range(b, len(segs)) if segs[i].end >= segs[b].end + pad), len(segs) - 1)
        for r_ in regions:  # junta com uma região que se sobrepõe
            if lo <= r_[1] and hi >= r_[0]:
                r_[0], r_[1] = min(r_[0], lo), max(r_[1], hi)
                break
        else:
            regions.append([lo, hi, sim])
    regions = regions[:5]
    logger.info("Trechos mais parecidos: %s", ", ".join(f"{_fmt(segs[a].start)} ({s:.2f})" for a, _, s in regions))
    return [(a, b + 1, s) for a, b, s in regions]


def find_in_transcript(
    client: OpenAI,
    model: str,
    tr: Transcription,
    context: str,
    min_dur: float,
    max_dur: float,
    progress=None,
) -> list[ClipSuggestion]:
    segs = [s for s in tr.segments if s.text.strip()]
    if not segs:
        return []
    lines = [f"[{i}] {_fmt(s.start)} {s.text.strip()}" for i, s in enumerate(segs)]
    # 1) Busca por significado: poucos trechos curtos e promissores (se o modelo de busca existir).
    #    Sem ele, a IA lê a conversa inteira em blocos grandes (mais lento e menos preciso).
    regions = _retrieve_regions(client, model, segs, context, progress)
    chunks = [(a, b, s) for a, b, s in regions] or [(a, b, 0.0) for a, b in _chunks(len(lines), lines)]
    found: list[tuple[int, int, float, str, float]] = []  # início, fim, nota, motivo, similaridade

    # 2) A IA lê cada trecho, marca começo/fim e prova com uma citação real
    for k, (a, b, sim) in enumerate(chunks, 1):
        if progress:
            what = "trecho candidato" if regions else "parte"
            progress(0.1 + 0.75 * (k - 1) / len(chunks),
                     f"IA lendo {what} {k}/{len(chunks)} ({_fmt(segs[a].start)}–{_fmt(segs[b - 1].end)})")
        prompt = (
            f'Pedido do usuário: "{context}"\n\n'
            f"Transcrição de um trecho do vídeo (cada linha: [número] minuto:segundo fala):\n"
            + "\n".join(lines[a:b])
            + "\n\nEncontre onde o pedido do usuário realmente acontece NESTA transcrição.\n"
            "Regras:\n"
            "- Só marque se o assunto for de fato falado aqui (se nada corresponder, deixe a lista vazia).\n"
            "- start = número da linha onde esse assunto COMEÇA (volte até o começo da história ou da explicação).\n"
            "- end = número da linha onde esse assunto TERMINA (história completa, sem cortar no meio).\n"
            "- quote = copie EXATAMENTE de 4 a 12 palavras da transcrição que provam que é esse assunto.\n"
            "- score de 0 a 10: 10 = exatamente o pedido (o assunto acontecendo ou contado por quem viveu); "
            "6 = outras pessoas só comentando o assunto; 3 = apenas relacionado; 0 = nada a ver.\n"
            "- reason = no máximo 15 palavras, em português."
        )
        chunk_text = " ".join(s.text for s in segs[a:b])
        try:
            data = _chat_json(client, model, prompt, MATCH_SCHEMA, max_tokens=1000)
            ms = data.get("matches", [])[:3]
            # Modelos pequenos às vezes "citam" o próprio pedido. Pede de novo uma vez, avisando.
            if ms and all(_quote_score(str(m.get("quote", "")), chunk_text) < 0.75 for m in ms):
                logger.info("Citação inválida no trecho %s; pedindo de novo.", _fmt(segs[a].start))
                data = _chat_json(
                    client, model,
                    prompt + "\n\nATENÇÃO: quote precisa ser copiada da TRANSCRIÇÃO acima (das falas), "
                    "nunca do pedido do usuário.",
                    MATCH_SCHEMA, max_tokens=1000,
                )
        except Exception as exc:
            logger.warning("Falha ao ler a parte %d: %s", k, exc)
            continue
        for m in data.get("matches", [])[:3]:
            try:
                s_i, e_i = int(m["start"]), int(m["end"])
                score = max(0.0, min(10.0, float(m.get("score", 0))))
            except (TypeError, ValueError, KeyError):
                continue
            s_i, e_i = max(a, min(s_i, b - 1)), max(a, min(e_i, b - 1))
            if e_i < s_i:
                s_i, e_i = e_i, s_i
            quote = str(m.get("quote", ""))
            # A citação tem que existir de verdade; se estiver fora do intervalo, amplia até ela.
            if _quote_score(quote, chunk_text) < 0.75:
                logger.info("Descartado (citação não existe na fala): %r", quote[:80])
                continue
            for j in range(a, b):
                if _quote_score(quote, " ".join(s.text for s in segs[j:j + 3])) >= 0.75:
                    s_i, e_i = min(s_i, j), max(e_i, min(b - 1, j + 2))
                    break
            found.append((s_i, e_i, score, str(m.get("reason", ""))[:200], sim))
            logger.info("Candidato %s–%s nota %.0f: %s", _fmt(segs[s_i].start), _fmt(segs[e_i].end), score, quote[:80])

    if not found and regions:
        # A IA não confirmou nada: fica com o trecho mais parecido pela busca, com nota moderada.
        a, b, sim = regions[0]
        logger.info("A IA não confirmou nenhum trecho; usando o mais parecido pela busca (%s).", _fmt(segs[a].start))
        found.append((a, b - 1, 6.0, "Trecho mais parecido com o pedido (busca por significado)", sim))
    if not found:
        return []

    # Junta candidatos que se sobrepõem (vieram de regiões vizinhas)
    found.sort()
    merged: list[list] = []
    for s_i, e_i, sc, rs, sim in found:
        if merged and s_i <= merged[-1][1] + 1:
            m_ = merged[-1]
            m_[1] = max(m_[1], e_i)
            m_[4] = max(m_[4], sim)
            if sc > m_[2]:
                m_[2], m_[3] = sc, rs
        else:
            merged.append([s_i, e_i, sc, rs, sim])

    # 3) Decisão final: os de nota alta disputam. A ordem da IA ("qual é o melhor?") soma pontos
    #    com a ordem da busca por significado, para um modelo pequeno não errar sozinho.
    best = max(c[2] for c in merged)
    short = [c for c in merged if c[2] >= best - 1]
    rest = sorted((c for c in merged if c[2] < best - 1), key=lambda c: c[2], reverse=True)
    if len(short) > 1:
        if progress:
            progress(0.9, f"Comparando {len(short)} trechos para escolher o melhor…")
        picked = _pick_order(client, model, context, segs, [c[:4] for c in short])
        n = len(short)
        by_pick = {(c[0], c[1]): n - i for i, c in enumerate(picked)}
        by_sim = {(c[0], c[1]): n - i for i, c in enumerate(sorted(short, key=lambda c: c[4], reverse=True))}
        short.sort(key=lambda c: (by_pick.get((c[0], c[1]), 0) + by_sim[(c[0], c[1])], c[4]), reverse=True)
        for i, c in enumerate(short):
            c[2] = round(max(0.0, best - 0.5 * i), 1)
        logger.info("Ordem final: %s", ", ".join(_fmt(segs[c[0]].start) for c in short))
    ranked = short + rest

    # 4) Ajuste fino do começo e do fim dos melhores (história completa)
    for c in ranked[:5]:
        if progress:
            progress(0.97, "Ajustando o começo e o fim do corte…")
        c[0], c[1] = _refine(client, model, context, segs, c[0], c[1])

    # Cortes de fala precisam de contexto: pelo menos ~25s, crescendo mais para trás (o começo
    # da história) do que para frente
    speech_min = min(max(min_dur, 25.0), max_dur)
    out: list[ClipSuggestion] = []
    for s_i, e_i, sc, rs, _ in ranked:
        while segs[e_i].end - segs[s_i].start > max_dur and e_i > s_i:
            e_i -= 1
        step = 0
        while segs[e_i].end - segs[s_i].start < speech_min and (s_i > 0 or e_i + 1 < len(segs)):
            # 2 passos para trás para cada 1 para frente
            if (step % 3 != 2 and s_i > 0) or e_i + 1 >= len(segs):
                s_i -= 1
            else:
                e_i += 1
            step += 1
        start = max(0.0, segs[s_i].start - 0.25)
        end = segs[e_i].end + 0.4
        out.append(ClipSuggestion(start=start, end=end, score=sc, reason=rs))
    return out



def _pick_order(client: OpenAI, model: str, context: str, segs, cands: list[list], rounds: int = 4) -> list[list]:
    """Ordena os candidatos perguntando repetidamente qual é o melhor entre os que sobraram."""
    remaining = list(cands)
    ordered: list[list] = []
    while len(remaining) > 1 and len(ordered) < rounds:
        blocks = []
        for i, (s_i, e_i, _, _) in enumerate(remaining):
            text = " ".join(x.text.strip() for x in segs[s_i:e_i + 1])
            blocks.append(f"Trecho {i} ({_fmt(segs[s_i].start)}–{_fmt(segs[e_i].end)}): {text[:600]}")
        prompt = "\n\n".join([
            f'Pedido do usuário: "{context}"',
            *blocks,
            "Qual destes trechos é o que MELHOR atende o pedido? Prefira o trecho em que o assunto ACONTECE ou é "
            "CONTADO por quem viveu (ex.: a pessoa narrando o que aconteceu com ela), e não outras pessoas comentando "
            "ou dando opinião sobre isso depois. "
            'Responda {"melhor": número do trecho}.',
        ])
        try:
            data = _chat_json(
                client, model, prompt,
                {"type": "object", "properties": {"melhor": {"type": "integer"}}, "required": ["melhor"]},
                max_tokens=30,
            )
            pick = int(data.get("melhor", -1))
        except Exception as exc:
            logger.warning("Comparação falhou (%s)", exc)
            break
        if not 0 <= pick < len(remaining):
            break
        ordered.append(remaining.pop(pick))
    ordered += sorted(remaining, key=lambda c: c[2], reverse=True)
    logger.info("Melhores trechos: %s", ", ".join(_fmt(segs[c[0]].start) for c in ordered))
    return ordered


def _refine(client: OpenAI, model: str, context: str, segs, s_i: int, e_i: int, margin: int = 20) -> tuple[int, int]:
    """Olha as falas em volta e ajusta onde o assunto realmente começa e termina."""
    a, b = max(0, s_i - margin), min(len(segs), e_i + margin + 1)
    lines = [f"[{i}] {_fmt(segs[i].start)} {segs[i].text.strip()}" for i in range(a, b)]
    prompt = "\n\n".join([
        f'Pedido do usuário: "{context}"',
        "Transcrição (cada linha: [número] minuto:segundo fala):\n" + "\n".join(lines),
        f"O momento pedido está entre as linhas {s_i} e {e_i}. Ajuste os limites para o corte ficar completo e "
        "fazer sentido sozinho: start = linha onde ESSE assunto começa (o início da história ou da explicação), "
        "end = linha onde ele termina. Não inclua outros assuntos antes ou depois.",
    ])
    try:
        data = _chat_json(
            client, model, prompt,
            {"type": "object", "properties": {"start": {"type": "integer"}, "end": {"type": "integer"}},
             "required": ["start", "end"]},
            max_tokens=40,
        )
        ns, ne = int(data["start"]), int(data["end"])
    except Exception as exc:
        logger.warning("Ajuste fino falhou (%s)", exc)
        return s_i, e_i
    # Só aceita ajustes razoáveis: pode ampliar, mas sem perder o miolo encontrado
    if not (a <= ns <= s_i + 2 and e_i - 2 <= ne < b and ns <= ne):
        return s_i, e_i
    if (ns, ne) != (s_i, e_i):
        logger.info("Ajustado: %s–%s → %s–%s", _fmt(segs[s_i].start), _fmt(segs[e_i].end),
                    _fmt(segs[ns].start), _fmt(segs[ne].end))
    return ns, ne


def embed_texts(client: OpenAI, texts: list[str]) -> list[list[float]] | None:
    """Vetores normalizados (modelo de busca do Ollama) ou None se não der."""
    import math

    import requests

    root = _ollama_root(client)
    if not root or not texts or not ensure_embed_model(root):
        return None
    try:
        r = requests.post(f"{root}/api/embed", json={"model": EMBED_MODEL, "input": texts}, timeout=120)
        r.raise_for_status()
        out = []
        for v in r.json()["embeddings"]:
            n = math.sqrt(sum(x * x for x in v)) or 1.0
            out.append([x / n for x in v])
        return out
    except Exception as exc:
        logger.warning("Não consegui comparar descrições (%s)", exc)
        return None


def pair_by_similarity(client: OpenAI, a_desc: list[str], b_desc: list[str]) -> list[tuple[int, int, float]]:
    """Junta momentos do vídeo A com os mais parecidos do vídeo B (pelas descrições).
    Retorna pares (i, j, similaridade), do mais parecido para o menos, sem repetir momentos."""
    vecs = embed_texts(client, a_desc + b_desc)
    if vecs is None:
        return [(i, i, 0.0) for i in range(min(len(a_desc), len(b_desc)))]
    va, vb = vecs[: len(a_desc)], vecs[len(a_desc):]
    sims = sorted(((sum(x * y for x, y in zip(va[i], vb[j])), i, j) for i in range(len(va)) for j in range(len(vb))),
                  reverse=True)
    used_a, used_b, pairs = set(), set(), []
    for sim, i, j in sims:
        if i not in used_a and j not in used_b:
            used_a.add(i)
            used_b.add(j)
            pairs.append((i, j, sim))
    return pairs


# ---------------------------------------------------------------------------------------------
# Textos de tela (título de abertura e nomes dos itens do ranking)
# ---------------------------------------------------------------------------------------------

def _clean_title(text: str, max_words: int) -> str:
    text = re.sub(r"[\"“”#*]|\s+", " ", text or "").strip(" .:-")
    text = re.sub(r"[\U0001F000-\U0001FAFF☀-➿]", "", text).strip()  # emojis não aparecem no vídeo
    return " ".join(text.split()[:max_words]).upper()


def write_hook(client: OpenAI | None, model: str, context: str, about: str = "", comparison: bool = False,
               names: tuple[str, str] | None = None) -> str:
    """Título curto de abertura (gancho) para os primeiros segundos do Short."""
    fallback = _clean_title(context, 6)
    if comparison and names and all(n.strip() for n in names):
        fallback = f"{names[0].strip()} OU {names[1].strip()}?".upper()
        about = f"de um lado {names[0].strip()}, do outro {names[1].strip()}"
    if client is None:
        return fallback
    kind = "uma COMPARAÇÃO entre dois vídeos" if comparison else "um Short"
    examples = ("QUEM DRIBLA MELHOR? | O MESMO LANCE, DOIS GÊNIOS | QUAL DESSES É MAIS BONITO?" if comparison
                else "ELE NÃO ESPERAVA POR ISSO | A BATIDA MAIS FORTE DO DIA | OLHA O QUE ELE FEZ")
    prompt = (
        f"Escreva o TÍTULO que aparece escrito na tela nos 3 primeiros segundos de {kind}.\n"
        f"Tema pedido pelo criador: \"{context}\"\n" + (f"O que acontece no clipe: {about}\n" if about else "") +
        f"Exemplos do estilo (não copie): {examples}\n"
        "Regras: frase natural e gramaticalmente correta, como um humano escreveria; no mesmo idioma do tema; "
        "de 3 a 7 palavras; desperte curiosidade (pergunta ou afirmação forte); sem emojis, hashtags ou aspas; "
        "não repita o pedido do criador e não invente nomes que não estejam no tema."
    )
    try:
        data = _chat_json(client, model, prompt, {"type": "object", "properties": {"title": {"type": "string"}},
                                                    "required": ["title"]}, max_tokens=60)
        title = _clean_title(str(data.get("title", "")), 9)
        if not title or len(title.split()) > 8:  # longo demais = veio cortado ou é uma descrição
            return fallback
        return title
    except Exception as exc:
        logger.warning("Não consegui escrever o título: %s", exc)
        return fallback


def write_item_titles(client: OpenAI | None, model: str, context: str, descriptions: list[str]) -> list[str]:
    """Nome curto (2 a 4 palavras) para cada momento do ranking, na ordem recebida."""
    fallback = [_clean_title(d, 4) or f"MOMENTO {i + 1}" for i, d in enumerate(descriptions)]
    if client is None or not descriptions:
        return fallback
    lines = "\n".join(f"{i + 1}. {d}" for i, d in enumerate(descriptions))
    prompt = (
        f"Um Short de ranking sobre \"{context}\" vai listar estes momentos:\n{lines}\n\n"
        "Dê a cada momento um NOME curto e chamativo para a lista na tela (2 a 4 palavras), no mesmo idioma do "
        "tema, sem numeração, sem emojis, sem aspas. Nomes diferentes entre si. Mesma ordem da lista."
    )
    try:
        data = _chat_json(client, model, prompt, {
            "type": "object",
            "properties": {"names": {"type": "array", "items": {"type": "string"}}},
            "required": ["names"],
        }, max_tokens=40 * len(descriptions) + 40)
        names = [_clean_title(str(n), 5) for n in data.get("names", [])]
    except Exception as exc:
        logger.warning("Não consegui nomear os momentos: %s", exc)
        return fallback
    return [names[i] if i < len(names) and names[i] else fallback[i] for i in range(len(descriptions))]
