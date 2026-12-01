"""Instrução de edição: um pedido livre ("primeiro toca o de cima, depois o de baixo") vira um
plano com ações que o editor sabe fazer.

A IA não edita o vídeo sozinha: ela só escolhe valores de uma lista fechada (EditPlan). Assim o
resultado é previsível, e o que não dá para fazer volta como "não consigo" em vez de sair errado.
"""

from __future__ import annotations

import logging
import re
import unicodedata
from dataclasses import asdict, dataclass, field

logger = logging.getLogger("clipcraft")


@dataclass
class EditPlan:
    playback: str = "together"  # together | top_first | bottom_first (comparação)
    speed: float = 1.0  # 0.5 = câmera lenta, 2 = acelerado
    end_freeze: float = 0.0  # segura a última imagem por N segundos
    original_audio: str = "keep"  # keep | mute
    audio_side: str = ""  # comparação: top | bottom | both ("" = o do estilo)
    dim_paused: bool = True  # escurece o lado parado
    unsupported: list[str] = field(default_factory=list)

    @property
    def active(self) -> bool:
        return (self.playback != "together" or abs(self.speed - 1) > 0.01 or self.end_freeze > 0
                or self.original_audio == "mute" or bool(self.audio_side))

    def to_dict(self) -> dict:
        return {**asdict(self), "summary": self.summary()}

    def summary(self) -> str:
        parts = []
        if self.playback == "top_first":
            parts.append("o vídeo de cima toca primeiro com o de baixo parado; depois o de baixo toca e o de cima fica parado")
        elif self.playback == "bottom_first":
            parts.append("o vídeo de baixo toca primeiro com o de cima parado; depois o de cima toca e o de baixo fica parado")
        if self.speed < 0.99:
            parts.append(f"em câmera lenta ({self.speed:g}x)")
        elif self.speed > 1.01:
            parts.append(f"acelerado ({self.speed:g}x)")
        if self.end_freeze > 0:
            parts.append(f"a última imagem fica parada por {self.end_freeze:g} s no final")
        if self.original_audio == "mute":
            parts.append("sem o som original do vídeo")
        elif self.audio_side == "both":
            parts.append("com o som dos dois vídeos")
        elif self.audio_side in ("top", "bottom"):
            parts.append(f"com o som do vídeo de {'cima' if self.audio_side == 'top' else 'baixo'}")
        if not parts:
            return "Nada a mudar: o Short segue o estilo escolhido."
        text = "; ".join(parts)
        return text[0].upper() + text[1:] + "."


def _norm(text: str) -> str:
    t = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in t if not unicodedata.combining(c))


def _first_side(t: str) -> str | None:
    """Quem toca primeiro: 'top' ou 'bottom' (None se o pedido não diz)."""
    m = re.search(r"(primeir|comec|inici)\w*", t)
    if m:
        near = t[max(0, m.start() - 30):m.start()]  # "o de cima toque primeiro"
        c, b = near.rfind("cima"), near.rfind("baixo")
        if c >= 0 or b >= 0:
            return "top" if c > b else "bottom"
        after = t[m.end():]
        c, b = after.find("cima"), after.find("baixo")
        if c >= 0 or b >= 0:
            return "top" if b < 0 or (0 <= c < b) else "bottom"
        before = t[:m.start()]  # "o de baixo primeiro"
        c, b = before.rfind("cima"), before.rfind("baixo")
        if c >= 0 or b >= 0:
            return "top" if c > b else "bottom"
    # "o de baixo fica parado enquanto o de cima toca": o lado parado começa esperando
    m = re.search(r"(cima|baixo)\W+(\w+\W+){0,4}?(fica|esta|fique|espera|aguarda)?\W*(parad|congel|espera|pausad|aguard)", t)
    if m:
        return "bottom" if m.group(1) == "cima" else "top"
    return None


SEQ_WORDS = r"parad|congel|pausad|espera|aguard|um de cada vez|um por vez|um depois|depois o|em seguida|alternad|primeiro"


def rule_plan(text: str, comparison: bool) -> EditPlan:
    """Regras (funcionam até sem IA). Elas têm a palavra final no que reconhecem."""
    t = _norm(text)
    p = EditPlan()
    freeze_re = (r"(congel|parad|segur|pausa)\w*\W+(\w+\W+){0,4}(final|fim|ultim)\w*"
                 r"|(final|fim|ultim)\w*\W+(\w+\W+){0,3}(congel|parad|segur)\w*")
    if comparison:
        ts = re.sub(freeze_re, " ", t)  # "congela o final" não é "um fica parado"
        side = _first_side(ts)
        seq = re.search(r"(toca|rodando|play|reproduz)", ts) and re.search(SEQ_WORDS, ts)
        if side and (seq or re.search(r"um de cada vez|um por vez|alternad|parad|congel|espera|pausad", ts)):
            p.playback = "top_first" if side == "top" else "bottom_first"
        elif seq or re.search(r"um de cada vez|um por vez", ts):
            p.playback = "top_first"
        if re.search(r"(som|audio)\w* (dos|de) (os )?dois|(som|audio) (de )?ambos", t):
            p.audio_side = "both"
        elif re.search(r"(som|audio)\w* (so |somente |apenas )?(do|de) (video )?(de )?baixo", t):
            p.audio_side = "bottom"
        elif re.search(r"(som|audio)\w* (so |somente |apenas )?(do|de) (video )?(de )?cima", t):
            p.audio_side = "top"
    if re.search(r"camera lenta|slow ?motion|mais devagar|em lento", t):
        p.speed = 0.5
    elif re.search(r"acelerad|mais rapido|2x|dobro da velocidade", t):
        p.speed = 1.5
    if re.search(freeze_re, t):
        sec = re.search(r"(\d+(?:[.,]\d+)?)\s*(s|seg)", t)
        p.end_freeze = min(3.0, float(sec.group(1).replace(",", "."))) if sec else 1.5
    if re.search(r"sem (o )?(som|audio)|mudo|tira(r)? (o )?(som|audio)|silencio", t):
        p.original_audio = "mute"
    return p


