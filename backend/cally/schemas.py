"""Request validation. The API speaks local wall-clock date/time in the configured timezone."""

from __future__ import annotations

from datetime import date as Date, time as Time
from typing import Annotated
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Offset = Annotated[int, Field(ge=0, le=60 * 24 * 60)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _check_link(value: str | None) -> str | None:
    if value and not value.lower().startswith(("http://", "https://")):
        raise ValueError("meeting link must start with http:// or https://")
    return value


class EventCreate(Strict):
    title: Title
    description: str = Field("", max_length=5000)
    date: Date
    start_time: Time
    end_time: Time | None = None
    participants: list[str] = Field(default_factory=list, max_length=50)
    location: str = Field("", max_length=300)
    meeting_link: str = Field("", max_length=500)
    reminders: list[Offset] | None = Field(None, max_length=10)
    client_key: str | None = Field(None, max_length=80)
    allow_duplicate: bool = False

    _link = field_validator("meeting_link")(_check_link)


class EventUpdate(Strict):
    title: Title | None = None
    description: str | None = Field(None, max_length=5000)
    date: Date | None = None
    start_time: Time | None = None
    end_time: Time | None = None
    participants: list[str] | None = Field(None, max_length=50)
    location: str | None = Field(None, max_length=300)
    meeting_link: str | None = Field(None, max_length=500)
    reminders: list[Offset] | None = Field(None, max_length=10)
    status: str | None = Field(None, pattern="^(scheduled|completed|cancelled)$")

    _link = field_validator("meeting_link")(_check_link)


class SettingsUpdate(Strict):
    user_name: str | None = Field(None, max_length=120)
    wake_word_enabled: bool | None = None
    microphone_enabled: bool | None = None
    voice_enabled: bool | None = None
    review_transcript: bool | None = None
    wake_on_name: bool | None = None
    wake_phrases: str | None = Field(None, max_length=300)
    speech_speed: float | None = Field(None, ge=0.5, le=2.0)
    speech_volume: float | None = Field(None, ge=0.0, le=1.0)
    voice_name: str | None = Field(None, pattern=r"^[A-Za-z0-9_\-]{3,80}$")
    input_device: str | None = Field(None, max_length=200)
    silence_timeout: float | None = Field(None, ge=0.6, le=5.0)
    default_reminder: int | None = Field(None, ge=0, le=60 * 24 * 7)
    default_event_duration: int | None = Field(None, ge=5, le=60 * 12)
    timezone: str | None = None
    theme: str | None = Field(None, pattern="^(dark|light)$")
    llm_provider: str | None = Field(None, pattern="^(ollama|openai_compatible)$")
    llm_base_url: str | None = Field(None, max_length=300, pattern=r"^https?://.+")
    llm_model: str | None = Field(None, min_length=1, max_length=100)
    stt_model: str | None = Field(None, pattern=r"^(tiny\.en|base\.en|small|small\.en|medium\.en)$")
    stt_device: str | None = Field(None, pattern="^(cpu|cuda)$")

    @field_validator("timezone")
    @classmethod
    def _tz(cls, value):
        if value is not None:
            try:
                ZoneInfo(value)
            except Exception as exc:
                raise ValueError("unknown timezone") from exc
        return value


class MessageIn(Strict):
    text: str = Field(min_length=1, max_length=2000)
    session_id: str = Field("ui", max_length=64)
    input_method: str = Field("text", pattern="^(text|voice)$")
    speak: bool = False
