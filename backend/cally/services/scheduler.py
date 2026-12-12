"""Persistent reminder scheduler.

The database is the only schedule. A short poll against the wall clock means that
restarts, sleep/hibernate and clock changes need no special handling, and an atomic
claim means the app and the closed-app fallback can never both deliver a reminder.
"""

from __future__ import annotations

import logging
import threading
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Callable
from zoneinfo import ZoneInfo

from sqlalchemy import or_, select, update

from .. import clock, config
from ..db import Database, get_settings
from ..models import Event, Reminder
from ..timefmt import say_day, say_duration, say_time
from . import events as event_service

log = logging.getLogger("cally.scheduler")

MISSED_AFTER = timedelta(minutes=5)
STALE_CLAIM = timedelta(minutes=2)
MAX_ATTEMPTS = 5
RETRY_AFTER = timedelta(seconds=30)
GIVE_UP_AFTER = timedelta(minutes=30)


@dataclass
class Notice:
    reminder_id: int
    event_id: int
    title: str
    body: str
    speech: str
    missed: bool


def _compose(ev: Event, reminder: Reminder, tz: str, now: datetime) -> Notice:
    zone = ZoneInfo(tz)
    start, local_now = ev.start_at.astimezone(zone), now.astimezone(zone)
    when = f"{say_day(start.date(), local_now.date())} at {say_time(start.time())}"
    missed = now - reminder.remind_at > MISSED_AFTER
    minutes = round((ev.start_at - now).total_seconds() / 60)
    if minutes > 0:
        relative = f"in {say_duration(minutes)}"
    elif minutes == 0:
        relative = "now"
    else:
        relative = "that has already started"
    who = f" with {', '.join(ev.participants)}" if ev.participants else ""
    # Avoid "Meeting with Rahul with Rahul".
    if who and all(p.casefold() in ev.title.casefold() for p in ev.participants):
        who = ""
    if missed:
        speech = f"You missed a reminder for {ev.title}{who}, scheduled {when}."
        title = f"Missed reminder: {ev.title}"
    else:
        speech = f"Reminder: you have {ev.title}{who} {relative}, at {say_time(start.time())}."
        title = f"Reminder: {ev.title}"
    body = when[0].upper() + when[1:]
    if ev.description:
        body += f" - {ev.description[:200]}"
    return Notice(reminder.id, ev.id, title, body, speech, missed)


class ReminderScheduler:
    def __init__(
        self,
        db: Database,
        deliver: Callable[[Notice], bool],
        on_change: Callable[[], None] | None = None,
        interval: float = 5.0,
        heartbeat: bool = True,
    ):
        self.db = db
        self.deliver = deliver
        self.on_change = on_change or (lambda: None)
        self.interval = interval
        self.heartbeat = heartbeat
        self._stop = threading.Event()
        self._wake = threading.Event()
        self._thread: threading.Thread | None = None

    def recover(self) -> None:
        """Release claims left behind by a crash mid-delivery."""
        cutoff = clock.now_utc() - STALE_CLAIM
        with self.db.session() as s:
            s.execute(
                update(Reminder)
                .where(Reminder.status == "delivering", Reminder.claimed_at < cutoff)
                .values(status="pending", claimed_at=None)
            )

    def _claim(self, reminder_id: int) -> bool:
        with self.db.session() as s:
            result = s.execute(
                update(Reminder)
                .where(Reminder.id == reminder_id, Reminder.status == "pending")
                .values(status="delivering", claimed_at=clock.now_utc(), attempts=Reminder.attempts + 1)
            )
            return result.rowcount == 1

    def tick(self) -> int:
        """Deliver everything due. Returns the number delivered."""
        self.recover()
        now = clock.now_utc()
        with self.db.session() as s:
            finished = event_service.refresh_statuses(s)
            due = list(
                s.scalars(
                    select(Reminder.id)
                    .where(Reminder.status == "pending", Reminder.remind_at <= now,
                           or_(Reminder.claimed_at.is_(None), Reminder.claimed_at <= now - RETRY_AFTER))
                    .order_by(Reminder.remind_at)
                )
            )
        delivered = 0
        for reminder_id in due:
            if not self._claim(reminder_id):
                continue
            with self.db.session() as s:
                reminder = s.get(Reminder, reminder_id)
                if reminder is None:
                    continue
                if reminder.event.status == "cancelled":
                    reminder.status = "skipped"
                    continue
                notice = _compose(reminder.event, reminder, get_settings(s).timezone, now)
                attempts = reminder.attempts
                age = now - reminder.remind_at
            try:
                ok = self.deliver(notice)
            except Exception:
                log.exception("delivery of reminder %s crashed", reminder_id)
                ok = False
            with self.db.session() as s:
                values: dict = {"claimed_at": None}  # for a retry: time of the last attempt
                if ok:
                    values.update(status="missed" if notice.missed else "delivered", delivered_at=clock.now_utc())
                    delivered += 1
                elif attempts >= MAX_ATTEMPTS and age >= GIVE_UP_AFTER:
                    # Keep it visible in the app instead of retrying forever.
                    values.update(status="missed")
                    log.error("giving up on reminder %s after %s attempts", reminder_id, attempts)
                else:
                    values.update(status="pending", claimed_at=now)
                # Only if still ours: an edit during delivery re-arms the reminder.
                s.execute(
                    update(Reminder)
                    .where(Reminder.id == reminder_id, Reminder.status == "delivering")
                    .values(**values)
                )
        if due or finished:
            self.on_change()
        return delivered

    def poke(self) -> None:
        self._wake.set()

    def _run(self) -> None:
        beat = config.data_dir() / "heartbeat"
        while not self._stop.is_set():
            try:
                if self.heartbeat:
                    beat.write_text(clock.now_utc().isoformat(), encoding="utf-8")
                self.tick()
                self.db.backup()
            except Exception:
                log.exception("scheduler tick failed")
            self._wake.wait(self.interval)
            self._wake.clear()

    def start(self) -> None:
        self._thread = threading.Thread(target=self._run, name="reminders", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()
        if self._thread:
            self._thread.join(timeout=35)
        if self.heartbeat:
            (config.data_dir() / "heartbeat").unlink(missing_ok=True)


def app_is_running(max_age: float = 60) -> bool:
    beat = config.data_dir() / "heartbeat"
    try:
        stamp = datetime.fromisoformat(beat.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return (clock.now_utc() - stamp).total_seconds() < max_age
