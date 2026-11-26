"""Testes locais do pipeline sem chamar API de IA."""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

# Adiciona raiz do projeto ao path
sys.path.insert(0, str(Path(__file__).parent.parent))

from clipcraft.clip_generator import render_clip
from clipcraft.frame_extractor import extract_frames, video_duration
from clipcraft.template import Template
from clipcraft.utils import find_ffmpeg


def make_test_video(path: Path, duration: int = 10) -> Path:
    ffmpeg = find_ffmpeg()
    cmd = [
        ffmpeg,
        "-y",
        "-f", "lavfi",
        "-i", f"testsrc=duration={duration}:size=640x480:rate=30",
        "-f", "lavfi",
        "-i", "sine=frequency=1000:duration=10",
        "-pix_fmt", "yuv420p",
        str(path),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return path


def main() -> int:
    out_dir = Path("output/test")
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True)

    video = out_dir / "test_video.mp4"
    print("Criando video de teste...")
    make_test_video(video, duration=10)
    assert video.exists()

    duration = video_duration(video)
    print(f"Duracao: {duration:.1f}s")
    assert duration >= 9.0

    frames_dir = out_dir / "frames"
    print("Extraindo frames...")
    frames = extract_frames(video, frames_dir, interval_seconds=1.0)
    assert len(frames) >= 9
    print(f"Frames: {len(frames)}")

    template = Template(
        name="test",
        output={"width": 540, "height": 960},
        fit_with_padding=True,
        min_clip_duration=3.0,
        max_clip_duration=8.0,
    )

    print("Renderizando clipe...")
    clip_path = out_dir / "clip_test.mp4"
    render_clip(video, clip_path, start=2.0, end=5.0, template=template)
    assert clip_path.exists()
    print(f"Clip salvo: {clip_path}")

    print("\nTodos os testes passaram!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
