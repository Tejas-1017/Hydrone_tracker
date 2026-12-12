"""Conversation manager: understanding -> follow-up questions -> validated calendar operations."""

from __future__ import annotations

import logging
import re
import threading
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from pydantic import ValidationError

from .. import clock
from ..db import Database, get_settings
from ..models import Conversation, Event
from ..schemas import EventCreate, EventUpdate
from ..services import events as events_service
from ..timefmt import join_words, say_day, say_duration, say_time
from . import temporal
from .llm import LLM, LLMUnavailable, Understanding

log = logging.getLogger("cally.assistant")

SESSION_TTL = timedelta(minutes=5)

_YES = r"^\W*(yes|yeah|yep|yup|sure|ok|okay|confirm|correct|do it|go ahead|please do|affirmative|haan)\b"
_NO = r"^\W*(no|nope|nah|don't|do not|wait|negative|nahi)\b"
_ABORT = r"^\W*(cancel|never ?mind|stop|forget (it|that)|abort|leave it)(\s+(that|it|this))?\W*$"
_NEW_COMMAND = (
    r"^\W*(?:please |can you |could you )?(schedule|book|create|add|set up|move|shift|reschedule|postpone|"
    r"delete|remove|cancel (?:my|the)|what|when|show|find|search|do i|am i|rename)\b"
)
_GENERIC_WORDS = {
    "meeting", "meet", "call", "event", "appointment", "session", "discussion", "catch", "up", "catchup",
    "sync", "with", "and", "a", "an", "the", "my", "new", "scheduled", "schedule",
}
_STOP_WORDS = _GENERIC_WORDS | {
    "me", "i", "on", "at", "to", "for", "of", "in", "is", "about", "regarding", "tomorrow", "today",
    "that", "this", "it", "next", "upcoming", "one", "change", "move", "cancel", "delete", "remind", "reminder",
}


@dataclass
class Reply:
    text: str
    expects_reply: bool = False
    action: str = "none"  # created | updated | deleted | listed | none
    event_ids: list[int] = field(default_factory=list)
    options: list[str] = field(default_factory=list)

    def as_dict(self) -> dict:
        return self.__dict__.copy()


@dataclass
class Session:
    state: str = ""  # "", about, date, time, ampm, reminder, choose, confirm
    draft: dict = field(default_factory=dict)
    pending: dict = field(default_factory=dict)
    last_event_id: int | None = None
    touched: datetime | None = None

    def clear(self) -> None:
        self.state, self.draft, self.pending = "", {}, {}


def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in _STOP_WORDS and len(w) > 1}


def _grounded(value: str, source: str) -> bool:
    """True when most meaningful words of `value` really came from the user."""
    words = {w for w in re.findall(r"[a-z0-9]+", value.lower()) if len(w) > 2}
    if not words:
        return False
    said = re.findall(r"[a-z0-9]+", source.lower())
    hits = sum(any(s[:4] == w[:4] for s in said) for w in words)
    return hits / len(words) >= 0.5


def _is_generic(title: str, participants: list[str]) -> bool:
    names = {w for p in participants for w in p.lower().split()}
    return not [w for w in re.findall(r"[a-z0-9]+", title.lower()) if w not in _GENERIC_WORDS and w not in names]


def _title_from_topic(topic: str) -> str:
    text = re.sub(r"^(?:(?:it's|it is|its)\s+)?(?:to |about |regarding |we need to |we have to |i want to |let's )*", "", topic.strip(), flags=re.I)
    text = re.sub(r"^(?:discuss(?:ing)?|talk(?:ing)? about|review(?:ing)?|plan(?:ning)?)\s+", "", text, flags=re.I)
    text = re.sub(r"^(?:our|the|my|a|an)\s+", "", text, flags=re.I).strip(" .!?")
    words = text.split()[:6]
    while words and words[-1].lower() in {"and", "the", "for", "of", "with", "to", "a"}:
        words.pop()
    if not words:
        return ""
    return " ".join(w if w.isupper() else w[0].upper() + w[1:] for w in words)


