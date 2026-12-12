"""Single source of "now" so tests can control time."""

from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

_override: datetime | None = None


def now_utc() -> datetime:
    return _override or datetime.now(timezone.utc)


def now_local(tz: str) -> datetime:
    return now_utc().astimezone(ZoneInfo(tz))


def set_override(value: datetime | None) -> None:
    global _override
    _override = value.astimezone(timezone.utc) if value else None
