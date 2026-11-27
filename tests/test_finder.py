"""Testes rápidos da busca pela fala (sem IA)."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from clipcraft.finder import _quote_score, classify_mode  # noqa: E402


def main() -> int:
    fala = "Aí quando eu vi o dedo caído, eu falei assim, ferrou, mas até aí beleza"
    assert _quote_score("quando eu vi o dedo caido eu falei assim", fala) > 0.9  # sem acento também vale
    assert _quote_score("ele conta como aconteceu o acidente", fala) < 0.75  # citação inventada é rejeitada
    print("ok  verificação de citação")

    assert classify_mode(None, "", "ele conta como perdeu o dedo") == "speech"
    assert classify_mode(None, "", "carros batendo e capotando") == "visual"
    assert classify_mode(None, "", "momento engraçado") == "both"  # ambíguo e sem IA: usa os dois
    print("ok  escolha do modo de busca")
    print("\nTodos os testes passaram!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
