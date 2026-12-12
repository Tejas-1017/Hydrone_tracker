"""Offline wake-phrase spotting with a grammar-restricted Vosk recognizer."""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path

log = logging.getLogger("cally.wake")

SAMPLE_RATE = 16000

# "Buddy" is an everyday word, so the spotter only starts a check and the transcript decides.
NAMES = ["buddy", "body", "bodie"]
GREETINGS = ["hey", "hi", "hello", "okay", "yo", "wake up"]
PHRASES = [f"{greeting} {name}" for greeting in GREETINGS for name in NAMES]
# Trusted without a second check, and only when they open the utterance. The spotter
# invents the other greetings out of ordinary speech ("walk early" -> "yo buddy").
INSTANT = [f"{greeting} buddy" for greeting in ("hey", "hi", "okay")]
# Competing phrases give other speech somewhere to go besides the wake word.
DECOYS = ["hey", "hello", "hi", "okay", "call", "called", "calling", "hey there", "hey all",
          "bud", "bunny", "body of", "my body", "the body", "your body", "my buddy", "he is my buddy",
          "is my buddy", "he is", "this body", "whole body", "daily", "early", "ready", "really", "carry", "only", "[unk]"]

WAKE_PREFIX = re.compile(
    r"^\W*(?:(?:hey|hi|hay|hello|ok|okay|yo|a|he|wake up)[\s,]+)?"
    r"(?:buddy|buddie|buddi|buddhi|bhaddi|bodie)\b"
    r"(?:[\s,]+(?:dude|bro|boss|yaar)\b)?[\s,.!?:-]*",
    re.IGNORECASE,
)


def parse_phrases(text: str) -> list[str]:
    """Comma-separated phrases typed in Settings."""
    found = (" ".join(re.findall(r"[a-z']+", part.lower())) for part in text.split(","))
    return list(dict.fromkeys(p for p in found if p))


def starts_with_wake_phrase(text: str, extra: list[str] = (), name_only: bool = True) -> bool:
    """Confirms a "check" result against the accurate transcript."""
    if name_only and WAKE_PREFIX.match(text):
        return True
    return any(re.match(r"^\W*" + r"[\s,]+".join(map(re.escape, p.split())) + r"\b", text, re.IGNORECASE) for p in extra)


def strip_wake_phrase(text: str, extra: list[str] = ()) -> str:
    for phrase in sorted(extra, key=len, reverse=True):
        pattern = r"^\W*" + r"[\s,]+".join(map(re.escape, phrase.split())) + r"\b[\s,.!?:-]*"
        text, hit = re.subn(pattern, "", text, count=1, flags=re.IGNORECASE)
        if hit:
            return text.strip()
    return WAKE_PREFIX.sub("", text).strip()


class WakeWordDetector:
    def __init__(self, model_dir: Path, extra: list[str] = (), name_only: bool = True):
        from vosk import KaldiRecognizer, Model, SetLogLevel

        SetLogLevel(-1)
        self._model = Model(str(model_dir))
        # Vosk silently drops unknown words, which would turn "hey zorbo" into just "hey".
        usable = [p for p in extra if all(self._model.vosk_model_find_word(w) >= 0 for w in p.split())]
        self.ignored = [p for p in extra if p not in usable]
        if self.ignored:
            log.warning("wake phrases with unknown words were ignored: %s", ", ".join(self.ignored))
        # Custom phrases of two or more words may appear anywhere; single words must open the utterance.
        self.anywhere = [p for p in usable if " " in p]
        self.leading = (NAMES if name_only else []) + [p for p in usable if " " not in p]
        grammar = list(dict.fromkeys(PHRASES + self.anywhere + self.leading + NAMES + DECOYS))
        self._factory = lambda: KaldiRecognizer(self._model, SAMPLE_RATE, json.dumps(grammar))
        self._rec = self._factory()

    def reset(self) -> None:
        self._rec = self._factory()

    def matches(self, heard: str) -> str | None:
        """"wake" for a clear phrase, "check" for anything too easy to mishear."""
        padded = f" {heard} "
        if any(padded.startswith(f" {p} ") for p in INSTANT) or any(f" {p} " in padded for p in self.anywhere):
            return "wake"
        if any(f" {p} " in padded for p in PHRASES) or heard and heard.split()[0] in self.leading:
            return "check"
        return None

    def accept(self, frame: bytes) -> str | None:
        """Feed 16 kHz mono int16 audio. See matches()."""
        if self._rec.AcceptWaveform(frame):
            heard = json.loads(self._rec.Result()).get("text", "")
        else:
            heard = json.loads(self._rec.PartialResult()).get("partial", "")
        result = self.matches(heard)
        if result:
            self.reset()
        return result
