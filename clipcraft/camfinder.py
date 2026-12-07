"""Acha a câmera do streamer (o retângulo com o rosto) em cada corte.

Cada streamer põe a câmera num lugar (canto de cima, de baixo, esquerda, direita), e às vezes ela muda
durante a live. Por isso a posição é procurada nos quadros DO PRÓPRIO TRECHO:
1. a IA de visão aponta o retângulo da câmera em alguns quadros (coordenadas 0–1000);
2. os quadros que concordam entre si viram uma caixa só (mediana);
3. as bordas são ajustadas pelos pixels: a borda de uma câmera sobreposta é uma linha reta e forte
   que se repete em todos os quadros.
Se não houver câmera (live IRL, tela só do jogo), devolve None.
"""

from __future__ import annotations

import base64
import io
import logging
import subprocess
import tempfile
from pathlib import Path

from clipcraft.template import Region
from clipcraft.utils import find_ffmpeg

logger = logging.getLogger("clipcraft")

SCHEMA = {
    "type": "object",
    "properties": {"found": {"type": "boolean"}, "box": {"type": "array", "items": {"type": "integer"}}},
    "required": ["found", "box"],
}
PROMPT = (
    "This is a screenshot of a livestream. Many streams show the streamer's WEBCAM as a small rectangle overlaid "
    "on the game or screen (a real person's face, usually in a corner). Find that webcam overlay rectangle. "
    "If the whole image is a real-life camera (IRL, no game/screen behind) or there is no webcam overlay, set "
    "found=false. Return box as [x1, y1, x2, y2] in coordinates normalized 0-1000 of the image width/height, "
    "covering the WHOLE webcam rectangle."
)
WIDTH = 960


def _frames(video: Path, times: list[float]) -> list:
    from PIL import Image

    out = []
    with tempfile.TemporaryDirectory(prefix="clipcraft-cam-") as d:
        for i, t in enumerate(times):
            f = Path(d) / f"f{i}.png"
            subprocess.run([find_ffmpeg(), "-v", "error", "-y", "-ss", f"{max(0.0, t):.2f}", "-i", str(video),
                            "-frames:v", "1", "-vf", f"scale={WIDTH}:-2", str(f)], capture_output=True)
            if f.exists():
                out.append(Image.open(f).convert("RGB"))
    return out


def _iou(a, b) -> float:
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def _median_box(boxes: list[list[float]]) -> list[float]:
    import statistics

    return [statistics.median(b[i] for b in boxes) for i in range(4)]


def _refine(box: list[float], frames: list) -> list[float]:
    """Encosta cada borda na linha reta mais forte por perto (a moldura da câmera)."""
    import numpy as np

    g = np.stack([np.asarray(f.convert("L"), dtype=np.float32) for f in frames])  # (n, H, W)
    n, H, W = g.shape
    x1, y1, x2, y2 = box[0] * W, box[1] * H, box[2] * W, box[3] * H
    # diferença entre colunas/linhas vizinhas, só dentro da faixa da caixa, média de todos os quadros
    ys, ye = int(max(0, y1)), int(min(H, y2))
    xs, xe = int(max(0, x1)), int(min(W, x2))
    if ye - ys < 10 or xe - xs < 10:
        return box
    col = np.abs(np.diff(g[:, ys:ye, :], axis=2)).mean(axis=(0, 1))  # força de borda vertical em cada x
    row = np.abs(np.diff(g[:, :, xs:xe], axis=1)).mean(axis=(0, 2))  # força de borda horizontal em cada y

    base = float(np.median(np.concatenate([col, row]))) + 1e-3

    def edge(pos: float, prof, size: int, low_side: bool) -> float:
        """Procura a moldura principalmente PARA FORA da caixa (até 5%) e só um pouco para dentro (2%):
        cortinas e móveis atrás do streamer também são linhas retas e não podem encolher a câmera.
        Perto da borda da tela (até 8%) e sem moldura clara do lado de fora, a câmera vai até a borda."""
        out, inn = int(size * 0.05), int(size * 0.02)
        lo, hi = (pos - out, pos + inn) if low_side else (pos - inn, pos + out)
        lo, hi = int(max(1, lo)), int(min(size - 2, hi))
        border = 0.0 if low_side else float(size)
        near = abs(pos - border) < size * 0.08
        if near:  # cortinas e móveis enganam o ajuste; perto da borda, encosta nela
            return border
        if hi > lo:
            win = prof[lo:hi]
            k = int(win.argmax())
            if win[k] > 2.5 * base:
                return float(lo + k + 1)
        return border if near else pos

    nx1, nx2 = edge(x1, col, W, True), edge(x2, col, W, False)
    ny1, ny2 = edge(y1, row, H, True), edge(y2, row, H, False)
    if nx2 - nx1 < (x2 - x1) * 0.6 or ny2 - ny1 < (y2 - y1) * 0.6:  # ajuste estranho: fica com a IA
        return box
    return [nx1 / W, ny1 / H, nx2 / W, ny2 / H]


def find_camera(client, model: str, video: Path, start: float, end: float, samples: int = 3) -> Region | None:
    """Região da câmera (frações do quadro) no trecho [start, end], ou None se não houver câmera."""
    from clipcraft.analyzer import _vision_json

    span = max(0.5, end - start)
    times = [start + span * (i + 1) / (samples + 1) for i in range(samples)]
    frames = _frames(video, times)
    if not frames:
        return None
    boxes = []
    for im in frames:
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=85)
        try:
            r = _vision_json(client, model, PROMPT, [base64.b64encode(buf.getvalue()).decode()], SCHEMA, 60)
        except Exception as exc:
            logger.warning("Não consegui procurar a câmera: %s", exc)
            continue
        b = r.get("box") or []
        if r.get("found") and len(b) == 4:
            x1, y1, x2, y2 = (min(1.0, max(0.0, v / 1000)) for v in b)
            x1, x2 = sorted((x1, x2))
            y1, y2 = sorted((y1, y2))
            area = (x2 - x1) * (y2 - y1)
            if 0.01 <= area <= 0.6 and 0.4 <= ((x2 - x1) * 16) / max(1e-3, (y2 - y1) * 9) <= 3.5:
                boxes.append([x1, y1, x2, y2])
    if not boxes:
        logger.info("Câmera do streamer: não encontrada neste trecho")
        return None
    # A maioria tem que concordar (ex.: 2 de 3 quadros apontando o mesmo lugar)
    best = max(boxes, key=lambda b: sum(_iou(b, o) > 0.4 for o in boxes))
    group = [b for b in boxes if _iou(best, b) > 0.4]
    if len(group) < max(1, (len(frames) + 1) // 2):
        logger.info("Câmera do streamer: a IA apontou lugares diferentes; não usei")
        return None
    box = _refine(_median_box(group), frames)
    x1, y1, x2, y2 = box
    logger.info("Câmera do streamer: x %.0f%%–%.0f%%, y %.0f%%–%.0f%%", x1 * 100, x2 * 100, y1 * 100, y2 * 100)
    return Region(x=round(x1, 4), y=round(y1, 4), w=round(x2 - x1, 4), h=round(y2 - y1, 4))
