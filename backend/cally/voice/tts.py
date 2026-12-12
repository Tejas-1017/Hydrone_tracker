"""Piper speech synthesis with interruptible playback."""

from __future__ import annotations

import logging
import queue
import re
import threading
from pathlib import Path
from typing import Callable

import numpy as np

log = logging.getLogger("cally.tts")


def speakable(text: str) -> str:
    text = re.sub(r"https?://\S+", "the link", text)
    return re.sub(r"[*_#`|]", " ", text)


class Synthesizer:
    def __init__(self, model_path: Path):
        from piper_tts import PiperVoice

        self.voice = PiperVoice.load(str(model_path))
        self.sample_rate = self.voice.config.sample_rate

    def synthesize(self, text: str, speed: float = 1.0, volume: float = 1.0):
        """Yield int16 mono chunks, one per sentence."""
        from piper_tts import SynthesisConfig

        cfg = SynthesisConfig(length_scale=1.0 / max(speed, 0.1), volume=volume)
        for chunk in self.voice.synthesize(speakable(text), syn_config=cfg):
            yield np.frombuffer(chunk.audio_int16_bytes, dtype=np.int16)


def _play(samples: np.ndarray, rate: int, stop: threading.Event) -> None:
    import sounddevice as sd

    block = rate // 10
    with sd.OutputStream(samplerate=rate, channels=1, dtype="int16") as stream:
        for start in range(0, len(samples), block):
            if stop.is_set():
                stream.abort()
                return
            stream.write(samples[start:start + block])


class Speaker:
    """One utterance at a time on its own thread; stop() interrupts immediately."""

    def __init__(self, load: Callable[[], tuple[Synthesizer, float, float]],
                 on_state: Callable[[bool], None] = lambda speaking: None,
                 play=_play):
        self._load = load  # returns (synthesizer, speed, volume)
        self._on_state = on_state
        self._play = play
        self._queue: queue.Queue = queue.Queue()
        self._stop = threading.Event()
        self._busy = threading.Event()
        self._generation = 0
        threading.Thread(target=self._run, name="speaker", daemon=True).start()

    @property
    def speaking(self) -> bool:
        return self._busy.is_set()

    def say(self, text: str, on_done: Callable[[], None] | None = None) -> None:
        self._busy.set()
        self._queue.put((self._generation, text, on_done))

    def stop(self) -> None:
        self._generation += 1
        self._stop.set()

    def _run(self) -> None:
        while True:
            generation, text, on_done = self._queue.get()
            if generation != self._generation:
                if self._queue.empty():
                    self._busy.clear()
                    self._on_state(False)
                continue
            self._stop.clear()
            self._busy.set()
            self._on_state(True)
            try:
                synth, speed, volume = self._load()
                for chunk in synth.synthesize(text, speed, volume):
                    if self._stop.is_set():
                        break
                    self._play(chunk, synth.sample_rate, self._stop)
            except Exception:
                log.exception("speech output failed")
            interrupted = generation != self._generation
            if self._queue.empty():
                self._busy.clear()
                self._on_state(False)
            if on_done and not interrupted:
                try:
                    on_done()
                except Exception:
                    log.exception("speech callback failed")
