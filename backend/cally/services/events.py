"""Calendar operations. The UI and the assistant both go through here."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import clock
from ..db import get_settings
from ..models import Event, Reminder
from ..schemas import EventCreate, EventUpdate


class EventError(Exception):
    pass


class NotFound(EventError):
    pass


class DuplicateEvent(EventError):
    def __init__(self, existing: Event):
        super().__init__("An event with the same title and start time already exists.")
        self.existing = existing


def to_utc(day: date, at: time, tz: str) -> datetime:
    return datetime.combine(day, at.replace(tzinfo=None), ZoneInfo(tz)).astimezone(timezone.utc)


def _clean_participants(names: list[str]) -> list[str]:
    seen: dict[str, str] = {}
    for name in names:
        name = " ".join(str(name).split())[:100]
        if name:
            seen.setdefault(name.lower(), name)
    return list(seen.values())


def set_reminders(s: Session, ev: Event, offsets: list[int], *, reset: bool) -> list[int]:
    """Make the event's reminders match `offsets`.

    `reset` re-arms reminders that were already delivered (used when the time moves).
    Returns the offsets that could not be armed because their time has passed.
    """
    now = clock.now_utc()
    wanted = sorted(set(offsets), reverse=True)
    current = {r.offset_minutes: r for r in ev.reminders}
    for offset, reminder in current.items():
        if offset not in wanted:
            ev.reminders.remove(reminder)
    skipped: list[int] = []
    for offset in wanted:
        remind_at = ev.start_at - timedelta(minutes=offset)
        reminder = current.get(offset)
        if reminder is None:
            reminder = Reminder(offset_minutes=offset, remind_at=remind_at)
            ev.reminders.append(reminder)
        elif not reset and reminder.remind_at == remind_at:
            continue
        reminder.remind_at = remind_at
        # "At start time" (offset 0) set within the last minute still fires.
        past = remind_at < now - timedelta(minutes=1)
        reminder.status = "skipped" if past else "pending"
        reminder.claimed_at = None
        reminder.delivered_at = None
        reminder.attempts = 0
        reminder.acknowledged = False
        if past:
            skipped.append(offset)
    s.flush()
    return skipped


def create_event(s: Session, data: EventCreate) -> tuple[Event, list[int], bool]:
    """Returns (event, skipped_reminder_offsets, created). Retries with a client_key are no-ops."""
    settings = get_settings(s)
    if data.client_key:
        existing = s.scalar(select(Event).where(Event.client_key == data.client_key))
        if existing:
            return existing, [], False

    start = to_utc(data.date, data.start_time, settings.timezone)
    if data.end_time is None:
        end = start + timedelta(minutes=settings.default_event_duration)
    else:
        end = to_utc(data.date, data.end_time, settings.timezone)
        if end <= start:  # crosses midnight
            end += timedelta(days=1)

    if not data.allow_duplicate:
        for other in s.scalars(select(Event).where(Event.start_at == start, Event.status != "cancelled")):
            if other.title.casefold() == data.title.casefold():
                raise DuplicateEvent(other)

    ev = Event(
        title=data.title,
        description=data.description.strip(),
        start_at=start,
        end_at=end,
        participants=_clean_participants(data.participants),
        location=data.location.strip(),
        meeting_link=data.meeting_link.strip(),
        status="completed" if end <= clock.now_utc() else "scheduled",
        client_key=data.client_key,
        created_at=clock.now_utc(),
        updated_at=clock.now_utc(),
    )
    s.add(ev)
    s.flush()
    offsets = data.reminders
    if offsets is None:
        offsets = [settings.default_reminder]
    skipped = set_reminders(s, ev, offsets, reset=True)
    return ev, skipped, True


def get_event(s: Session, event_id: int) -> Event:
    ev = s.get(Event, event_id)
    if ev is None:
        raise NotFound("That event no longer exists.")
    return ev


def update_event(s: Session, event_id: int, data: EventUpdate) -> tuple[Event, list[int]]:
    settings = get_settings(s)
    tz = ZoneInfo(settings.timezone)
    ev = get_event(s, event_id)
    fields = data.model_dump(exclude_unset=True)

    for name in ("title", "description", "location", "meeting_link"):
        if fields.get(name) is not None:
            setattr(ev, name, fields[name].strip())
    if fields.get("participants") is not None:
        ev.participants = _clean_participants(fields["participants"])

    old_start = ev.start_at
    local_start = ev.start_at.astimezone(tz)
    duration = ev.end_at - ev.start_at
    if data.date or data.start_time:
        ev.start_at = to_utc(data.date or local_start.date(), data.start_time or local_start.time(), settings.timezone)
        ev.end_at = ev.start_at + duration
    if data.end_time:
        end = to_utc(ev.start_at.astimezone(tz).date(), data.end_time, settings.timezone)
        if end <= ev.start_at:
            end += timedelta(days=1)
        ev.end_at = end

    moved = ev.start_at != old_start
    if data.status:
        ev.status = data.status
    elif moved or data.end_time:
        ev.status = "completed" if ev.end_at <= clock.now_utc() else "scheduled"

    skipped: list[int] = []
    if data.reminders is not None or moved:
        offsets = data.reminders if data.reminders is not None else [r.offset_minutes for r in ev.reminders]
        skipped = set_reminders(s, ev, offsets, reset=moved)

    ev.updated_at = clock.now_utc()
    s.flush()
    return ev, skipped


def delete_event(s: Session, event_id: int) -> None:
    s.delete(get_event(s, event_id))  # reminders cascade
    s.flush()


def list_events(
    s: Session,
    *,
    start: datetime | None = None,
    end: datetime | None = None,
    status: str | None = None,
    q: str | None = None,
    participant: str | None = None,
    limit: int = 1000,
) -> list[Event]:
    refresh_statuses(s)
    stmt = select(Event).order_by(Event.start_at)
    if start:
        stmt = stmt.where(Event.end_at > start)
    if end:
        stmt = stmt.where(Event.start_at < end)
    if status:
        stmt = stmt.where(Event.status == status)
    events = list(s.scalars(stmt))
    if q:
        needle = q.casefold()
        events = [
            e for e in events
            if needle in " ".join([e.title, e.description, e.location, *e.participants]).casefold()
        ]
    if participant:
        needle = participant.casefold()
        events = [e for e in events if any(needle in p.casefold() for p in e.participants)]
    return events[:limit]


def refresh_statuses(s: Session) -> int:
    now = clock.now_utc()
    done = list(s.scalars(select(Event).where(Event.status == "scheduled", Event.end_at <= now)))
    for ev in done:
        ev.status = "completed"
    if done:
        s.flush()
    return len(done)


def serialize_reminder(r: Reminder, tz: str) -> dict:
    return {
        "id": r.id,
        "event_id": r.event_id,
        "offset_minutes": r.offset_minutes,
        "remind_at": r.remind_at.astimezone(ZoneInfo(tz)).isoformat(),
        "status": r.status,
        "delivered_at": r.delivered_at.astimezone(ZoneInfo(tz)).isoformat() if r.delivered_at else None,
        "acknowledged": r.acknowledged,
    }


def serialize(ev: Event, tz: str) -> dict:
    zone = ZoneInfo(tz)
    start, end = ev.start_at.astimezone(zone), ev.end_at.astimezone(zone)
    return {
        "id": ev.id,
        "title": ev.title,
        "description": ev.description,
        "date": start.date().isoformat(),
        "start_time": start.strftime("%H:%M"),
        "end_time": end.strftime("%H:%M"),
        "start_at": start.isoformat(),
        "end_at": end.isoformat(),
        "participants": ev.participants,
        "location": ev.location,
        "meeting_link": ev.meeting_link,
        "status": ev.status,
        "reminders": [serialize_reminder(r, tz) for r in ev.reminders],
        "created_at": ev.created_at.astimezone(zone).isoformat(),
        "updated_at": ev.updated_at.astimezone(zone).isoformat(),
    }
