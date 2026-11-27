"""Configuracoes do app, salvas em <data>/settings.json."""

from __future__ import annotations

import json
import os
import shutil
from pathlib import Path

from pydantic import BaseModel

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def data_dir() -> Path:
    d = Path(os.getenv("CLIPCRAFT_DATA") or PROJECT_ROOT / "data")
    d.mkdir(parents=True, exist_ok=True)
    return d


class Settings(BaseModel):
    api_key: str = ""
    base_url: str = ""
    vision_model: str = "gpt-4o-mini"
    whisper_model: str = "base"
    whisper_language: str = ""  # vazio = detectar
    output_dir: str = ""  # vazio = <data>/output
    keep_source_video: bool = True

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
            return Settings(**json.loads(p.read_text(encoding="utf-8")))
        except Exception:
            pass
    # Primeira execucao: aproveita o .env, se houver
    return Settings(
        api_key=os.getenv("OPENAI_API_KEY", "") if os.getenv("OPENAI_API_KEY") != "sua-chave-aqui" else "",
        base_url=os.getenv("OPENAI_BASE_URL", ""),
        vision_model=os.getenv("VISION_MODEL", "gpt-4o-mini"),
    )


def save_settings(s: Settings) -> None:
    _path().write_text(s.model_dump_json(indent=2), encoding="utf-8")


def templates_dir() -> Path:
    """Templates do usuario. Na primeira vez copia os exemplos do projeto."""
    d = data_dir() / "templates"
    if not d.exists():
        d.mkdir(parents=True)
        for f in (PROJECT_ROOT / "templates").glob("*.json"):
            shutil.copy(f, d / f.name)
    return d
