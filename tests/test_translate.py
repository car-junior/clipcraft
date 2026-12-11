"""Legenda em outro idioma: frases traduzidas mantêm o tempo; sem tradução, nada muda.

Uso: python tests/test_translate.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import clipcraft.finder as finder  # noqa: E402
from clipcraft.transcriber import Transcription, TranscriptionSegment, Word  # noqa: E402
from clipcraft.translate import needs_translation, translate_range  # noqa: E402


def seg(i, a, b, text):
    ws = text.split()
    return TranscriptionSegment(i, a, b, text, [Word(w, a + k * (b - a) / len(ws), a + (k + 1) * (b - a) / len(ws)) for k, w in enumerate(ws)])


def main() -> int:
    tr = Transcription([seg(0, 10, 12, "meu deus do céu"), seg(1, 13, 16, "olha esse lance mano"), seg(2, 40, 42, "fora do trecho")], "pt")
    assert not needs_translation(tr, "auto") and not needs_translation(tr, "pt") and needs_translation(tr, "en")
    finder._chat_json = lambda *a, **k: {"lines": ["oh my god", "look at that play bro"]}
    out = translate_range(None, "x", tr, 9, 17, "en")
    assert out.language == "en" and [s.text for s in out.segments] == ["oh my god", "look at that play bro"]
    s1 = out.segments[1]
    assert s1.words[0].start == 13 and s1.words[-1].end <= 16 and len(s1.words) == 5, s1
    finder._chat_json = lambda *a, **k: {"lines": ["só uma"]}  # tradução incompleta: fica o original
    assert translate_range(None, "x", tr, 9, 17, "en") is tr
    print("ok  legenda traduzida com o tempo de cada frase")
    print("\nTodos os testes passaram!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
