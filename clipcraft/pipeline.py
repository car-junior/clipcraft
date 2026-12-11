"""Pipeline: vídeo(s) -> transcrição -> frames -> IA -> (narração) -> Short renderizado."""

from __future__ import annotations

import json
import re
import logging
import shutil
import subprocess
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from clipcraft.analyzer import (GRID_FRAMES, ClipSuggestion, analyze_window, describe_moment, get_client,
                                merge_suggestions, write_narration)
from clipcraft.clip_generator import Music, SecondVideo, make_thumbnail, render_clip
from clipcraft.downloader import download_video
from clipcraft.finder import (find_in_transcript, pair_by_similarity, understand_request, write_hook,
                              write_item_titles)
from clipcraft.frame_extractor import FrameWindow, build_windows, detect_cuts, dhash, extract_frames, same_scene
from clipcraft.instructions import EditPlan, parse_instruction
from clipcraft.overlays import RankState
from clipcraft.template import Region, Template
from clipcraft.utils import ensure_dir, find_ffmpeg, video_duration

logger = logging.getLogger("clipcraft")

# progress(stage, fração 0..1 dentro da etapa, mensagem)
ProgressFn = Callable[[str, float, str], None]

STAGES = ["download", "transcribe", "frames", "analyze", "render"]
NARRATION_DELAY = 0.3


class PipelineCancelled(Exception):
    pass


@dataclass
class PipelineConfig:
    source: str  # URL ou caminho local
    context: str
    template: Template
    output_dir: Path
    second_source: str | None = None  # estilo comparação: vídeo de baixo
    model: str = "qwen3-vl:8b-instruct"
    text_model: str | None = None  # para ler a conversa (vazio = o mesmo de visão)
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
    music_path: str | None = None
    music_volume: float = 0.15
    narration_mode: str = "ai"  # ai | fixed
    narration_text: str = ""
    top_label: str = ""  # comparação: nomes dos vídeos neste corte (vazio = os do template)
    bottom_label: str = ""
    search_mode: str = "auto"  # auto | speech (o que é falado) | visual (o que aparece) | both
    title_text: str = ""  # título na tela (ranking: título da lista). Vazio = o do template ou a IA escreve
    instruction: str = ""  # instrução de edição livre ("primeiro toca o de cima...")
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
    second_start: float | None = None
    narration: str | None = None

    def to_dict(self) -> dict:
        return self.__dict__.copy()


@dataclass
class PipelineResult:
    video_path: Path
    clips: list[ClipInfo]


@dataclass
class _Source:
    label: str
    video: Path
    duration: float
    frames: list[Path] = field(default_factory=list)
    windows: list[FrameWindow] = field(default_factory=list)
    transcription: object | None = None
    moments: list[ClipSuggestion] = field(default_factory=list)
    cuts: list[float] = field(default_factory=list)


def is_url(source: str) -> bool:
    return source.startswith("http://") or source.startswith("https://")


