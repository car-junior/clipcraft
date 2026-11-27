"""Pipeline unificado: download -> transcricao -> frames -> analise -> renderizacao."""

from __future__ import annotations

import json
import logging
import shutil
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from clipcraft.analyzer import ClipSuggestion, analyze_window, get_client, merge_suggestions
from clipcraft.clip_generator import make_thumbnail, render_clip
from clipcraft.downloader import download_video
from clipcraft.frame_extractor import build_windows, extract_frames
from clipcraft.template import Template
from clipcraft.utils import ensure_dir, video_duration

logger = logging.getLogger("clipcraft")

# progress(stage, fraction 0..1 dentro da etapa, mensagem)
ProgressFn = Callable[[str, float, str], None]

STAGES = ["download", "transcribe", "frames", "analyze", "render"]


class PipelineCancelled(Exception):
    pass


@dataclass
class PipelineConfig:
    source: str  # URL ou caminho local
    context: str
    template: Template
    output_dir: Path
    model: str = "gpt-4o-mini"
    api_key: str | None = None
    base_url: str | None = None
    whisper_model: str = "base"
    whisper_language: str | None = None
    use_audio: bool = True  # transcreve para ajudar a IA mesmo sem legendas
    interval: float = 2.0
    window: float = 10.0
    stride: float = 5.0
    top_k: int = 5
    score_threshold: float = 6.0
    keep_frames: bool = False
    keep_video: bool = True
    cancel_event: threading.Event = field(default_factory=threading.Event)


@dataclass
class ClipInfo:
    file: str
    thumbnail: str | None
    start: float
    end: float
    score: float
    reason: str

    def to_dict(self) -> dict:
        return self.__dict__.copy()


@dataclass
class PipelineResult:
    video_path: Path
    clips: list[ClipInfo]


def is_url(source: str) -> bool:
    return source.startswith("http://") or source.startswith("https://")


def run_pipeline(config: PipelineConfig, progress: ProgressFn | None = None) -> PipelineResult:
    """Executa o pipeline completo. Os arquivos ficam em config.output_dir."""

    def report(stage: str, frac: float, msg: str) -> None:
        if config.cancel_event.is_set():
            raise PipelineCancelled()
        if progress:
            progress(stage, max(0.0, min(1.0, frac)), msg)

    ensure_dir(config.output_dir)

    # 1. Obter video
    if is_url(config.source):
        report("download", 0, "Baixando o vídeo...")

        def hook(d: dict) -> None:
            if d.get("status") == "downloading":
                total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
                done = d.get("downloaded_bytes") or 0
                frac = done / total if total else 0
                report("download", frac, f"Baixando... {frac * 100:.0f}%")

        video_path = download_video(config.source, config.output_dir / "source", progress_hook=hook)
    else:
        video_path = Path(config.source)
        if not video_path.exists():
            raise FileNotFoundError(f"Arquivo não encontrado: {video_path}")
    report("download", 1, f"Vídeo pronto: {video_path.name}")

    duration = video_duration(video_path)

    # 2. Transcricao
    transcription = None
    if config.template.captions.enabled or config.use_audio:
        report("transcribe", 0, "Transcrevendo o áudio com Whisper (pode demorar)...")
        from clipcraft.transcriber import transcribe  # import tardio: carrega torch

        try:
            transcription = transcribe(
                video_path,
                model_size=config.whisper_model,
                language=config.whisper_language or None,
            )
            report("transcribe", 1, f"Transcrição pronta ({len(transcription.segments)} trechos)")
        except Exception as exc:  # sem audio, por exemplo
            if config.template.captions.enabled:
                raise
            logger.warning("Transcrição falhou, seguindo só com imagens: %s", exc)
            report("transcribe", 1, "Sem áudio utilizável, seguindo só com imagens")
    else:
        report("transcribe", 1, "Transcrição desativada")

    # 3. Frames
    report("frames", 0, "Extraindo frames...")
    frames_dir = config.output_dir / "frames"
    frames = extract_frames(video_path, frames_dir, interval_seconds=config.interval)
    windows = build_windows(frames, config.interval, window_seconds=config.window, stride_seconds=config.stride)
    report("frames", 1, f"{len(frames)} frames em {len(windows)} janelas")

    # 4. Analise
    client = get_client(config.api_key, config.base_url)
    suggestions: list[ClipSuggestion] = []
    errors: list[str] = []
    for idx, win in enumerate(windows, 1):
        report("analyze", (idx - 1) / max(1, len(windows)),
               f"Analisando {idx}/{len(windows)} ({win.start:.0f}s–{win.end:.0f}s)")
        window_text = transcription.text_in_range(win.start, win.end) if transcription else ""
        try:
            sugg = analyze_window(
                client=client,
                model=config.model,
                window=win,
                context=config.context,
                duration_hint=duration,
                template=config.template,
                window_text=window_text,
            )
        except Exception as exc:  # erro de conexão/modelo: tenta as próximas, desiste se todas falharem
            errors.append(str(exc))
            logger.warning("Falha ao analisar %.0fs–%.0fs: %s", win.start, win.end, exc)
            if len(errors) >= 3 and len(errors) == idx:
                raise RuntimeError(f"A IA não está respondendo: {errors[0][:300]}")
            continue
        if sugg and sugg.score >= config.score_threshold:
            suggestions.append(sugg)
            logger.info("Encontrado: %.0fs–%.0fs nota %.1f — %s", sugg.start, sugg.end, sugg.score, sugg.reason)

    if windows and len(errors) == len(windows):
        raise RuntimeError(f"A IA não respondeu em nenhum trecho: {errors[0][:300]}")

    merged = merge_suggestions(suggestions)
    for s in merged:  # mesclar pode passar do limite do template
        if s.end - s.start > config.template.max_clip_duration:
            s.end = s.start + config.template.max_clip_duration
    merged.sort(key=lambda s: s.score, reverse=True)
    selected = merged[: config.top_k]
    report("analyze", 1, f"{len(selected)} momento(s) escolhido(s)")

    # 5. Render
    clips_dir = ensure_dir(config.output_dir / "clips")
    clips: list[ClipInfo] = []
    for idx, sugg in enumerate(sorted(selected, key=lambda s: s.start), 1):
        report("render", (idx - 1) / max(1, len(selected)), f"Renderizando clipe {idx}/{len(selected)}")
        out = clips_dir / f"clip_{idx:02d}_{sugg.start:.0f}-{sugg.end:.0f}.mp4"
        render_clip(
            video_path=video_path,
            output_path=out,
            start=sugg.start,
            end=sugg.end,
            template=config.template,
            transcription=transcription,
        )
        thumb = make_thumbnail(out, out.with_suffix(".jpg"), at=min(1.0, (sugg.end - sugg.start) / 2))
        clips.append(ClipInfo(
            file=out.name,
            thumbnail=thumb.name if thumb else None,
            start=round(sugg.start, 2),
            end=round(sugg.end, 2),
            score=round(sugg.score, 1),
            reason=sugg.reason,
        ))
    report("render", 1, f"{len(clips)} clipe(s) prontos")

    (clips_dir / "clips.json").write_text(
        json.dumps([c.to_dict() for c in clips], ensure_ascii=False, indent=2), encoding="utf-8"
    )

    if not config.keep_frames:
        shutil.rmtree(frames_dir, ignore_errors=True)
    if is_url(config.source) and not config.keep_video:
        video_path.unlink(missing_ok=True)

    return PipelineResult(video_path=video_path, clips=clips)