class Assistant:
    def __init__(self, db: Database, llm_factory=None, on_change=None):
        self.db = db
        self._llm_factory = llm_factory or (lambda s: LLM(s.llm_provider, s.llm_base_url, s.llm_model))
        self.on_change = on_change or (lambda: None)
        self.sessions: dict[str, Session] = {}
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ entry
    def handle(self, text: str, session_id: str = "ui", input_method: str = "text") -> Reply:
        text = " ".join(text.split())
        with self._lock:
            session = self.sessions.setdefault(session_id, Session())
            now = clock.now_utc()
            if session.touched and now - session.touched > SESSION_TTL:
                session.clear()
                session.last_event_id = None
            session.touched = now
            try:
                reply = self._route(session, text)
            except LLMUnavailable as exc:
                reply = Reply(str(exc))
            except events_service.NotFound as exc:
                session.clear()
                reply = Reply(str(exc))
            except (events_service.EventError, ValidationError) as exc:
                session.clear()
                log.warning("rejected operation: %s", exc)
                reply = Reply("I couldn't do that, because some of the details were not valid.")
            except Exception:
                session.clear()
                log.exception("assistant failed")
                reply = Reply("Something went wrong and nothing was changed. The details are in the log.")
        if reply.action in {"created", "updated", "deleted"}:
            self.on_change()
        try:
            with self.db.session() as s:
                s.add(Conversation(session_id=session_id, user_message=text,
                                   assistant_response=reply.text, input_method=input_method))
        except Exception:
            log.exception("could not store conversation")
        return reply

    def reset(self, session_id: str) -> None:
        with self._lock:
            self.sessions.pop(session_id, None)

    def _now(self) -> datetime:
        with self.db.session() as s:
            return clock.now_local(get_settings(s).timezone)

    def _route(self, session: Session, text: str) -> Reply:
        low = text.lower()
        if session.state:
            if re.search(_ABORT, low):
                session.clear()
                return Reply("Okay, I've left your calendar unchanged.")
            if not re.search(_NEW_COMMAND, low) or session.state == "about" and len(low.split()) < 3:
                reply = getattr(self, f"_on_{session.state}")(session, text)
                if reply is not None:
                    return reply
            session.clear()
        return self._new_request(session, text)

    def _new_request(self, session: Session, text: str) -> Reply:
        with self.db.session() as s:
            settings = get_settings(s)
            llm = self._llm_factory(settings)
            tz = settings.timezone
            context = ""
            if session.last_event_id:
                last = s.get(Event, session.last_event_id)
                context = last.title if last else ""
        understood = llm.understand(text, context)
        log.info("intent=%s", understood.intent)
        handler = {
            "create_event": self._create, "reschedule_event": self._reschedule, "edit_event": self._edit,
            "delete_event": self._delete, "set_reminder": self._set_reminder,
            "search_events": self._search, "ask_calendar": self._ask, "general": self._general,
        }[understood.intent]
        return handler(session, understood, text, clock.now_local(tz))

    # ----------------------------------------------------------------- create
    def _create(self, session: Session, u: Understanding, text: str, now: datetime) -> Reply:
        when = temporal.parse(text, now)
        participants = [p for p in u.participants
                        if p.lower() in text.lower() and p.lower() not in {"me", "i", "buddy"}]
        description = u.description if _grounded(u.description, text) else ""
        title = u.title if _grounded(u.title, text) else ""
        title = re.sub(r"\s+(?:tomorrow|today|tonight)$", "", title, flags=re.I)
        if not title:
            title = f"Meeting with {join_words(participants)}" if participants else "Meeting"
        session.clear()
        session.draft = {
            "title": title[0].upper() + title[1:],
            "description": description,
            "participants": participants,
            "location": u.location if u.location and u.location.lower() in text.lower() else "",
            "meeting_link": u.meeting_link if u.meeting_link.startswith("http") and u.meeting_link in text else "",
            "date": when.date,
            "start": when.start,
            "end": when.end,
            "duration": when.duration,
            "ampm": when.ambiguous_hour,
            "reminders": when.reminders if (when.reminders or when.no_reminder) else None,
            "key": uuid.uuid4().hex,
            "asked_about": False,
        }
        if when.error:
            session.state = "date"
            return Reply(f"{when.error} Which date should it be?", True)
        return self._continue_create(session, now)

    def _continue_create(self, session: Session, now: datetime) -> Reply:
        d = session.draft
        if (not d["description"] and not d["asked_about"] and _is_generic(d["title"], d["participants"])):
            d["asked_about"] = True
            session.state = "about"
            return Reply("What should the meeting be about?", True)
        if d["date"] is None:
            session.state = "date"
            return Reply("Which day should I schedule it?", True)
        if d["start"] is None:
            if d["ampm"]:
                session.state = "ampm"
                hour, minute = d["ampm"]
                shown = f"{hour}:{minute:02d}" if minute else str(hour)
                return Reply(f"Did you mean {shown} AM or {shown} PM?", True, options=["AM", "PM"])
            session.state = "time"
            return Reply("What time should it start?", True)
        if datetime.combine(d["date"], d["start"], now.tzinfo) < now - timedelta(minutes=1):
            past = f"{say_time(d['start'])} {say_day(d['date'], now.date())}"
            d["date"], d["start"], d["end"] = None, None, None
            session.state = "date"
            return Reply(f"{past[0].upper()}{past[1:]} has already passed. Which day and time would you like?", True)
        if d["reminders"] is None:
            session.state = "reminder"
            return Reply("Should I remind you before the meeting?", True,
                         options=["10 minutes before", "1 hour before", "No reminder"])
        return self._save_new(session, now)

    def _save_new(self, session: Session, now: datetime, allow_duplicate: bool = False) -> Reply:
        d = session.draft
        end = d["end"]
        if end is None and d["duration"]:
            end = (datetime.combine(d["date"], d["start"]) + timedelta(minutes=d["duration"])).time()
        data = EventCreate(
            title=d["title"][:200], description=d["description"], participants=d["participants"],
            location=d["location"], meeting_link=d["meeting_link"], date=d["date"], start_time=d["start"],
            end_time=end, reminders=d["reminders"], client_key=d["key"], allow_duplicate=allow_duplicate,
        )
        try:
            with self.db.session() as s:  # commits on exit; only then do we claim success
                ev, skipped, _created = events_service.create_event(s, data)
                event_id = ev.id
        except events_service.DuplicateEvent as exc:
            session.state = "confirm"
            session.pending = {"op": "duplicate"}
            return Reply(f"You already have {exc.existing.title} at that time. Should I add another one?", True,
                         options=["Yes", "No"])
        session.clear()
        session.last_event_id = event_id
        who = [p for p in data.participants if p.lower() not in data.title.lower()]
        with_text = f" with {join_words(who)}" if who else ""
        message = (f"Done. {data.title}{with_text} is scheduled for "
                   f"{say_day(data.date, now.date()).removeprefix('on ')} at {say_time(data.start_time)}.")
        message += self._reminder_sentence(data.date, data.start_time, data.reminders or [], skipped, now)
        message += self._overlap_sentence(event_id)
        return Reply(message, action="created", event_ids=[event_id])

    def _reminder_sentence(self, day: date, start: time, offsets, skipped, now: datetime) -> str:
        armed = sorted((o for o in offsets if o not in skipped), reverse=True)
        parts = []
        begin = datetime.combine(day, start)
        for offset in armed:
            moment = begin - timedelta(minutes=offset)
            phrase = f"at {say_time(moment.time())}"
            if moment.date() != day:
                phrase += f" {say_day(moment.date(), now.date())}"
            parts.append(phrase)
        text = f" I'll remind you {join_words(parts)}." if parts else ""
        if skipped:
            late = join_words([f"{say_duration(o)} before" for o in skipped])
            text += f" The time for the reminder {late} has already passed, so I didn't set it."
        return text

    def _overlap_sentence(self, event_id: int) -> str:
        with self.db.session() as s:
            ev = events_service.get_event(s, event_id)
            others = [e for e in events_service.list_events(s, start=ev.start_at, end=ev.end_at)
                      if e.id != event_id and e.status == "scheduled"]
            return f" Note that it overlaps with {others[0].title}." if others else ""

    # ---------------------------------------------------------- slot answers
    def _on_about(self, session: Session, text: str) -> Reply:
        now = self._now()
        d = session.draft
        if re.search(r"^\W*(nothing|no|skip|not sure|doesn't matter|just a meeting)\b", text.lower()):
            return self._continue_create(session, now)
        topic = text.strip().rstrip(".")
        d["description"] = topic[0].upper() + topic[1:]
        title = _title_from_topic(topic)
        if title and _is_generic(d["title"], d["participants"]):
            d["title"] = title
        return self._continue_create(session, now)

    def _fill_when(self, session: Session, text: str, now: datetime, bare: bool) -> bool:
        d = session.draft
        when = temporal.parse(text, now, bare_time=bare)
        if when.date:
            d["date"] = when.date
        if when.start:
            d["start"], d["ampm"] = when.start, None
            d["end"] = when.end or d["end"]
        elif when.ambiguous_hour:
            d["ampm"] = when.ambiguous_hour
        if when.reminders or when.no_reminder:
            d["reminders"] = when.reminders
        if when.duration:
            d["duration"] = when.duration
        return bool(when.date or when.start or when.ambiguous_hour)

    def _on_date(self, session: Session, text: str) -> Reply:
        now = self._now()
        if not self._fill_when(session, text, now, bare=False):
            return Reply("I didn't catch a date. You can say something like tomorrow, Friday, or 15th December.", True)
        return self._continue_create(session, now)

    def _on_time(self, session: Session, text: str) -> Reply:
        now = self._now()
        if not self._fill_when(session, text, now, bare=True):
            return Reply("What time should it start? For example, 3 PM.", True)
        return self._continue_create(session, now)

    def _on_ampm(self, session: Session, text: str) -> Reply:
        now = self._now()
        d = session.draft
        low = temporal.normalize(text)
        match = re.search(r"\b(am|pm|morning|afternoon|evening|night)\b|\d(am|pm)\b", low)
        if match:
            meridiem = "am" if (match[1] or match[2]) in {"am", "morning"} else "pm"
            hour, minute = d["ampm"]
            d["start"], d["ampm"] = time(hour % 12 + (12 if meridiem == "pm" else 0), minute), None
        elif not self._fill_when(session, text, now, bare=False):
            return Reply("Please say AM or PM.", True, options=["AM", "PM"])
        return self._continue_create(session, now)

    def _on_reminder(self, session: Session, text: str) -> Reply:
        now = self._now()
        offsets, declined = temporal.parse_offsets(text)
        if declined and not offsets:
            session.draft["reminders"] = []
        elif offsets:
            session.draft["reminders"] = offsets
        elif re.search(_YES, text.lower()):
            with self.db.session() as s:
                default = get_settings(s).default_reminder
            session.draft["reminders"] = [default]
        else:
            return Reply("How long before? For example, 10 minutes or 1 hour. Or say no reminder.", True)
        return self._continue_create(session, now)

    # -------------------------------------------------------------- matching
    def _find(self, session: Session, u: Understanding, reference: str, now: datetime) -> list[int]:
        """Upcoming events that best match the words the user used."""
        when = temporal.parse(reference, now)
        wanted = _words(f"{u.target} {' '.join(u.participants)}")
        wanted = {w for w in wanted if w in reference.lower()}
        tz = now.tzinfo
        with self.db.session() as s:
            upcoming = events_service.list_events(s, start=now.astimezone(ZoneInfo("UTC")))
            candidates = [e for e in upcoming if e.status == "scheduled"]
            if when.date:
                on_day = [e for e in candidates if e.start_at.astimezone(tz).date() == when.date]
                if on_day or not wanted:
                    candidates = on_day
            if when.start:
                at_time = [e for e in candidates if e.start_at.astimezone(tz).time() == when.start]
                candidates = at_time or candidates
            if not wanted:
                if re.search(r"\bnext (meeting|event|appointment|call)\b", reference.lower()):
                    return [candidates[0].id] if candidates else []
                if re.search(r"\b(it|that|this)\b", reference.lower()) and session.last_event_id:
                    if s.get(Event, session.last_event_id):
                        return [session.last_event_id]
                if when.date or when.start:
                    return [e.id for e in candidates]
                return [e.id for e in candidates] if len(candidates) == 1 else []
            scored = []
            for e in candidates:
                strong = _words(f"{e.title} {' '.join(e.participants)}")
                weak = _words(f"{e.description} {e.location}")
                score = sum(2 if w in strong else 1 if w in weak else 0 for w in wanted)
                if score:
                    scored.append((score, e.id))
        if not scored:
            return []
        best = max(score for score, _ in scored)
        return [event_id for score, event_id in scored if score == best]

    def _describe(self, event_id: int, now: datetime) -> str:
        with self.db.session() as s:
            ev = events_service.get_event(s, event_id)
            start = ev.start_at.astimezone(now.tzinfo)
            return f"{ev.title} {say_day(start.date(), now.date())} at {say_time(start.time())}"

    def _with_target(self, session: Session, u: Understanding, reference: str, now: datetime, op: dict) -> Reply:
        matches = self._find(session, u, reference, now)
        if not matches:
            return Reply("I couldn't find an upcoming event matching that. Which meeting do you mean?")
        if len(matches) > 1:
            session.clear()
            session.state = "choose"
            session.pending = {**op, "matches": matches[:5]}
            options = [self._describe(i, now) for i in matches[:5]]
            listing = " ".join(f"{n}: {text}." for n, text in enumerate(options, 1))
            return Reply(f"I found {len(matches)} matching events. {listing} Which one?", True, options=options)
        return self._apply(session, {**op, "event_id": matches[0]}, now)

    def _on_choose(self, session: Session, text: str) -> Reply | None:
        now = self._now()
        matches = session.pending["matches"]
        low = temporal.normalize(text)
        index = None
        words = {"first": 0, "second": 1, "third": 2, "fourth": 3, "fifth": 4, "last": len(matches) - 1}
        for word, i in words.items():
            if re.search(rf"\b{word}\b", low):
                index = i
        if index is None and (m := re.search(r"^\W*(?:number |option |the )?([1-5])(?:st|nd|rd|th)?(?: one)?\W*$", low)):
            index = int(m[1]) - 1
        if index is None:
            when = temporal.parse(text, now, bare_time=False)
            said = _words(text)
            hits = []
            with self.db.session() as s:
                for i, event_id in enumerate(matches):
                    ev = events_service.get_event(s, event_id)
                    start = ev.start_at.astimezone(now.tzinfo)
                    if ((when.date and start.date() == when.date) or (when.start and start.time() == when.start)
                            or said & _words(f"{ev.title} {' '.join(ev.participants)}")):
                        hits.append(i)
            index = hits[0] if len(hits) == 1 else None
        if index is None or index >= len(matches):
            return Reply("Please tell me the number of the event, or say cancel.", True)
        op = {k: v for k, v in session.pending.items() if k != "matches"}
        return self._apply(session, {**op, "event_id": matches[index]}, now)

    # ------------------------------------------------------------ operations
    def _apply(self, session: Session, op: dict, now: datetime) -> Reply:
        """Ask for confirmation where needed, otherwise execute."""
        event_id = op["event_id"]
        session.clear()
        session.last_event_id = event_id
        if op["op"] == "delete":
            session.state, session.pending = "confirm", op
            return Reply(f"Do you want me to delete {self._describe(event_id, now)}?", True,
                         event_ids=[event_id], options=["Yes", "No"])
        if op["op"] == "reschedule":
            with self.db.session() as s:
                ev = events_service.get_event(s, event_id)
                old = ev.start_at.astimezone(now.tzinfo)
                duration = ev.end_at - ev.start_at
            day, start = op.get("date") or old.date(), op.get("start")
            if op.get("shift"):
                moved = old + timedelta(minutes=op["shift"])
                day, start = moved.date(), moved.time()
            if start is None and op.get("ampm"):
                hour, minute = op["ampm"]
                # Keep the same half of the day as the current meeting; the user confirms below.
                start = time(hour % 12 + (12 if old.hour >= 12 else 0), minute)
            start = start or old.time()
            target = datetime.combine(day, start, now.tzinfo)
            if target == old:
                session.state, session.pending = "newtime", op
                return Reply(f"When should I move {self._describe(event_id, now)} to?", True)
            if target < now:
                session.state, session.pending = "newtime", op
                return Reply("That time has already passed. When should I move it to?", True)
            end = (target + duration).time() if not op.get("end") else op["end"]
            session.state = "confirm"
            session.pending = {**op, "date": day, "start": start, "end": end}
            return Reply(f"I found {self._describe(event_id, now)}. Should I move it to "
                         f"{say_time(start)} {say_day(day, now.date())}?", True,
                         event_ids=[event_id], options=["Yes", "No"])
        if op["op"] == "reminder":
            if not op.get("offsets") and not op.get("clear"):
                session.state, session.pending = "offsets", op
                return Reply("How long before the meeting should I remind you?", True)
            with self.db.session() as s:
                ev = events_service.get_event(s, event_id)
                offsets = [] if op.get("clear") else list(op["offsets"])
                if op.get("add"):
                    offsets += [r.offset_minutes for r in ev.reminders]
                ev, skipped = events_service.update_event(s, event_id, EventUpdate(reminders=sorted(set(offsets))))
                start = ev.start_at.astimezone(now.tzinfo)
                title = ev.title
            if op.get("clear"):
                message = f"I removed the reminders for {title}."
            else:
                message = f"Updated the reminder for {title}."
                message += self._reminder_sentence(start.date(), start.time(), offsets, skipped, now)
            return Reply(message, action="updated", event_ids=[event_id])
        if op["op"] == "edit":
            with self.db.session() as s:
                changes = dict(op["changes"])
                if "add_participants" in changes:
                    current = events_service.get_event(s, event_id).participants
                    changes["participants"] = current + changes.pop("add_participants")
                ev, _ = events_service.update_event(s, event_id, EventUpdate(**changes))
                title = ev.title
            return Reply(f"Done. I updated {title}.", action="updated", event_ids=[event_id])
        raise ValueError(f"unknown operation {op['op']}")

    def _on_newtime(self, session: Session, text: str) -> Reply:
        now = self._now()
        when = temporal.parse(text, now, bare_time=True)
        if not when.has_when:
            return Reply("Tell me the new date or time, or say cancel.", True)
        op = {**session.pending, "date": when.date or session.pending.get("date"), "start": when.start,
              "ampm": when.ambiguous_hour, "shift": when.shift, "end": when.end}
        return self._apply(session, op, now)

    def _on_offsets(self, session: Session, text: str) -> Reply:
        offsets, declined = temporal.parse_offsets(text)
        if declined and not offsets:
            session.clear()
            return Reply("Okay, I left the reminders as they were.")
        if not offsets:
            return Reply("How long before? For example, 30 minutes.", True)
        return self._apply(session, {**session.pending, "offsets": offsets}, self._now())

    def _on_confirm(self, session: Session, text: str) -> Reply | None:
        now = self._now()
        op = dict(session.pending)
        low = text.lower()
        yes, no = re.search(_YES, low), re.search(_NO, low)
        if op["op"] == "reschedule":
            correction = temporal.parse(text, now, bare_time=False)
            if correction.has_when and not yes:  # "no, make it 6 PM"
                op.update(date=correction.date or op["date"], start=correction.start,
                          ampm=correction.ambiguous_hour, shift=correction.shift, end=None)
                return self._apply(session, op, now)
        if no:
            session.clear()
            return Reply("Okay, I've left your calendar unchanged.")
        if not yes:
            return Reply("Please say yes or no.", True, options=["Yes", "No"])
        if op["op"] == "duplicate":
            return self._save_new(session, now, allow_duplicate=True)
        session.clear()
        event_id = op["event_id"]
        if op["op"] == "delete":
            with self.db.session() as s:
                title = events_service.get_event(s, event_id).title
                events_service.delete_event(s, event_id)
            session.last_event_id = None
            return Reply(f"Done. I deleted {title} and its reminders.", action="deleted", event_ids=[event_id])
        with self.db.session() as s:
            ev, skipped = events_service.update_event(
                s, event_id, EventUpdate(date=op["date"], start_time=op["start"], end_time=op["end"]))
            start = ev.start_at.astimezone(now.tzinfo)
        session.last_event_id = event_id
        message = f"Done. Your meeting has been rescheduled to {say_time(start.time())} {say_day(start.date(), now.date())}."
        if skipped:
            message += " One of its reminders is already in the past, so it will not fire."
        return Reply(message, action="updated", event_ids=[event_id])

    def _reschedule(self, session: Session, u: Understanding, text: str, now: datetime) -> Reply:
        # "move <which event> to <new time>"
        parts = re.split(r"\s(?:to|until|till)\s", text)
        reference, new = text, text
        for i in range(len(parts) - 1, 0, -1):
            tail = " to ".join(parts[i:])
            if temporal.parse("to " + tail, now).has_when:
                reference, new = " to ".join(parts[:i]), "to " + tail
                break
        when = temporal.parse(new, now)
        if when.shift is None:
            when.shift = temporal.parse(text, now).shift
        if when.error:
            return Reply(when.error)
        if reference == new:
            reference = temporal.parse(text, now).leftover
        op = {"op": "reschedule", "date": when.date, "start": when.start, "end": when.end,
              "ampm": when.ambiguous_hour, "shift": when.shift}
        return self._with_target(session, u, reference, now, op)

    def _delete(self, session: Session, u: Understanding, text: str, now: datetime) -> Reply:
        return self._with_target(session, u, text, now, {"op": "delete"})

    def _set_reminder(self, session: Session, u: Understanding, text: str, now: datetime) -> Reply:
        offsets, _ = temporal.parse_offsets(text)
        when = temporal.parse(text, now)
        offsets = when.reminders or offsets
        clear = bool(re.search(r"\b(remove|delete|turn off|cancel|disable|no)\b.*\breminder", text.lower()))
        op = {"op": "reminder", "offsets": offsets, "clear": clear,
              "add": bool(re.search(r"\b(add|another|also|extra)\b", text.lower()))}
        return self._with_target(session, u, when.leftover or text, now, op)

    def _edit(self, session: Session, u: Understanding, text: str, now: datetime) -> Reply:
        low = text.lower()
        changes: dict = {}
        if u.new_title and u.new_title.lower() in low:
            changes["title"] = u.new_title
        if u.location and u.location.lower() in low:
            changes["location"] = u.location
        if u.meeting_link.startswith("http") and u.meeting_link in text:
            changes["meeting_link"] = u.meeting_link
        if u.description and re.search(r"\b(description|about|agenda|notes?)\b", low) and _grounded(u.description, text):
            changes["description"] = u.description
        if re.search(r"\b(add|invite|include)\b", low):
            added = [p for p in u.participants if p.lower() in low and p.lower() not in u.target.lower()]
            if added:
                changes["add_participants"] = added
        if not changes:
            if temporal.parse(text, now).duration:
                return self._change_duration(session, u, text, now)
            return Reply("What would you like to change? You can rename it, or set a location, description or link.")
        # The new value must not be used to find the event.
        reference = text
        for value in (changes.get("title"), changes.get("location"), changes.get("meeting_link")):
            if value:
                reference = re.sub(re.escape(value), " ", reference, flags=re.I)
        return self._with_target(session, u, reference, now, {"op": "edit", "changes": changes})

    def _change_duration(self, session: Session, u: Understanding, text: str, now: datetime) -> Reply:
        duration = temporal.parse(text, now).duration
        matches = self._find(session, u, temporal.parse(text, now).leftover, now)
        if len(matches) != 1:
            return Reply("Which meeting's length should I change?")
        with self.db.session() as s:
            ev = events_service.get_event(s, matches[0])
            end = (ev.start_at + timedelta(minutes=duration)).astimezone(now.tzinfo)
        return self._apply(session, {"op": "edit", "changes": {"end_time": end.time()}, "event_id": matches[0]}, now)

    # --------------------------------------------------------------- queries
    def _ask(self, session: Session, u: Understanding, text: str, now: datetime) -> Reply:
        when = temporal.parse(text, now)
        first = when.date or when.range_start
        last = when.date or when.range_end
        if first is None:
            if re.search(r"\bnext\b", text.lower()):
                return self._search(session, u, text, now)
            first, last = now.date(), now.date() + timedelta(days=7)
            label = "in the next week"
        elif first == last:
            label = say_day(first, now.date())
        else:
            label = "in that period"
            if re.search(r"week", text.lower()):
                label = "next week" if "next" in text.lower() else "this week"
        begin = datetime.combine(first, time.min, now.tzinfo)
        end = datetime.combine(last + timedelta(days=1), time.min, now.tzinfo)
        with self.db.session() as s:
            found = [e for e in events_service.list_events(s, start=begin, end=end) if e.status != "cancelled"]
            items = []
            for ev in found[:6]:
                start = ev.start_at.astimezone(now.tzinfo)
                day = "" if first == last else f" {say_day(start.date(), now.date())}"
                items.append(f"{ev.title}{day} at {say_time(start.time())}")
            ids = [e.id for e in found]
        if not found:
            return Reply(f"You have nothing scheduled {label}.", action="listed")
        noun = "meeting" if len(found) == 1 else "meetings"
        message = f"You have {len(found)} {noun} {label}: {join_words(items)}."
        if len(found) > 6:
            message += f" And {len(found) - 6} more on your dashboard."
        session.last_event_id = ids[0] if len(ids) == 1 else None
        return Reply(message, action="listed", event_ids=ids)

    def _search(self, session: Session, u: Understanding, text: str, now: datetime) -> Reply:
        matches = self._find(session, u, text, now)
        if not matches and not (u.target or u.participants):
            with self.db.session() as s:
                upcoming = [e for e in events_service.list_events(s, start=now) if e.status == "scheduled"]
                matches = [upcoming[0].id] if upcoming else []
        if not matches:
            return Reply("I couldn't find any upcoming event matching that.", action="listed")
        session.last_event_id = matches[0] if len(matches) == 1 else None
        described = [self._describe(i, now) for i in matches[:5]]
        return Reply(f"I found {join_words(described)}.", action="listed", event_ids=matches)

    def _general(self, session: Session, u: Understanding, text: str, now: datetime) -> Reply:
        reply = u.reply or "I can schedule, move, find and cancel meetings, and remind you about them."
        # The model must never claim a calendar change that did not happen.
        if re.search(r"\b(i('ve| have)?\s+(scheduled|added|created|deleted|cancelled|moved|set)|has been (scheduled|added|deleted|set))\b", reply.lower()):
            reply = "I haven't changed anything. Try asking me to schedule, move or cancel a meeting."
        return Reply(reply)
