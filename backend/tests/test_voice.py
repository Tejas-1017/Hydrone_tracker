"""Voice pipeline tests on real audio: Piper speaks, Vosk and Whisper listen.

No microphone is needed. Skipped until the speech models are downloaded.
"""

from datetime import time
from functools import lru_cache

import numpy as np
import pytest

from cally.nlu.assistant import Assistant, Reply
from cally.voice import assets
from cally.voice.pipeline import FRAME_SAMPLES, UtteranceRecorder, VoiceService, default_vad
from cally.voice.tts import Speaker, Synthesizer
from cally.voice.wake import WakeWordDetector, strip_wake_phrase

READY = all(assets.status("en_US-lessac-medium", "small.en").values())
needs_models = pytest.mark.skipif(not READY, reason="speech models not downloaded")


@pytest.fixture(scope="module")
def synth():
    return Synthesizer(assets.voice_path("en_US-lessac-medium"))


@pytest.fixture
def detector():
    spotter().reset()
    return spotter()


# Each model is large, so load it once and share it.
@lru_cache(maxsize=None)
def transcriber():
    from cally.voice.stt import Transcriber

    return Transcriber(assets.whisper_path("small.en"))


@lru_cache(maxsize=None)
def spotter(extra=(), name_only=True):
    return WakeWordDetector(assets.wake_path(), list(extra), name_only)


def pcm(synth, text, speed=1.0, lead=0.4, tail=1.8) -> bytes:
    """Synthesize and resample to the 16 kHz the microphone delivers."""
    audio = np.concatenate(list(synth.synthesize(text, speed, 1.0))).astype(np.float32)
    count = int(len(audio) * 16000 / synth.sample_rate)
    audio = np.interp(np.linspace(0, len(audio) - 1, count), np.arange(len(audio)), audio)
    silence = lambda s: np.zeros(int(16000 * s))
    return np.concatenate([silence(lead), audio, silence(tail)]).astype(np.int16).tobytes()


def frames(data: bytes):
    size = FRAME_SAMPLES * 2
    for i in range(0, len(data) - size + 1, size):
        yield data[i:i + size]


def heard_wake(detector, data) -> bool:
    detector.reset()
    return any([detector.accept(f) for f in frames(data)])


def wakes(data, extra=(), name_only=True) -> bool:
    """The whole decision as the app makes it: spotter first, transcript for doubtful cases."""
    from cally.voice.wake import starts_with_wake_phrase

    detector = spotter(tuple(extra), name_only)
    detector.reset()
    results = {detector.accept(f) for f in frames(data)}
    if "wake" in results:
        return True
    return "check" in results and starts_with_wake_phrase(
        transcriber().transcribe(data, "Hey Buddy."), list(extra), name_only)


@needs_models
@pytest.mark.parametrize("phrase,speed", [("Hey Buddy.", 1.0), ("Hey Buddy.", 1.25), ("Hey Buddy!", 0.85),
                                          ("Hey Buddy, what meetings do I have tomorrow?", 1.0),
                                          ("Buddy.", 1.0), ("Hi Buddy.", 1.0), ("Hello Buddy.", 1.0),
                                          ("Okay Buddy.", 1.0), ("Yo Buddy.", 1.0)])
def test_wake_word_detected(synth, phrase, speed):
    assert wakes(pcm(synth, phrase, speed))


@needs_models
@pytest.mark.parametrize("phrase", [
    "Hello, how are you today?",
    "My body feels really tired today.",
    "He is my buddy from school.",
    "The weather is really nice, we should go for a walk early.",
    "Please schedule the report and send it to everyone.",
    "Hey there, can you pass me the salt?",
    "Do you want some more bunny stories?",
    "They called me daily about it.",
    "Can you pass the butter please?",
])
def test_wake_word_not_triggered_by_other_speech(synth, phrase):
    assert not wakes(pcm(synth, phrase))


@needs_models
def test_speech_to_text(synth):

    stt = transcriber()
    text = stt.transcribe(pcm(synth, "Schedule a meeting with Rahul tomorrow at 3 PM.")).lower()
    for word in ("schedule", "meeting", "tomorrow", "3"):
        assert word in text, text


