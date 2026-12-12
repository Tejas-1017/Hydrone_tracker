from datetime import date, time, timedelta, timezone

import pytest
from sqlalchemy import select

from cally import clock
from cally.db import Database, get_settings
from cally.models import Reminder
from cally.schemas import EventCreate, EventUpdate
from cally.services import events
from cally.services.notify import build_toast_xml
from cally.services.scheduler import ReminderScheduler
from conftest import NOW

TOMORROW = date(2026, 3, 11)


def make(db, **overrides):
    data = {"title": "Design review", "date": TOMORROW, "start_time": time(15), "reminders": [60, 10]}
    data.update(overrides)
    with db.session() as s:
        return events.create_event(s, EventCreate(**data))


def statuses(db):
    with db.session() as s:
        return {r.offset_minutes: r.status for r in s.scalars(select(Reminder)).unique()}


def scheduler(db, sent, ok=True):
    def deliver(notice):
        sent.append(notice)
        return ok
    return ReminderScheduler(db, deliver, heartbeat=False)


def at(minutes_before_start):
    start = events.to_utc(TOMORROW, time(15), "Asia/Kolkata")
    clock.set_override(start - timedelta(minutes=minutes_before_start))


def test_create_stores_utc_and_defaults(db):
    ev, skipped, created = make(db, reminders=None)
    assert created and not skipped
    assert ev.start_at.tzinfo == timezone.utc
    assert (ev.start_at.hour, ev.start_at.minute) == (9, 30)  # 15:00 IST
    assert ev.end_at - ev.start_at == timedelta(minutes=60)
    assert [r.offset_minutes for r in ev.reminders] == [15]


def test_timezone_setting_changes_interpretation(db):
    with db.session() as s:
        get_settings(s).timezone = "America/New_York"
    ev, _, _ = make(db)
    assert ev.start_at.hour == 19  # 15:00 EDT


def test_duplicates_are_prevented(db):
    first, _, _ = make(db, client_key="abc")
    retry, _, created = make(db, client_key="abc")
    assert retry.id == first.id and not created
    with pytest.raises(events.DuplicateEvent):
        make(db, title="design REVIEW")
    make(db, allow_duplicate=True)


def test_edit_search_delete(db):
    ev, _, _ = make(db, participants=["Rahul", "rahul "])
    assert ev.participants == ["Rahul"]
    with db.session() as s:
        events.update_event(s, ev.id, EventUpdate(location="Room 2", title="Review v2"))
    with db.session() as s:
        assert [e.title for e in events.list_events(s, q="room 2")] == ["Review v2"]
        assert events.list_events(s, participant="priya") == []
        events.delete_event(s, ev.id)
    assert statuses(db) == {}


def test_reschedule_recalculates_reminders(db):
    ev, _, _ = make(db)
    with db.session() as s:
        moved, _ = events.update_event(s, ev.id, EventUpdate(start_time=time(17)))
        assert moved.end_at - moved.start_at == timedelta(minutes=60)
        assert {r.remind_at for r in moved.reminders} == {moved.start_at - timedelta(minutes=m) for m in (60, 10)}


def test_past_reminder_is_reported_not_fired(db):
    _, skipped, _ = make(db, date=NOW.date(), start_time=time(10, 30), reminders=[60, 10])
    assert skipped == [60]
    sent = []
    scheduler(db, sent).tick()
    assert sent == []


def test_delivery_once_even_with_two_schedulers(db):
    make(db)
    sent = []
    at(61)
    assert scheduler(db, sent).tick() == 0
    at(60)
    scheduler(db, sent).tick()
    scheduler(db, sent).tick()  # the closed-app fallback, or a second tick
    assert len(sent) == 1 and not sent[0].missed
    assert "in 1 hour" in sent[0].speech
    assert statuses(db) == {60: "delivered", 10: "pending"}


def test_missed_reminders_after_restart(db):
    make(db)
    at(-30)  # app was closed through both reminders
    reopened = Database(db.path)
    reopened.migrate()
    sent = []
    scheduler(reopened, sent).tick()
    assert [n.missed for n in sent] == [True, True]
    assert statuses(reopened) == {60: "missed", 10: "missed"}
    reopened.engine.dispose()


def test_failed_delivery_retries_then_gives_up(db):
    make(db, reminders=[10])
    at(10)
    sent = []
    failing = scheduler(db, sent, ok=False)
    failing.tick()
    failing.tick()  # too soon to retry
    assert len(sent) == 1 and statuses(db) == {10: "pending"}
    for minute in range(1, 40):
        at(10 - minute)
        failing.tick()
    assert statuses(db) == {10: "missed"}
    assert 5 <= len(sent) <= 31


def test_crash_during_delivery_is_recovered(db):
    make(db, reminders=[10])
    at(10)
    with db.session() as s:
        reminder = s.scalar(select(Reminder))
        reminder.status, reminder.claimed_at = "delivering", clock.now_utc()
    sent = []
    assert scheduler(db, sent).tick() == 0  # claim still fresh
    at(6)
    assert scheduler(db, sent).tick() == 1


def test_deleted_event_never_notifies(db):
    ev, _, _ = make(db)
    with db.session() as s:
        events.delete_event(s, ev.id)
    at(0)
    sent = []
    scheduler(db, sent).tick()
    assert sent == []


def test_completed_status(db):
    make(db)
    at(-120)
    with db.session() as s:
        assert [e.status for e in events.list_events(s)] == ["completed"]


def test_backup(db):
    make(db)
    path = db.backup(force=True)
    assert path.stat().st_size > 0 and db.check_integrity()


def test_toast_text_is_escaped():
    assert "<b>" not in build_toast_xml("<b>", "a & b")
