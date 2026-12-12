"""Paths, environment configuration and logging."""

from __future__ import annotations

import logging
import os
import secrets
import sys
from logging.handlers import RotatingFileHandler
from pathlib import Path

HOST = "127.0.0.1"
DEFAULT_PORT = 8765


def data_dir() -> Path:
    base = os.environ.get("CALLY_DATA_DIR")
    path = Path(base) if base else Path(os.environ.get("APPDATA", Path.home())) / "CALLY"
    path.mkdir(parents=True, exist_ok=True)
    return path


def models_dir() -> Path:
    base = os.environ.get("CALLY_MODELS_DIR")
    path = Path(base) if base else data_dir() / "models"
    path.mkdir(parents=True, exist_ok=True)
    return path


def resource_dir() -> Path:
    """Folder holding bundled read-only files (migrations, built UI)."""
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    return Path(__file__).resolve().parent.parent


def load_env() -> None:
    """Minimal .env loader. Real environment variables win."""
    for env_file in (data_dir() / ".env", resource_dir().parent / ".env"):
        if not env_file.is_file():
            continue
        for line in env_file.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            value = value.strip().strip('"').strip("'")
            if value:
                os.environ.setdefault(key.strip(), value)


def api_token() -> str:
    token = os.environ.get("CALLY_TOKEN")
    if token:
        return token
    token_file = data_dir() / "api_token"
    if token_file.is_file():
        existing = token_file.read_text(encoding="utf-8").strip()
        if existing:
            return existing
    token = secrets.token_urlsafe(32)
    token_file.write_text(token, encoding="utf-8")
    return token


def setup_logging(name: str = "cally") -> None:
    log_dir = data_dir() / "logs"
    log_dir.mkdir(exist_ok=True)
    handlers: list[logging.Handler] = [
        RotatingFileHandler(log_dir / f"{name}.log", maxBytes=2_000_000, backupCount=3, encoding="utf-8")
    ]
    if sys.stderr is not None:  # None in a windowless build
        handlers.append(logging.StreamHandler())
    logging.basicConfig(
        level=os.environ.get("CALLY_LOG_LEVEL", "INFO"),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        handlers=handlers,
        force=True,
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)