@needs_models
def test_full_pipeline_from_audio_to_database(db, synth):
    """wake word -> record -> transcribe -> real assistant and database (scripted model)."""
    from cally.nlu.llm import Understanding
    from cally.services import events

    class Model:
        def understand(self, text, context=""):
            return Understanding(intent="create_event", title="Dentist appointment")

    emitted, spoken = [], []

    class FakeSpeaker:
        speaking = False

        def say(self, text, on_done=None):
            spoken.append(text)

        def stop(self):
            pass

    voice = VoiceService(db, Assistant(db, llm_factory=lambda s: Model()), FakeSpeaker(), emitted.append,
                         transcriber_factory=transcriber,
                         sound=lambda kind: None, run_async=False)
    spotter().reset()
    voice._wake = spotter()
    audio = pcm(synth, "Hey Buddy, book a dentist appointment tomorrow at 5 PM. Remind me one hour before.", tail=3.0)
    for frame in frames(audio):
        voice.process_frame(frame)
        if any(m["type"] == "response" for m in emitted):
            break

    assert any(m["type"] == "wake" for m in emitted)
    transcript = next(m["text"] for m in emitted if m["type"] == "transcript")
    assert "dentist" in transcript.lower() and "buddy" not in transcript.lower(), transcript
    with db.session() as s:
        [ev] = events.list_events(s)
        assert ev.start_at == events.to_utc(__import__("datetime").date(2026, 3, 11), time(17), "Asia/Kolkata")
        assert [r.offset_minutes for r in ev.reminders] == [60]
    assert spoken and "Done" in spoken[0]


def test_recorder_stops_after_silence_and_gives_up_without_speech():
    loud, quiet = b"\x10\x27" * FRAME_SAMPLES, b"\x00\x00" * FRAME_SAMPLES
    recorder = UtteranceRecorder(1.0, lambda f: f == loud)
    assert all(recorder.add(loud) is None for _ in range(20))
    results = [recorder.add(quiet) for _ in range(40)]
    assert "done" in results[:35]
    silent = UtteranceRecorder(1.0, lambda f: False)
    assert "silent" in [silent.add(quiet) for _ in range(250)]
    assert not default_vad()(quiet)


def test_cancel_during_transcription_executes_nothing(db):
    class Recorder:
        speaking = False

        def say(self, *a):
            raise AssertionError("must stay quiet")

        def stop(self):
            pass

    class Bot:
        def handle(self, *a):
            raise AssertionError("cancelled request was executed")

        def reset(self, _):
            pass

    class Stt:
        def transcribe(self, *_):
            voice.cancel()
            return "delete everything"

    voice = VoiceService(db, Bot(), Recorder(), lambda m: None, transcriber_factory=Stt,
                         sound=lambda k: None, run_async=False)
    voice._handle_audio(b"", voice._generation)


def test_speaker_plays_and_can_be_interrupted():
    import threading

    played, started, done = [], threading.Event(), threading.Event()

    class Synth:
        sample_rate = 16000

        def synthesize(self, text, speed, volume):
            for _ in range(3):
                yield np.zeros(10, dtype=np.int16)

    def play(chunk, rate, stop):
        played.append(1)
        started.set()
        stop.wait(0.3)

    speaker = Speaker(lambda: (Synth(), 1.0, 1.0), play=play)
    speaker.say("hello", done.set)
    assert done.wait(3) and len(played) == 3
    started.clear(), done.clear(), played.clear()
    speaker.say("again", done.set)
    assert started.wait(3)
    speaker.stop()
    assert not done.wait(0.6) and len(played) == 1


@needs_models
def test_voice_output_respects_speed(synth):
    length = lambda speed: sum(len(c) for c in synth.synthesize("Your meeting has been scheduled.", speed, 1.0))
    assert length(1.5) < length(0.8)


