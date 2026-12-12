"""Records a few seconds and reports what CALLY can hear. Nothing is saved except a text report."""

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from cally import config  # first: applies the memory settings before numpy loads

import numpy as np
import sounddevice as sd

from cally.voice import assets
from cally.voice.pipeline import FRAME_SAMPLES, AutoGain, default_vad
from cally.voice.wake import WakeWordDetector

report: list[str] = []


def say(line: str) -> None:
    print(line, flush=True)
    report.append(line)


def record(seconds: int) -> np.ndarray:
    audio = sd.rec(16000 * seconds, samplerate=16000, channels=1, dtype="int16")
    sd.wait()
    return audio[:, 0]


def analyse(label: str, audio: np.ndarray) -> None:
    frames = [audio[i:i + FRAME_SAMPLES] for i in range(0, len(audio) - FRAME_SAMPLES + 1, FRAME_SAMPLES)]
    loud = np.array([np.sqrt(np.mean(f.astype(float) ** 2)) for f in frames])
    vad = default_vad()
    speech = sum(vad(f.tobytes()) for f in frames) * 0.03
    detector = WakeWordDetector(assets.wake_path())
    woke = any([detector.accept(f.tobytes()) for f in frames])
    say(f"{label}: typical={np.median(loud):.0f} loudest={loud.max():.0f} peak={np.abs(audio.astype(int)).max()} "
        f"speech detected={speech:.1f}s wake word={'YES' if woke else 'no'}")


say(f"Microphone: {sd.query_devices(kind='input')['name']}")
input("\nPress Enter, then stay quiet for 3 seconds...")
analyse("quiet", record(3))
input('\nPress Enter, then say clearly: "Hey Buddy, what meetings do I have tomorrow?"')
time.sleep(0.2)
print("Recording for 7 seconds...", flush=True)
voice = record(7)
analyse("voice", voice)

gain = AutoGain()
voice = np.frombuffer(b"".join(gain.apply(voice[i:i + FRAME_SAMPLES].tobytes())
                               for i in range(0, len(voice), FRAME_SAMPLES)), dtype=np.int16)
analyse("voice with CALLY's auto gain", voice)

# What the wake-word model hears when not limited to its phrase list (text only).
from vosk import KaldiRecognizer, Model, SetLogLevel

SetLogLevel(-1)
free = KaldiRecognizer(Model(str(assets.wake_path())), 16000)
free.AcceptWaveform(voice.tobytes())
say(f"wake model heard: {free.FinalResult()}")

try:
    from cally.voice.stt import Transcriber

    say(f'heard: "{Transcriber(assets.whisper_path("small.en")).transcribe(voice.tobytes())}"')
except Exception as exc:
    say(f"speech recognition failed: {exc}")

out = config.data_dir() / "mic_test.txt"
out.write_text("\n".join(report), encoding="utf-8")
print(f"\nDone. Report saved to {out}")
