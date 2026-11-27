"""Configuracoes do app, salvas em <data>/settings.json."""

from __future__ import annotations

import json
import os
import re
import shutil
from pathlib import Path

from pydantic import BaseModel

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def data_dir() -> Path:
    d = Path(os.getenv("CLIPCRAFT_DATA") or PROJECT_ROOT / "data")
    d.mkdir(parents=True, exist_ok=True)
    return d


class Settings(BaseModel):
    # A IA roda localmente no Ollama. base_url/api_key só existem para quem
    # quiser apontar para outro servidor compatível (avançado, via settings.json).
    api_key: str = ""
    base_url: str = ""
    vision_model: str = ""  # tag do Ollama, ex.: qwen3-vl:8b-instruct
    whisper_model: str = "base"
    whisper_language: str = ""  # vazio = detectar
    output_dir: str = ""  # vazio = <data>/output
    keep_source_video: bool = True
    # Alternativa ao login no app: ler cookies de um navegador (chrome, edge, firefox…)
    cookies_browser: str = ""
    # Modelo para ler a conversa (busca pela fala). Vazio = automático (melhor qwen3 de texto instalado)
    text_model: str = ""

    def resolved_output_dir(self) -> Path:
        p = Path(self.output_dir) if self.output_dir else data_dir() / "output"
        p.mkdir(parents=True, exist_ok=True)
        return p

    def public(self) -> dict:
        d = self.model_dump()
        key = d.pop("api_key")
        d["has_api_key"] = bool(key)
        d["api_key_hint"] = f"…{key[-4:]}" if len(key) > 8 else ""
        d["resolved_output_dir"] = str(self.resolved_output_dir())
        return d


def _path() -> Path:
    return data_dir() / "settings.json"


def load_settings() -> Settings:
    p = _path()
    if p.exists():
        try:
            s = Settings(**json.loads(p.read_text(encoding="utf-8")))
            if s.vision_model.startswith("gpt-") and not s.base_url:
                s.vision_model = ""  # sobra da versão com IA na nuvem
            if re.match(r"^https?://(localhost|127\.0\.0\.1):11434(/v1)?/?$", s.base_url.strip()):
                s.base_url = ""  # é o próprio Ollama local (sobra da tela antiga de provedores)
                s.api_key = ""
            return s
        except Exception:
            pass
    return Settings()


def save_settings(s: Settings) -> None:
    _path().write_text(s.model_dump_json(indent=2), encoding="utf-8")


def templates_dir() -> Path:
    """Templates do usuário. Copia os exemplos do projeto que ainda não foram copiados
    (um apagado pelo usuário não volta: os nomes já copiados ficam em .seeded)."""
    d = data_dir() / "templates"
    d.mkdir(parents=True, exist_ok=True)
    marker = d / ".seeded"
    seeded = set(marker.read_text(encoding="utf-8").split()) if marker.exists() else set()
    if not marker.exists():
        # exemplos da primeira versão (antes dos 3 estilos de Short)
        for old in ("square.json", "vertical_short.json"):
            (d / old).unlink(missing_ok=True)
    for f in sorted((PROJECT_ROOT / "templates").glob("*.json")):
        if f.name not in seeded:
            if not (d / f.name).exists():
                shutil.copy(f, d / f.name)
            seeded.add(f.name)
    marker.write_text(" ".join(sorted(seeded)), encoding="utf-8")
    return d