def test_auto_gain_boosts_quiet_microphones_only():
    from cally.voice.pipeline import AutoGain

    def peak(data):
        return int(np.abs(np.frombuffer(data, dtype=np.int16).astype(int)).max())

    tone = lambda level: (np.sin(np.arange(FRAME_SAMPLES) / 5) * level).astype(np.int16).tobytes()
    assert peak(AutoGain().apply(tone(750))) > 10000  # a faint microphone
    assert AutoGain().apply(tone(20000)) == tone(20000)  # a normal one is untouched
    assert peak(AutoGain().apply(tone(10))) <= 200  # silence stays quiet


@needs_models
def test_quiet_microphone_still_wakes(synth, detector):
    from cally.voice.pipeline import AutoGain

    loud = np.frombuffer(pcm(synth, "Hey Buddy."), dtype=np.int16).astype(np.float32)
    quiet = (loud * (750 / np.abs(loud).max())).astype(np.int16).tobytes()
    gain = AutoGain()
    detector.reset()
    assert any([detector.accept(gain.apply(f)) for f in frames(quiet)])


def test_low_memory_falls_back_to_smaller_model(tmp_path):
    from cally.voice.stt import Transcriber

    (tmp_path / "base.en").mkdir()
    (tmp_path / "base.en" / "model.bin").write_bytes(b"x")

    class Limited(Transcriber):
        def _load(self, device):
            if self.model_dir.name == "small.en":
                raise RuntimeError("mkl_malloc: failed to allocate memory")
            return object()

        def _run(self, audio, hint):
            return self.model_dir.name

    assert Limited(tmp_path / "small.en").transcribe(bytes(320)) == "base.en"


@needs_models
def test_custom_phrases_and_name_only_switch(synth):
    custom = WakeWordDetector(assets.wake_path(), ["computer", "listen buddy", "hey zzqx"], name_only=False)
    assert custom.ignored == ["hey zzqx"]
    assert wakes(pcm(synth, "Computer."), ["computer"], name_only=False)
    assert heard_wake(custom, pcm(synth, "Listen, buddy."))
    assert not custom.matches("buddy") and custom.matches("hey buddy") == "wake"
    assert strip_wake_phrase("Listen buddy, what is on today", ["listen buddy"]) == "what is on today"
    assert strip_wake_phrase("Buddy dude, book lunch") == "book lunch"


@needs_models
def test_name_then_command_in_one_breath(db, synth):

    heard = []

    class Bot:
        def handle(self, text, *_):
            heard.append(text)
            return Reply("ok")

        def reset(self, _):
            pass

    class Quiet:
        speaking = False

        def say(self, *a):
            pass

        def stop(self):
            pass

    voice = VoiceService(db, Bot(), Quiet(), lambda m: None, sound=lambda k: None, run_async=False,
                         transcriber_factory=transcriber)
    spotter().reset()
    voice._wake = spotter()
    for frame in frames(pcm(synth, "Buddy, dude, what meetings do I have tomorrow?", tail=3.0)):
        voice.process_frame(frame)
    assert len(heard) == 1 and "meetings" in heard[0].lower() and "dude" not in heard[0].lower(), heard


def test_wake_phrase_is_removed_from_commands():
    assert strip_wake_phrase("Hey Buddy, move my meeting") == "move my meeting"
    assert strip_wake_phrase("Call the bank") == "Call the bank"


@pytest.mark.parametrize("model,scores,expected", [
    ("small", {"hi": 0.6, "en": 0.3}, ("hi", "translate")),
    ("small", {"en": 0.5, "hi": 0.2, "cy": 0.9}, ("en", "transcribe")),
    ("small.en", {"hi": 0.9}, ("en", "transcribe")),
])
def test_hindi_is_translated_only_by_the_multilingual_model(tmp_path, model, scores, expected):
    from cally.voice.stt import Transcriber

    used = {}

    class Model:
        def detect_language(self, audio):
            return "xx", 1.0, list(scores.items())

        def transcribe(self, audio, language, task, **_):
            used["got"] = (language, task)
            return [], None

    stt = Transcriber(tmp_path / model)
    stt._model = Model()
    stt.transcribe(bytes(320))
    assert used["got"] == expected
