"""Microphone -> wake word -> utterance capture -> transcription -> assistant -> speech.

Audio is handled in this process, so the wake word works while the window is hidden
in the tray. It does not work once Buddy has been quit.
"""

from __future__ import annotations

import collections
import logging
import queue
import threading
import time
from typing import Callable

import numpy as np

from ..db import Database, get_settings
from ..models import Event
from . import assets
from .wake import SAMPLE_RATE, WakeWordDetector, parse_phrases, starts_with_wake_phrase, strip_wake_phrase

log = logging.getLogger("cally.voice")

FRAME_MS = 30
FRAME_SAMPLES = SAMPLE_RATE * FRAME_MS // 1000
NO_SPEECH_TIMEOUT = 7.0
MAX_UTTERANCE = 30.0


def chime(kind: str) -> None:
    """Short earcon; failure is irrelevant."""
    try:
        import sounddevice as sd

        freqs = {"wake": (660, 990), "done": (880, 590), "reminder": (784, 988, 1175)}[kind]
        rate = 22050
        t = np.linspace(0, 0.09, int(rate * 0.09), False)
        envelope = np.minimum(1, np.minimum(t, t[::-1]) * 100)
        tone = np.concatenate([np.sin(2 * np.pi * f * t) * envelope for f in freqs])
        sd.play((tone * 0.25).astype(np.float32), rate)
        if kind == "reminder":
            sd.wait()
    except Exception as exc:
        log.debug("chime unavailable: %s", exc)


class AutoGain:
    """Boosts quiet microphones so speech reaches the level the recognisers expect.

    Follows the recent peak level: it backs off instantly for loud sound and recovers
    over a few seconds. The floor caps the boost so silence is not blown up into noise.
    """

    TARGET = 12000.0
    FLOOR = 600.0  # at most x20
    DECAY = 0.995  # per 30 ms frame

    def __init__(self):
        self.envelope = self.FLOOR

    def apply(self, frame: bytes) -> bytes:
        samples = np.frombuffer(frame, dtype=np.int16).astype(np.float32)
        if not samples.size:
            return frame
        self.envelope = max(float(np.abs(samples).max()), self.envelope * self.DECAY, self.FLOOR)
        gain = self.TARGET / self.envelope
        if gain <= 1.0:
            return frame
        return np.clip(samples * gain, -32768, 32767).astype(np.int16).tobytes()


class UtteranceRecorder:
    """Collects frames until the speaker pauses for `silence` seconds."""

    def __init__(self, silence: float, is_speech: Callable[[bytes], bool]):
        self.silence = silence
        self.is_speech = is_speech
        self.frames: list[bytes] = []
        self.elapsed = 0.0
        self.quiet = 0.0
        self.voiced = 0.0

    def add(self, frame: bytes) -> str | None:
        """None to keep listening, "done" or "silent" when finished."""
        step = len(frame) / 2 / SAMPLE_RATE
        self.frames.append(frame)
        self.elapsed += step
        if self.is_speech(frame):
            self.voiced += step
            self.quiet = 0.0
        else:
            self.quiet += step
        if self.voiced >= 0.25 and self.quiet >= self.silence:
            return "done"
        if self.voiced < 0.25 and self.elapsed >= NO_SPEECH_TIMEOUT:
            return "silent"
        if self.elapsed >= MAX_UTTERANCE:
            return "done"
        return None

    @property
    def audio(self) -> bytes:
        return b"".join(self.frames)


def default_vad() -> Callable[[bytes], bool]:
    import webrtcvad

    vad = webrtcvad.Vad(2)

    def is_speech(frame: bytes) -> bool:
        samples = np.frombuffer(frame, dtype=np.int16).astype(np.float32)
        # The energy gate stops keyboard noise and hiss from holding the microphone open.
        return vad.is_speech(frame, SAMPLE_RATE) and float(np.sqrt(np.mean(samples ** 2))) > 120

    return is_speech


