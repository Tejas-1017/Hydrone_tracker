"""ORM models. All timestamps are stored as UTC."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship
from sqlalchemy.types import TypeDecorator

from . import clock


class UTCDateTime(TypeDecorator):
    """SQLite drops timezones; store naive UTC and hand back aware UTC."""

    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("naive datetime passed to the database")
        return value.astimezone(timezone.utc).replace(tzinfo=None)

    def process_result_value(self, value, dialect):
        return None if value is None else value.replace(tzinfo=timezone.utc)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120), default="")
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata")
    preferences: Mapped[dict] = mapped_column(JSON, default=dict)


class Event(Base):
    __tablename__ = "events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    start_at: Mapped[datetime] = mapped_column(UTCDateTime)
    end_at: Mapped[datetime] = mapped_column(UTCDateTime)
    participants: Mapped[list] = mapped_column(JSON, default=list)
    location: Mapped[str] = mapped_column(String(300), default="")
    meeting_link: Mapped[str] = mapped_column(String(500), default="")
    status: Mapped[str] = mapped_column(String(20), default="scheduled")
    client_key: Mapped[str | None] = mapped_column(String(80), unique=True, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=clock.now_utc)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=clock.now_utc)

    reminders: Mapped[list["Reminder"]] = relationship(
        back_populates="event",
        cascade="all, delete-orphan",
        order_by="Reminder.offset_minutes.desc()",
        lazy="selectin",
    )

    __table_args__ = (
        Index("ix_events_start_at", "start_at"),
        Index("ix_events_status", "status"),
    )


class Reminder(Base):
    __tablename__ = "reminders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"))
    offset_minutes: Mapped[int] = mapped_column(Integer)
    remind_at: Mapped[datetime] = mapped_column(UTCDateTime)
    # pending -> delivering -> delivered | missed ; skipped = already in the past when set
    status: Mapped[str] = mapped_column(String(20), default="pending")
    claimed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    delivered_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    acknowledged: Mapped[bool] = mapped_column(Boolean, default=False)

    event: Mapped[Event] = relationship(back_populates="reminders", lazy="joined")

    __table_args__ = (
        UniqueConstraint("event_id", "offset_minutes", name="uq_reminder_event_offset"),
        Index("ix_reminders_due", "status", "remind_at"),
    )


class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[str] = mapped_column(String(64), index=True)
    user_message: Mapped[str] = mapped_column(Text)
    assistant_response: Mapped[str] = mapped_column(Text)
    timestamp: Mapped[datetime] = mapped_column(UTCDateTime, default=clock.now_utc, index=True)
    input_method: Mapped[str] = mapped_column(String(10), default="text")


class Setting(Base):
    __tablename__ = "settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    wake_word_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    microphone_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    voice_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    review_transcript: Mapped[bool] = mapped_column(Boolean, default=False)
    wake_on_name: Mapped[bool] = mapped_column(Boolean, default=True)
    wake_phrases: Mapped[str] = mapped_column(String(300), default="")
    speech_speed: Mapped[float] = mapped_column(Float, default=1.0)
    speech_volume: Mapped[float] = mapped_column(Float, default=0.9)
    voice_name: Mapped[str] = mapped_column(String(80), default="en_US-lessac-medium")
    input_device: Mapped[str] = mapped_column(String(200), default="")
    silence_timeout: Mapped[float] = mapped_column(Float, default=1.3)
    default_reminder: Mapped[int] = mapped_column(Integer, default=15)
    default_event_duration: Mapped[int] = mapped_column(Integer, default=60)
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata")
    theme: Mapped[str] = mapped_column(String(10), default="dark")
    llm_provider: Mapped[str] = mapped_column(String(30), default="ollama")
    llm_base_url: Mapped[str] = mapped_column(String(300), default="http://127.0.0.1:11434")
    llm_model: Mapped[str] = mapped_column(String(100), default="llama3.2:3b")
    stt_model: Mapped[str] = mapped_column(String(40), default="small.en")
    stt_device: Mapped[str] = mapped_column(String(10), default="cpu")