def run_pipeline(config: PipelineConfig, progress: ProgressFn | None = None) -> PipelineResult:
    cfg, t = config, config.template
    if cfg.top_label.strip() or cfg.bottom_label.strip():
        t = t.model_copy(deep=True)
        t.labels.top_text = cfg.top_label.strip() or t.labels.top_text
        t.labels.bottom_text = cfg.bottom_label.strip() or t.labels.bottom_text

    def report(stage: str, frac: float, msg: str) -> None:
        if cfg.cancel_event.is_set():
            raise PipelineCancelled()
        if progress:
            progress(stage, max(0.0, min(1.0, frac)), msg)

    ensure_dir(cfg.output_dir)
    comparison = t.layout == "comparison"
    if comparison and not cfg.second_source:
        raise ValueError("O estilo comparação precisa de dois vídeos.")

    # 1. Vídeos
    def get_video(src: str, label: str, sub: str, base: float, span: float) -> _Source:
        if is_url(src):
            report("download", base, f"Baixando {label}…")

            def hook(d: dict) -> None:
                if d.get("status") == "downloading":
                    total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
                    frac = (d.get("downloaded_bytes") or 0) / total if total else 0
                    report("download", base + span * frac, f"Baixando {label}… {frac * 100:.0f}%")

            path = download_video(src, cfg.output_dir / sub, progress_hook=hook)
        else:
            path = Path(src)
            if not path.exists():
                raise FileNotFoundError(f"Arquivo não encontrado: {path}")
        return _Source(label=label, video=path, duration=video_duration(path))

    sources = [get_video(cfg.source, "o vídeo de cima" if comparison else "o vídeo", "source", 0, 0.5 if comparison else 1)]
    if comparison:
        sources.append(get_video(cfg.second_source, "o vídeo de baixo", "source2", 0.5, 0.5))
    report("download", 1, "Vídeo(s) pronto(s)")

    # Como procurar: pelo que é falado, pelo que aparece, ou os dois
    client = get_client(cfg.api_key, cfg.base_url)
    # Traduz o pedido (que pode ser uma instrução, ex.: "pegue os 2 melhores dribles e compare") no que
    # deve APARECER e no que deve ser FALADO em cada vídeo.
    req = understand_request(client, cfg.text_model or cfg.model, cfg.context, comparison)
    mode = cfg.search_mode if cfg.search_mode in ("speech", "visual", "both") else req.mode
    if t.captions.enabled:
        c = t.captions
        logger.info("Legenda: %s %d, destaque %s, estilo “%s”, idioma %s", c.font_name, c.font_size, c.highlight_color,
                    c.preset or "personalizado", "o falado no vídeo" if c.language in ("", "auto") else c.language)
    plan = EditPlan()
    if cfg.instruction.strip():
        plan = parse_instruction(client, cfg.text_model or cfg.model, cfg.instruction, t.layout)
        logger.info("Instrução de edição: %s", plan.summary())
        if plan.unsupported:
            logger.warning("Da instrução, o app ainda não sabe fazer: %s", "; ".join(plan.unsupported))
    seq = comparison and plan.playback != "together"
    logger.info("Modo de busca: %s", {"speech": "pelo que é falado", "visual": "pelo que aparece na imagem",
                                      "both": "fala + imagem"}[mode])

    # 2. Transcrição (para achar pela fala, ajudar a IA e/ou para a legenda da fala original)
    narration_on = t.narration.enabled
    audio_idx = 1 if comparison and t.audio_source == "bottom" else 0
    for i, s in enumerate(sources):
        want = (mode in ("speech", "both") or (cfg.use_audio and i == 0)
                or (t.captions.enabled and not narration_on and (i == audio_idx or seq)))
        if not want:
            continue
        report("transcribe", i / len(sources), f"Ouvindo {s.label} (Whisper)…")
        from clipcraft.transcriber import transcribe  # import tardio: carrega torch

        try:
            s.transcription = transcribe(s.video, model_size=cfg.whisper_model, language=cfg.whisper_language or None)
        except Exception as exc:
            logger.warning("Transcrição de %s falhou, seguindo só com imagens: %s", s.label, exc)
    report("transcribe", 1, "Áudio analisado")

    # Sem fala para ler? Cai para a busca por imagem.
    if mode == "speech" and any(s.transcription is None or not s.transcription.segments for s in sources):
        logger.warning("Não há fala utilizável; procurando pelas imagens.")
        mode = "visual"

    # 3. Frames (para a busca por imagem e para a narração)
    need_frames = mode in ("visual", "both") or narration_on
    for i, s in enumerate(sources):
        if not need_frames:
            break
        report("frames", i / len(sources), f"Extraindo frames de {s.label}…")
        s.frames = extract_frames(s.video, cfg.output_dir / f"frames{i}", interval_seconds=cfg.interval)
        if mode in ("visual", "both"):
            # Uma pergunta por grade de 4 frames, sem sobreposição (ver analyzer.make_grid)
            span = GRID_FRAMES * cfg.interval
            s.windows = build_windows(s.frames, cfg.interval, window_seconds=span, stride_seconds=span)
            s.cuts = detect_cuts(s.video)
    report("frames", 1, "Frames prontos" if need_frames else "Busca pela fala: frames não são necessários")

    # 4. Análise
    # Ranking precisa de vários momentos: aceita notas um pouco menores e depois fica com os melhores.
    threshold = min(cfg.score_threshold, 6.0) if t.layout == "ranking" else cfg.score_threshold
    total_windows = sum(len(s.windows) for s in sources) or 1
    done = 0
    for si, s in enumerate(sources):
        found: list[ClipSuggestion] = []  # achados pela fala
        vis_found: list[ClipSuggestion] = []  # achados pela imagem
        errors: list[str] = []
        if mode in ("speech", "both") and s.transcription is not None:
            def sp(frac: float, msg: str, si=si) -> None:
                report("analyze", (si + frac * (0.5 if mode == "both" else 1)) / len(sources), msg)

            for m in find_in_transcript(client, cfg.text_model or cfg.model, s.transcription, req.speech,
                                        t.min_clip_duration, t.max_clip_duration, sp):
                if m.score >= threshold:
                    found.append(m)
                    logger.info("Achei na fala de %s: %.0fs–%.0fs nota %.1f — %s", s.label, m.start, m.end, m.score, m.reason)
        rejected: list[list[int]] = []  # "assinaturas" de trechos já descartados
        skipped = 0
        for idx, win in enumerate(s.windows, 1):
            done += 1
            report("analyze", (done - 1) / total_windows,
                   f"IA olhando {s.label}: {idx}/{len(s.windows)} ({win.start:.0f}s–{win.end:.0f}s)")
            # Cena praticamente igual a um trecho já descartado? Não pergunta de novo.
            sig = [dhash(f) for f in win.frames[:GRID_FRAMES]]
            if any(same_scene(sig, r) for r in rejected):
                skipped += 1
                continue
            text = s.transcription.text_in_range(win.start, win.end) if s.transcription else ""
            try:
                sugg = analyze_window(client=client, model=cfg.model, window=win, context=req.visual,
                                      duration_hint=s.duration, template=t, window_text=text)
            except Exception as exc:
                errors.append(str(exc))
                logger.warning("Falha ao analisar %.0fs–%.0fs: %s", win.start, win.end, exc)
                if len(errors) >= 3 and len(errors) == idx:
                    raise RuntimeError(f"A IA não está respondendo: {errors[0][:300]}")
                continue
            if sugg and sugg.score >= threshold:
                vis_found.append(sugg)
                logger.info("Achei em %s: %.0fs–%.0fs nota %.1f — %s", s.label, sugg.start, sugg.end, sugg.score, sugg.reason)
            elif sugg is None or sugg.score < 3:
                rejected.append(sig)
        if skipped:
            logger.info("%d trecho(s) de %s pulados por serem iguais a outros já descartados", skipped, s.label)
        if s.windows and len(errors) == len(s.windows) - skipped:
            raise RuntimeError(f"A IA não respondeu em nenhum trecho: {errors[0][:300]}")
        merged = merge_suggestions(found, gap_seconds=0.5)
        if s.cuts:  # imagem: cada momento = um lance (uma cena entre dois cortes)
            merged += _snap_to_shots(vis_found, s.cuts, s.duration, t.min_clip_duration, min(t.max_clip_duration, 20.0))
        else:
            merged += merge_suggestions(vis_found, gap_seconds=2.0)
        for m in merged:
            m.end = min(m.end, m.start + t.max_clip_duration)
        s.moments = sorted(merged, key=lambda m: m.score, reverse=True)

    # Seleção
    pairs: list[tuple[ClipSuggestion, ClipSuggestion | None]]
    if comparison:
        # Pareia pelo que cada momento mostra (ex.: elástico com elástico), não só pela nota.
        a, b = sources[0].moments[: max(6, cfg.top_k)], sources[1].moments[: max(6, cfg.top_k)]
        if not a or not b:
            raise RuntimeError("A IA achou o momento em só um dos vídeos. Tente descrever de um jeito mais geral."
                               if (a or b) else "Nenhum trecho combinou nos dois vídeos.")
        report("analyze", 0.97, "Descrevendo os momentos para comparar os parecidos…")
        for mm, src in [(m, sources[0]) for m in a] + [(m, sources[1]) for m in b]:
            if not mm.reason.strip(" ;") and src.frames:
                mm.reason = describe_moment(client, cfg.model, _frames_between(src, mm.start, mm.end, cfg.interval, 4),
                                            req.visual)
        matched = pair_by_similarity(client, [m.reason for m in a], [m.reason for m in b])
        # Os mais parecidos primeiro; desempata pela nota dos dois
        matched.sort(key=lambda p: (round(p[2], 2), a[p[0]].score + b[p[1]].score), reverse=True)
        pairs = [(a[i], b[j]) for i, j, _ in matched[: cfg.top_k]]
        for i, j, sim in matched[: cfg.top_k]:
            logger.info("Par: %.0fs (%s) × %.0fs (%s) — semelhança %.2f", a[i].start, a[i].reason[:60],
                        b[j].start, b[j].reason[:60], sim)
    elif t.layout == "ranking":
        # Do melhor (1º) ao pior; a ordem de exibição é decidida na montagem
        pairs = [(m, None) for m in sources[0].moments[: max(2, cfg.top_k)]]
        if len(pairs) < 2:
            raise RuntimeError("O ranking precisa de pelo menos 2 momentos. Tente baixar a nota mínima.")
    else:
        pairs = [(m, None) for m in sorted(sources[0].moments[: cfg.top_k], key=lambda m: m.start)]
    # Motivo por extenso só para os escolhidos (na varredura a IA responde só sim/não e nota)
    for m, mb in pairs:
        for mm, src in ((m, sources[0]), (mb, sources[-1])):
            if mm is not None and not mm.reason.strip(" ;") and src.frames:
                mm.reason = describe_moment(client, cfg.model, _frames_between(src, mm.start, mm.end, cfg.interval, 4),
                                            req.visual)
    report("analyze", 1, f"{len(pairs)} momento(s) escolhido(s)")

    # 5. Narração + render
    clips_dir = ensure_dir(cfg.output_dir / "clips")
    music = Music(Path(cfg.music_path), cfg.music_volume) if cfg.music_path else None
    if music and not music.path.exists():
        raise FileNotFoundError(f"Música não encontrada: {music.path}")
    clips: list[ClipInfo] = []
    main = sources[0]
    text_model = cfg.text_model or cfg.model
    outro_text = t.outro.text.strip() if t.outro.enabled else ""
    if t.layout == "ranking":
        clips.append(_render_ranking(cfg, t, client, sources, [m for m, _ in pairs], clips_dir, music, outro_text, report, plan))
        pairs = []
    for idx, (m, mb) in enumerate(pairs, 1):
        base_frac = (idx - 1) / max(1, len(pairs))
        start = m.start
        dur = m.end - m.start
        if mb is not None:
            dur = min(dur, mb.end - mb.start)
        dur = max(dur, min(t.min_clip_duration, main.duration - start))
        end = start + dur

        transcription = None
        second_tr = None
        if t.captions.enabled and not narration_on and seq:
            # um vídeo toca de cada vez: cada um com a própria legenda
            transcription, second_tr = sources[0].transcription, sources[1].transcription
        elif t.captions.enabled and not narration_on:
            transcription = sources[audio_idx].transcription
            if comparison and audio_idx == 1 and transcription is not None:
                # a legenda do vídeo de baixo precisa do tempo dele, deslocado para o de cima
                from clipcraft.transcriber import shift

                transcription = shift(transcription, start - mb.start)

        narr_wav = None
        narr_text = None
        if narration_on:
            report("render", base_frac, f"Escrevendo a narração do clipe {idx}…")
            narr_text, narr_wav, end, transcription = _make_narration(
                cfg, t, client, sources, m, mb, start, end, idx, clips_dir, report, base_frac)

        hook_text = ""
        if t.hook.enabled:
            hook_text = cfg.title_text.strip() or t.hook.text.strip()
            if not hook_text and t.hook.auto:
                report("render", base_frac, f"Escrevendo o título do clipe {idx}…")
                about = m.reason if mb is None else ""
                names = (t.labels.top_text, t.labels.bottom_text) if comparison and t.labels.enabled else None
                hook_text = write_hook(client, text_model, cfg.context, about, comparison, names)
                logger.info("Título do clipe %d: %s", idx, hook_text)

        if t.captions.enabled and t.captions.language not in ("", "auto"):
            report("render", base_frac, f"Traduzindo a legenda do clipe {idx}…")
            transcription = _caption_language(t, client, text_model, transcription, start, end)
            if second_tr is not None and mb is not None:
                second_tr = _caption_language(t, client, text_model, second_tr, mb.start, mb.end)
        tc = t
        if t.layout == "stream_gameplay" and t.camera_auto:
            report("render", base_frac, f"Procurando a câmera do streamer no clipe {idx}…")
            tc = _with_camera(t, client, cfg.model, main.video, start, end)
        report("render", base_frac, f"Renderizando o Short {idx}/{len(pairs)}…")
        out = clips_dir / f"short_{idx:02d}_{start:.0f}-{end:.0f}.mp4"
        render_clip(
            video_path=main.video, output_path=out, start=start, end=end, template=tc,
            transcription=transcription,
            second=SecondVideo(sources[1].video, mb.start) if mb is not None else None,
            narration_wav=narr_wav, narration_delay=NARRATION_DELAY, music=music,
            hook_text=hook_text, outro_text=outro_text, plan=plan, second_transcription=second_tr,
        )
        if narr_wav:
            narr_wav.unlink(missing_ok=True)
        thumb = make_thumbnail(out, out.with_suffix(".jpg"), at=min(1.5, (end - start) / 2))
        reason = m.reason if mb is None else f"Em cima: {m.reason} · Embaixo: {mb.reason}"
        clips.append(ClipInfo(
            file=out.name, thumbnail=thumb.name if thumb else None,
            start=round(start, 2), end=round(end, 2),
            score=round((m.score + mb.score) / 2 if mb else m.score, 1), reason=reason,
            second_start=round(mb.start, 2) if mb else None, narration=narr_text,
        ))
    report("render", 1, f"{len(clips)} Short(s) pronto(s)")

    (clips_dir / "clips.json").write_text(
        json.dumps([c.to_dict() for c in clips], ensure_ascii=False, indent=2), encoding="utf-8")

    if not cfg.keep_frames:
        for i in range(len(sources)):
            shutil.rmtree(cfg.output_dir / f"frames{i}", ignore_errors=True)
    if not cfg.keep_video:
        for src, s in zip([cfg.source, cfg.second_source], sources):
            if src and is_url(src):
                s.video.unlink(missing_ok=True)

    return PipelineResult(video_path=main.video, clips=clips)