class VoiceService:
    def __init__(self, db: Database, assistant, speaker, emit: Callable[[dict], None], *,
                 wake_factory=None, transcriber_factory=None, vad_factory=default_vad,
                 sound=chime, run_async=True):
        self.db = db
        self.assistant = assistant
        self.speaker = speaker
        self.emit = emit
        self.sound = sound
        self.run_async = run_async
        self._wake_factory = wake_factory or (lambda: WakeWordDetector(
            assets.wake_path(), parse_phrases(self.config["wake_phrases"]), self.config["wake_on_name"]))
        self._transcriber_factory = transcriber_factory
        self._vad_factory = vad_factory
        self._gain = AutoGain()
        self._wake = None
        self._transcriber = None
        self._transcriber_key = None
        self._recorder: UtteranceRecorder | None = None
        self._preroll: collections.deque = collections.deque(maxlen=int(2000 / FRAME_MS))
        self._check: UtteranceRecorder | None = None  # possible wake, not yet confirmed
        self._state = "idle"  # idle | listening | processing
        self._generation = 0
        self._frames: queue.Queue = queue.Queue(maxsize=400)
        self._stream = None
        self._stop = threading.Event()
        self._reload = threading.Event()
        self._manual = threading.Event()
        self._lock = threading.RLock()
        self._last_level = 0.0
        self._last_frame = 0.0
        self.mic_error: str | None = None
        self.wake_error: str | None = None
        self.session_id = "voice"
        self.config = self._read_config()

    # ------------------------------------------------------------- settings
    def _read_config(self) -> dict:
        with self.db.session() as s:
            st = get_settings(s)
            return {k: getattr(st, k) for k in (
                "wake_word_enabled", "microphone_enabled", "voice_enabled", "review_transcript",
                "silence_timeout", "input_device", "stt_model", "stt_device", "wake_phrases", "wake_on_name")}

    def reload(self) -> None:
        before = (self.config["wake_phrases"], self.config["wake_on_name"])
        self.config = self._read_config()
        if (self.config["wake_phrases"], self.config["wake_on_name"]) != before:
            self._wake = None  # rebuilt with the new phrases by the microphone thread
        if not self.config["microphone_enabled"]:
            self.cancel()
        self._reload.set()
        self.publish_state()

    @property
    def state(self) -> str:
        return "speaking" if self.speaker.speaking and self._state == "idle" else self._state

    def snapshot(self) -> dict:
        return {
            "type": "voice_state",
            "state": self.state,
            "microphone_enabled": self.config["microphone_enabled"],
            "wake_active": bool(self.config["microphone_enabled"] and self.config["wake_word_enabled"]
                                and self._stream is not None and self._wake is not None),
            "mic_error": self.mic_error,
            "wake_error": self.wake_error,
        }

    def publish_state(self) -> None:
        self.emit(self.snapshot())

    # ------------------------------------------------------------- controls
    def listen(self) -> None:
        """Start capturing a command (wake word, microphone button or follow-up)."""
        if not self.config["microphone_enabled"]:
            self.emit({"type": "error", "message": "The microphone is turned off."})
            return
        self.speaker.stop()
        with self._lock:
            self._generation += 1
            self._check = None
            self._recorder = UtteranceRecorder(self.config["silence_timeout"], self._vad_factory())
            self._state = "listening"
        self._manual.set()
        self.publish_state()

    def cancel(self) -> None:
        with self._lock:
            self._generation += 1
            self._recorder = self._check = None
            self._state = "idle"
        self._manual.clear()
        self.speaker.stop()
        self.assistant.reset(self.session_id)
        self.publish_state()

    def speak_response(self, text: str, expects_reply: bool) -> None:
        follow_up = (lambda: self.listen()) if expects_reply and self.config["microphone_enabled"] else None
        if self.config["voice_enabled"]:
            def done():
                self._drain()  # don't transcribe our own voice
                if follow_up:
                    follow_up()
            self.speaker.say(text, done)
        elif follow_up:
            follow_up()

    # ---------------------------------------------------------------- audio
    def process_frame(self, frame: bytes) -> None:
        frame = self._gain.apply(frame)
        with self._lock:
            state, recorder = self._state, self._recorder
        if state == "listening" and recorder is not None:
            self._level(frame)
            outcome = recorder.add(frame)
            if outcome:
                self._finish(recorder, outcome)
            return
        self._preroll.append(frame)
        if state != "idle" or not self.config["wake_word_enabled"]:
            self._check = None
            return
        check = self._check
        if check is not None:
            self._continue_check(check, frame)
        if self._wake is None:
            return
        result = self._wake.accept(frame)
        if result == "wake":
            log.info("wake word detected")
            preroll = list(self._preroll)[-int(600 / FRAME_MS):]
            self.emit({"type": "wake"})
            self.sound("wake")
            self.listen()
            # Keep the tail so "Hey Buddy, schedule..." in one breath is not clipped.
            with self._lock:
                if self._recorder is not None:
                    self._recorder.frames.extend(preroll)
            self._preroll.clear()
        elif result == "check" and self._check is None and not self.speaker.speaking:
            self._check = UtteranceRecorder(self.config["silence_timeout"], self._vad_factory())
            for earlier in self._preroll:
                self._check.add(earlier)

    def _continue_check(self, check: UtteranceRecorder, frame: bytes) -> None:
        """Record silently until the speaker pauses, then confirm with the accurate recogniser."""
        outcome = check.add(frame)
        if not outcome:
            return
        self._check = None
        if outcome != "done":
            return
        if self.run_async:
            threading.Thread(target=self._confirm_wake, args=(check.audio, self._generation), daemon=True).start()
        else:
            self._confirm_wake(check.audio, self._generation)

    def _confirm_wake(self, audio: bytes, generation: int) -> None:
        extra = parse_phrases(self.config["wake_phrases"])
        try:
            text = self._stt().transcribe(audio, self._hint())
        except Exception:
            log.exception("could not confirm the wake word")
            return
        if generation != self._generation or not starts_with_wake_phrase(text, extra, self.config["wake_on_name"]):
            return  # ordinary conversation: discard it without a trace
        log.info("wake word confirmed from the transcript")
        self.emit({"type": "wake"})
        command = strip_wake_phrase(text, extra)
        if not command:
            self.sound("wake")
            self.listen()
            return
        with self._lock:
            self._generation += 1
            self._state = "processing"
            generation = self._generation
        self.publish_state()
        self._respond(command, generation)

    def _level(self, frame: bytes) -> None:
        now = time.monotonic()
        if now - self._last_level < 0.08:
            return
        self._last_level = now
        samples = np.frombuffer(frame, dtype=np.int16).astype(np.float32)
        self.emit({"type": "level", "value": round(min(1.0, float(np.sqrt(np.mean(samples ** 2))) / 4000), 3)})

    def _finish(self, recorder: UtteranceRecorder, outcome: str) -> None:
        with self._lock:
            if self._recorder is not recorder:
                return
            self._recorder = None
            self._state = "idle" if outcome == "silent" else "processing"
            generation = self._generation
        self._manual.clear()
        if outcome == "silent":
            self.sound("done")
            self.assistant.reset(self.session_id)
            self.emit({"type": "notice", "message": "I didn't hear anything."})
            self.publish_state()
            return
        self.publish_state()
        audio = recorder.audio
        if self.run_async:
            threading.Thread(target=self._handle_audio, args=(audio, generation), daemon=True).start()
        else:
            self._handle_audio(audio, generation)

    def _stt(self):
        key = (self.config["stt_model"], self.config["stt_device"])
        if self._transcriber is None or key != self._transcriber_key:
            if self._transcriber_factory:
                self._transcriber = self._transcriber_factory()
            else:
                from .stt import Transcriber

                self._transcriber = Transcriber(assets.whisper_path(key[0]), key[1])
            self._transcriber_key = key
        return self._transcriber

    def _hint(self) -> str:
        """Names from the calendar bias recognition towards them."""
        with self.db.session() as s:
            events = s.query(Event).order_by(Event.start_at.desc()).limit(30).all()
            names = {p for e in events for p in e.participants}
        return "Hey Buddy. Schedule a meeting at 3 PM and remind me. " + ", ".join(sorted(names)[:20])

    def _handle_audio(self, audio: bytes, generation: int) -> None:
        try:
            text = strip_wake_phrase(self._stt().transcribe(audio, self._hint()),
                                     parse_phrases(self.config["wake_phrases"]))
            if generation != self._generation:
                return  # cancelled while transcribing: execute nothing
            if not text:
                with self._lock:
                    self._state = "idle"
                self.emit({"type": "notice", "message": "I didn't catch that."})
                self.publish_state()
                return
            self._respond(text, generation)
        except Exception:
            self._failed()

    def _failed(self) -> None:
        log.exception("voice request failed")
        with self._lock:
            self._state = "idle"
        self.emit({"type": "error", "message": "Voice processing failed. Check that the speech models are installed."})
        self.publish_state()

    def _respond(self, text: str, generation: int) -> None:
        try:
            review = self.config["review_transcript"]
            self.emit({"type": "transcript", "text": text, "review": review})
            if review:
                with self._lock:
                    self._state = "idle"
                self.publish_state()
                return
            reply = self.assistant.handle(text, self.session_id, "voice")
            with self._lock:
                self._state = "idle"
            self.emit({"type": "response", **reply.as_dict()})
            self.publish_state()
            if generation == self._generation:
                self.speak_response(reply.text, reply.expects_reply)
        except Exception:
            self._failed()

    # ------------------------------------------------------------ mic thread
    def _drain(self) -> None:
        while not self._frames.empty():
            try:
                self._frames.get_nowait()
            except queue.Empty:
                break
        if self._wake is not None:
            self._preroll.clear()

    def _on_audio(self, indata, _frames, _time, _status) -> None:
        try:
            self._frames.put_nowait(bytes(indata))
        except queue.Full:
            pass

    def _device(self):
        import sounddevice as sd

        name = self.config["input_device"]
        if not name:
            return None
        for index, info in enumerate(sd.query_devices()):
            if info["max_input_channels"] > 0 and info["name"] == name:
                return index
        return None

    def _open(self) -> None:
        import sounddevice as sd

        try:
            self._stream = sd.RawInputStream(
                samplerate=SAMPLE_RATE, blocksize=FRAME_SAMPLES, channels=1, dtype="int16",
                device=self._device(), callback=self._on_audio)
            self._stream.start()
            self._last_frame = time.monotonic()
            self.mic_error = None
        except Exception as exc:
            self._stream = None
            self.mic_error = ("Microphone unavailable. Check Windows Settings > Privacy & security > Microphone "
                              f"(allow desktop apps). Details: {exc}")
            log.error(self.mic_error)
        self.publish_state()

    def _close(self) -> None:
        if self._stream is not None:
            try:
                self._stream.close()
            except Exception:
                log.debug("error closing microphone", exc_info=True)
            self._stream = None
            self._drain()
            self.publish_state()

    def _ensure_wake(self) -> None:
        if self._wake is None and self.config["wake_word_enabled"]:
            try:
                self._wake = self._wake_factory()
                self.wake_error = None
            except Exception as exc:
                self.wake_error = f"Wake word unavailable: {exc}. Download the speech models in Settings."
                log.error(self.wake_error)
            self.publish_state()

    def _run(self) -> None:
        retry_at = 0.0
        while not self._stop.is_set():
            try:
                if self._reload.is_set():
                    self._reload.clear()
                    self._close()
                    self.wake_error = None
                    retry_at = 0.0
                wanted = self.config["microphone_enabled"] and (
                    self.config["wake_word_enabled"] or self._manual.is_set())
                if wanted and self._stream is None and (time.monotonic() >= retry_at or self._manual.is_set()):
                    if not self.wake_error:
                        self._ensure_wake()
                    self._open()
                    retry_at = time.monotonic() + 10
                    if self._stream is None and self._manual.is_set():
                        self.cancel()
                        self.emit({"type": "error", "message": self.mic_error})
                elif not wanted and self._stream is not None:
                    self._close()
                if self._stream is None:
                    time.sleep(0.1)
                    continue
                try:
                    frame = self._frames.get(timeout=0.2)
                except queue.Empty:
                    # Streams go silent after sleep or when a headset is unplugged.
                    if time.monotonic() - self._last_frame > 5:
                        self._close()
                        retry_at = 0.0
                    continue
                self._last_frame = time.monotonic()
                self.process_frame(frame)
            except Exception:
                log.exception("microphone loop error")
                time.sleep(1)
        self._close()

    def start(self) -> None:
        self._thread = threading.Thread(target=self._run, name="microphone", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self.speaker.stop()
        if getattr(self, "_thread", None):
            self._thread.join(timeout=5)
