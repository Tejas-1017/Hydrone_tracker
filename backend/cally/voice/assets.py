"""Offline speech models: where they live and how to fetch them once."""

from __future__ import annotations

import logging
import shutil
import zipfile
from pathlib import Path
from typing import Callable

import httpx

from .. import config

log = logging.getLogger("cally.models")

WAKE_MODEL = "vosk-model-small-en-in-0.4"
WAKE_URL = f"https://alphacephei.com/vosk/models/{WAKE_MODEL}.zip"
PIPER_BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/main"
VOICES = ["en_US-lessac-medium", "en_US-amy-medium", "en_US-ryan-medium", "en_GB-alba-medium", "en_GB-alan-medium"]


def wake_path() -> Path:
    return config.models_dir() / WAKE_MODEL


def voice_path(name: str) -> Path:
    return config.models_dir() / "piper" / f"{name}.onnx"


def whisper_path(size: str) -> Path:
    return config.models_dir() / "whisper" / size


def status(voice: str, stt_model: str) -> dict:
    return {
        "wake": (wake_path() / "am").is_dir(),
        "tts": voice_path(voice).is_file() and voice_path(voice).with_suffix(".onnx.json").is_file(),
        "stt": (whisper_path(stt_model) / "model.bin").is_file(),
    }


def _download(url: str, target: Path) -> None:
    """Download to a temporary file so an interrupted transfer never looks complete."""
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_name(target.name + ".part")
    with httpx.stream("GET", url, follow_redirects=True, timeout=120) as response:
        response.raise_for_status()
        with part.open("wb") as handle:
            for chunk in response.iter_bytes(1 << 16):
                handle.write(chunk)
    part.replace(target)


def ensure(voice: str, stt_model: str, progress: Callable[[str], None] = log.info) -> None:
    have = status(voice, stt_model)
    if not have["wake"]:
        progress("Downloading wake-word model (about 40 MB)")
        archive = config.models_dir() / f"{WAKE_MODEL}.zip"
        _download(WAKE_URL, archive)
        staging = config.models_dir() / "_unpack"
        shutil.rmtree(staging, ignore_errors=True)
        with zipfile.ZipFile(archive) as zf:
            zf.extractall(staging)  # extractall strips ".." and absolute paths
        shutil.rmtree(wake_path(), ignore_errors=True)
        (staging / WAKE_MODEL).replace(wake_path())
        shutil.rmtree(staging, ignore_errors=True)
        archive.unlink()
    if not have["tts"]:
        progress(f"Downloading voice {voice} (about 60 MB)")
        locale, speaker, quality = voice.split("-", 2)
        base = f"{PIPER_BASE}/{locale.split('_')[0]}/{locale}/{speaker}/{quality}/{voice}.onnx"
        _download(base + ".json", voice_path(voice).with_suffix(".onnx.json"))
        _download(base, voice_path(voice))
    if not have["stt"]:
        progress(f"Downloading speech recognition model {stt_model}")
        from faster_whisper import download_model

        download_model(stt_model, output_dir=str(whisper_path(stt_model)))
    if not (whisper_path("base.en") / "model.bin").is_file():
        progress("Downloading the low-memory recognition model (about 150 MB)")
        from faster_whisper import download_model

        download_model("base.en", output_dir=str(whisper_path("base.en")))
    progress("Speech models are ready")
