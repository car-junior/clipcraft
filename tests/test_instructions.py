"""Instrução de edição: pedidos livres viram o plano certo (sem IA, só pelas regras).

Uso: python tests/test_instructions.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from clipcraft.instructions import parse_instruction, rule_plan  # noqa: E402

CASES = [
    ("primeiro o vídeo de cima toca e o de baixo fica parado; depois o de baixo toca e o de cima fica parado", True,
     dict(playback="top_first")),
    ("quero que o de cima toque primeiro enquanto o de baixo espera parado, depois inverte", True, dict(playback="top_first")),
    ("o de baixo fica parado enquanto o de cima toca, depois troca", True, dict(playback="top_first")),
    ("comece pelo de baixo, um de cada vez", True, dict(playback="bottom_first")),
    ("som só do vídeo de baixo e congela o final", True, dict(playback="together", audio_side="bottom", end_freeze=1.5)),
    ("os dois em câmera lenta, com o som dos dois vídeos", True, dict(speed=0.5, audio_side="both")),
    ("congela a última imagem por 2 segundos no final", False, dict(end_freeze=2.0, playback="together")),
    ("sem som", False, dict(original_audio="mute")),
    ("primeiro o de cima toca e o de baixo fica parado", False, dict(playback="together")),  # sem 2 vídeos
]


def main() -> int:
    for text, comparison, want in CASES:
        p = rule_plan(text, comparison)
        for k, v in want.items():
            assert getattr(p, k) == v, f"{text!r}: {k}={getattr(p, k)!r}, esperado {v!r}"
    # Sem IA, nada reconhecido: avisa em vez de fingir que fez
    p = parse_instruction(None, "", "coloca um zoom no rosto dele", "fullscreen")
    assert not p.active
    print(f"ok  {len(CASES)} instruções entendidas")
    print("\nTodos os testes passaram!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