def _render_ranking(cfg, t, client, sources, moments, clips_dir, music, outro_text, report,
                    plan: EditPlan | None = None) -> ClipInfo:
    """Um Short só com todos os momentos: lista numerada no topo, revelada do último ao 1º."""
    main = sources[0]
    n = len(moments)  # moments[0] = 1º lugar
    rk = t.ranking
    report("render", 0.02, "Dando nome a cada momento do ranking…")
    names = write_item_titles(client, cfg.text_model or cfg.model, cfg.context, [m.reason for m in moments])
    for i, (m, name) in enumerate(zip(moments, names), 1):
        logger.info("Ranking %d: %s (%.0fs, nota %.1f)", i, name, m.start, m.score)
    t = t.model_copy(deep=True)
    if cfg.title_text.strip():
        t.ranking.title = cfg.title_text.strip()
    # "TOP 5" escrito à mão mas a IA achou 3? Ajusta o número para não prometer o que não tem.
    t.ranking.title = re.sub(r"(?i)\b(top)\s*\d+", lambda mt: f"{mt.group(1)} {n}", t.ranking.title)
    order = list(range(n - 1, -1, -1)) if rk.order == "countdown" else list(range(n))
    parts: list[Path] = []
    first_start = moments[order[0]].start
    narrations: list[str] = []
    for k, idx in enumerate(order):
        m = moments[idx]
        frac = k / n
        start = m.start
        end = min(m.end, start + rk.clip_seconds, main.duration)
        end = max(end, min(main.duration, start + min(3.0, rk.clip_seconds)))
        transcription = main.transcription if t.captions.enabled and not t.narration.enabled else None
        narr_wav = None
        if t.narration.enabled:
            report("render", frac, f"Escrevendo a narração do {idx + 1}º lugar…")
            text, narr_wav, end, transcription = _make_narration(
                cfg, t, client, sources, m, None, start, end, k + 1, clips_dir, report, frac)
            if text:
                narrations.append(f"{idx + 1}º: {text}")
        if transcription is not None and t.captions.language not in ("", "auto"):
            transcription = _caption_language(t, client, cfg.text_model or cfg.model, transcription, start, end)
        report("render", frac, f"Montando o {idx + 1}º lugar ({k + 1}/{n})…")
        part = clips_dir / f"_rank_{k:02d}.mp4"
        render_clip(
            video_path=main.video, output_path=part, start=start, end=end, template=t, transcription=transcription,
            narration_wav=narr_wav, narration_delay=NARRATION_DELAY,
            rank=RankState(items=names, current=idx, revealed=set(order[:k])),
            outro_text=outro_text if k == n - 1 else "", fade_audio=False,
            plan=EditPlan(speed=plan.speed, original_audio=plan.original_audio,
                          end_freeze=plan.end_freeze if k == n - 1 else 0) if plan else None,
        )
        if narr_wav:
            narr_wav.unlink(missing_ok=True)
        parts.append(part)

    report("render", 0.96, "Juntando os momentos…")
    out = clips_dir / f"ranking_top{n}_{first_start:.0f}.mp4"
    lst = clips_dir / "_rank_list.txt"
    lst.write_text("".join(f"file '{p.as_posix()}'\n" for p in parts), encoding="utf-8")
    total = sum(video_duration(p) for p in parts)
    cmd = [find_ffmpeg(), "-y", "-hide_banner", "-f", "concat", "-safe", "0", "-i", str(lst)]
    fade = f"afade=t=out:st={max(0.0, total - 0.8):.2f}:d=0.8"
    if music:
        cmd += ["-stream_loop", "-1", "-i", str(music.path), "-filter_complex",
                f"[1:a]aresample=48000,atrim=0:{total:.2f},volume={music.volume:.2f}[m];"
                f"[0:a][m]amix=inputs=2:duration=first:normalize=0,{fade}[a]",
                "-map", "0:v", "-map", "[a]"]
    else:
        cmd += ["-af", fade, "-map", "0:v", "-map", "0:a"]
    cmd += ["-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-t", f"{total:.2f}", str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
    for p in parts:
        p.unlink(missing_ok=True)
    lst.unlink(missing_ok=True)
    if r.returncode != 0:
        raise RuntimeError("ffmpeg falhou ao juntar o ranking: " + " | ".join(r.stderr.strip().splitlines()[-4:]))
    logger.info("Ranking salvo: %s", out)
    thumb = make_thumbnail(out, out.with_suffix(".jpg"), at=min(1.5, total / 2))
    listing = " · ".join(f"{i + 1}. {name}" for i, name in enumerate(names))
    return ClipInfo(file=out.name, thumbnail=thumb.name if thumb else None, start=round(first_start, 2),
                    end=round(first_start + total, 2), score=round(sum(m.score for m in moments) / n, 1),
                    reason=listing, narration=" ".join(narrations) or None)


def _caption_language(t: Template, client, model: str, tr, start: float, end: float):
    """Legenda no idioma escolhido no estilo (traduz só o trecho do clipe, se o falado for outro)."""
    from clipcraft.translate import needs_translation, translate_range

    if tr is None or not needs_translation(tr, t.captions.language):
        return tr
    return translate_range(client, model, tr, start - 1, end + 1, t.captions.language)


def _with_camera(t: Template, client, model: str, video: Path, start: float, end: float) -> Template:
    """Cópia do estilo com a câmera achada neste trecho. Sem câmera (live IRL, só o jogo): tela cheia."""
    from clipcraft.camfinder import find_camera

    try:
        cam = find_camera(client, model, video, start, end)
    except Exception as exc:
        logger.warning("Não consegui procurar a câmera (%s); usei a região do estilo.", exc)
        return t
    tc = t.model_copy(deep=True)
    if cam is None:
        logger.info("Sem câmera de streamer neste trecho: o Short sai em tela cheia.")
        tc.layout = "fullscreen"
        tc.game_region = Region()
        if tc.captions.position == "split":
            tc.captions.position = "center"
        return tc
    tc.camera_region = cam
    return tc


def _snap_to_shots(sugs: list[ClipSuggestion], cuts: list[float], duration: float,
                   min_d: float, max_d: float) -> list[ClipSuggestion]:
    """Agrupa os achados por cena (entre cortes de câmera) e transforma cada cena num momento."""
    import bisect

    if not sugs:
        return []
    bounds = [0.0] + [c for c in cuts if 0.5 < c < duration - 0.5] + [duration]
    groups: dict[int, list[ClipSuggestion]] = {}
    for sg in sugs:
        center = (sg.start + sg.end) / 2
        k = min(max(bisect.bisect_right(bounds, center) - 1, 0), len(bounds) - 2)
        groups.setdefault(k, []).append(sg)
    out = []
    for k, g in groups.items():
        s0, s1 = bounds[k] + (0.05 if k else 0.0), bounds[k + 1]
        best = max(g, key=lambda x: x.score)
        if s1 - s0 <= max_d:
            start, end = s0, s1
        else:  # cena longa: só em volta do que a IA apontou
            start = max(s0, min(x.start for x in g) - 1.0)
            end = min(s1, max(x.end for x in g) + 1.0)
            end = min(end, start + max_d)
        if end - start < min_d:
            end = min(duration, start + min_d)
        out.append(ClipSuggestion(start=start, end=end, score=best.score, reason=""))
    logger.info("%d achado(s) viraram %d lance(s) (um por cena)", len(sugs), len(out))
    return out


def _frames_between(s: _Source, start: float, end: float, interval: float, n: int = 3) -> list[Path]:
    inside = [f for i, f in enumerate(s.frames) if start <= i * interval <= end]
    if not inside:
        return s.frames[:n]
    step = max(1, len(inside) // n)
    return inside[::step][:n]


def _make_narration(cfg, t, client, sources, m, mb, start, end, idx, clips_dir, report, base_frac):
    """Escreve (ou usa o texto fixo), gera a voz, ajusta o tamanho do clipe e alinha a legenda."""
    from clipcraft import narrator
    from clipcraft.transcriber import align_script, transcribe

    n = t.narration
    lang = narrator.voice_language(n.voice)
    seconds = end - start
    if cfg.narration_mode == "fixed" and cfg.narration_text.strip():
        text = cfg.narration_text.strip()
    else:
        frames = _frames_between(sources[0], start, end, cfg.interval, 3 if mb is None else 2)
        extra = ""
        if mb is not None:
            frames += _frames_between(sources[1], mb.start, mb.end, cfg.interval, 2)
            extra = (f"É uma COMPARAÇÃO: as primeiras imagens são de \"{t.labels.top_text}\" (em cima) e as "
                     f"últimas de \"{t.labels.bottom_text}\" (embaixo). Compare os dois.")
        text = write_narration(client, cfg.model, frames, cfg.context, seconds, n.tone, lang, extra)
    if not text:
        return None, None, end, None
    logger.info("Narração %d: %s", idx, text)

    if not narrator.is_voice_downloaded(n.voice):
        narrator.download_voice(n.voice, lambda f, msg: report("render", base_frac, msg))
    report("render", base_frac, f"Gravando a voz do clipe {idx}…")
    wav = clips_dir / f"_narr_{idx:02d}.wav"
    speed = n.speed
    length = narrator.synthesize(text, n.voice, wav, speed)

    # Cabe no clipe? Primeiro tenta esticar o clipe; se não der, acelera a voz.
    need = length + NARRATION_DELAY + 0.5
    if need > end - start:
        limit = min(sources[0].duration, start + t.max_clip_duration)
        if mb is not None:
            limit = min(limit, start + (sources[1].duration - mb.start))
        end = max(end, min(limit, start + need))
        if need > end - start:
            speed = min(1.4, speed * need / (end - start))
            length = narrator.synthesize(text, n.voice, wav, speed)

    caption = None
    if t.captions.enabled:
        heard = transcribe(wav, model_size=cfg.whisper_model, language=lang)
        caption = align_script(text, heard, offset=start + NARRATION_DELAY)
    return text, wav, end, caption
