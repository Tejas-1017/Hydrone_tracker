"""Local speech-to-text with faster-whisper. Audio stays in memory and is never saved."""

from __future__ import annotations

import logging
import os
import threading
from pathlib import Path

import numpy as np

log = logging.getLogger("cally.stt")


class Transcriber:
    def __init__(self, model_dir: Path, device: str = "cpu"):
        self.model_dir = model_dir
        self.device = device
        self._model = None
        self._lock = threading.Lock()

    def _load(self, device: str):
        from faster_whisper import WhisperModel

        compute = "int8_float16" if device == "cuda" else "int8"
        threads = min(4, os.cpu_count() or 4)  # more threads mostly cost memory
        return WhisperModel(str(self.model_dir), device=device, compute_type=compute, cpu_threads=threads)

    def _ensure(self) -> None:
        with self._lock:
            if self._model is None:
                try:
                    self._model = self._load(self.device)
                except Exception:
                    if self.device == "cpu":
                        raise
                    log.exception("GPU unavailable, using CPU for speech recognition")
                    self.device, self._model = "cpu", self._load("cpu")

    def _run(self, audio: np.ndarray, hint: str) -> str:
        language, task = "en", "transcribe"
        if not self.model_dir.name.endswith(".en") and self._heard_hindi(audio):
            # Hindi and Hinglish come out as English, which the calendar commands understand.
            language, task = "hi", "translate"
        segments, _info = self._model.transcribe(
            audio, language=language, task=task, beam_size=3, vad_filter=True, condition_on_previous_text=False,
            initial_prompt=hint or None,
        )
        return " ".join(s.text.strip() for s in segments).strip()

    def _heard_hindi(self, audio: np.ndarray) -> bool:
        """Choose between English and Hindi only: accents are easily mistaken for other languages."""
        _language, _probability, scores = self._model.detect_language(audio)
        scores = dict(scores)
        return scores.get("hi", 0) + scores.get("ur", 0) > scores.get("en", 0)

    def _use_smaller_model(self, error: Exception) -> bool:
        """When memory runs out, a rougher transcript beats none."""
        smaller = self.model_dir.parent / "base.en"
        if "alloc" not in str(error).lower() or self.model_dir.name in ("base.en", "tiny.en"):
            return False
        if not (smaller / "model.bin").is_file():
            return False
        log.warning("not enough memory for %s, switching to base.en", self.model_dir.name)
        self.model_dir, self.device, self._model = smaller, "cpu", None
        return True

    def transcribe(self, pcm: bytes, hint: str = "") -> str:
        """`pcm` is 16 kHz mono int16."""
        try:
            return self._transcribe(pcm, hint)
        except RuntimeError as exc:
            if not self._use_smaller_model(exc):
                raise
            return self._transcribe(pcm, hint)

    def load(self) -> None:
        try:
            self._ensure()
        except RuntimeError as exc:
            if not self._use_smaller_model(exc):
                raise
            self._ensure()

    def _transcribe(self, pcm: bytes, hint: str) -> str:
        self._ensure()
        audio = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0
        with self._lock:
            try:
                return self._run(audio, hint)
            except Exception:
                if self.device == "cpu":
                    raise
                # CUDA DLL problems only surface at inference time.
                log.exception("GPU inference failed, using CPU")
                self.device, self._model = "cpu", self._load("cpu")
                return self._run(audio, hint)