# A IA só pode mexer num campo se o pedido falar daquele assunto (evita inventar o que não foi pedido)
GATES = {
    "playback": SEQ_WORDS,
    "speed": r"lent|rapid|aceler|velocid|slow|devagar|\dx",
    "end_freeze": r"congel|parad|segur|final|fim",
    "original_audio": r"sem (o )?(som|audio)|mudo|silenc|tira\w* (o )?(som|audio)",
    "audio_side": r"som|audio",
}


PLAN_SCHEMA = {
    "type": "object",
    "properties": {
        "playback": {"type": "string", "enum": ["together", "top_first", "bottom_first"]},
        "speed": {"type": "number"},
        "end_freeze": {"type": "number"},
        "original_audio": {"type": "string", "enum": ["keep", "mute"]},
        "audio_side": {"type": "string", "enum": ["", "top", "bottom", "both"]},
        "unsupported": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["playback", "speed", "end_freeze", "original_audio", "audio_side", "unsupported"],
}


def parse_instruction(client, model: str, text: str, layout: str) -> EditPlan:
    """Pedido livre → EditPlan. Usa a IA local; sem ela (ou se falhar), fica com as regras."""
    comparison = layout == "comparison"
    text = (text or "").strip()
    base = rule_plan(text, comparison)
    if not text or client is None:
        return base
    from clipcraft.finder import _chat_json

    prompt = (
        "Um editor de Shorts automático sabe fazer SOMENTE estas ações:\n"
        "- playback (só quando há dois vídeos, um em cima e outro embaixo): 'together' (os dois tocam juntos), "
        "'top_first' (o de cima toca enquanto o de baixo fica parado; depois o de baixo toca e o de cima fica "
        "parado), 'bottom_first' (o contrário).\n"
        "- speed: velocidade do vídeo (0.5 = câmera lenta, 1 = normal, 1.5 ou 2 = acelerado).\n"
        "- end_freeze: segundos com a última imagem congelada no final (0 a 3).\n"
        "- original_audio: 'keep' ou 'mute' (tirar o som original).\n"
        "- audio_side: de qual vídeo vem o som quando há dois: 'top', 'bottom', 'both' ou '' (padrão).\n"
        f"Este Short {'TEM' if comparison else 'NÃO tem'} dois vídeos.\n"
        f'Pedido do usuário: "{text}"\n\n'
        "Escolha os valores que atendem ao pedido. Tudo o que o pedido quer e NÃO está na lista acima, escreva "
        "em 'unsupported' como frase curta em português (ex.: 'adicionar emojis'). Se nada for pedido para uma "
        "ação, use o valor padrão (together, 1, 0, keep, '')."
    )
    try:
        d = _chat_json(client, model, prompt, PLAN_SCHEMA, max_tokens=250)
    except Exception as exc:
        logger.warning("Não consegui interpretar a instrução com a IA (%s); usando regras.", exc)
        return base
    p = EditPlan(
        playback=d.get("playback", "together") if comparison else "together",
        speed=min(2.0, max(0.5, float(d.get("speed") or 1))),
        end_freeze=min(3.0, max(0.0, float(d.get("end_freeze") or 0))),
        original_audio="mute" if d.get("original_audio") == "mute" else "keep",
        audio_side=d.get("audio_side", "") if comparison else "",
        unsupported=[str(u).strip() for u in (d.get("unsupported") or []) if str(u).strip()][:5],
    )
    # Regras decidem o que reconhecem; a IA só completa campos de assuntos que o pedido menciona
    t = _norm(text)
    freeze_re = (r"(congel|parad|segur|pausa)\w*\W+(\w+\W+){0,4}(final|fim|ultim)\w*"
                 r"|(final|fim|ultim)\w*\W+(\w+\W+){0,3}(congel|parad|segur)\w*")
    ts = re.sub(freeze_re, " ", t)
    out = EditPlan(unsupported=p.unsupported)
    for f in ("playback", "speed", "end_freeze", "original_audio", "audio_side"):
        rule_v, ai_v, default = getattr(base, f), getattr(p, f), getattr(EditPlan(), f)
        if rule_v != default:
            setattr(out, f, rule_v)
        elif ai_v != default and re.search(GATES[f], ts if f == "playback" else t):
            setattr(out, f, ai_v)
    if not out.active and not out.unsupported:
        out.unsupported = [text[:90]]  # nada do pedido virou ação: avisa em vez de fingir que fez
    if out.playback != "together" and not comparison:
        out.playback = "together"
    p = out
    return p
