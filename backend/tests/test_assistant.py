"""Conversation workflows with a scripted model, so they are deterministic.

test_live_llm.py runs the same workflows against the real Ollama model.
"""

from datetime import date, time

from cally.nlu.assistant import Assistant
from cally.nlu.llm import LLMUnavailable, Understanding
from cally.schemas import EventCreate
from cally.services import events


class ScriptedLLM:
    def __init__(self, answers):
        self.answers = answers

    def understand(self, text, context=""):
        return Understanding(**self.answers[text])


def assistant_for(db, answers):
    return Assistant(db, llm_factory=lambda settings: ScriptedLLM(answers))


def all_events(db):
    with db.session() as s:
        return [events.serialize(e, "Asia/Kolkata") for e in events.list_events(s)]


def add(db, title, start=time(15), day=date(2026, 3, 11), people=()):
    with db.session() as s:
        events.create_event(s, EventCreate(title=title, date=day, start_time=start, participants=list(people)))


def test_create_with_follow_ups(db):
    first = "schedule a meeting with Rahul tomorrow at 3 PM."
    bot = assistant_for(db, {first: {"intent": "create_event", "title": "Meeting with Rahul",
                                     "participants": ["Rahul"], "description": "Quarterly budget"}})
    reply = bot.handle(first)
    assert reply.text == "What should the meeting be about?"  # invented description was dropped
    assert all_events(db) == []
    assert "remind" in bot.handle("Discuss our new AI project.").text
    reply = bot.handle("One hour before.")
    assert reply.action == "created"
    assert "tomorrow at 3 PM" in reply.text and "remind you at 2 PM" in reply.text
    [ev] = all_events(db)
    assert ev["title"] == "New AI Project" or "AI Project" in ev["title"]
    assert (ev["date"], ev["start_time"], ev["participants"]) == ("2026-03-11", "15:00", ["Rahul"])
    assert [r["offset_minutes"] for r in ev["reminders"]] == [60]


def test_complete_request_creates_immediately(db):
    text = ("Schedule a meeting with Rahul tomorrow at 4 PM. We need to discuss the AI project "
            "architecture and divide the work. Remind me one hour before.")
    bot = assistant_for(db, {text: {"intent": "create_event", "title": "AI Project Discussion",
                                    "participants": ["Rahul"],
                                    "description": "Discuss the AI project architecture and divide the work"}})
    assert bot.handle(text).action == "created"
    [ev] = all_events(db)
    assert (ev["title"], ev["start_time"]) == ("AI Project Discussion", "16:00")


def test_asks_for_missing_date_time_and_meridiem(db):
    text = "book a dentist appointment"
    bot = assistant_for(db, {text: {"intent": "create_event", "title": "Dentist appointment"}})
    assert "day" in bot.handle(text).text.lower()
    assert "time" in bot.handle("Friday").text.lower()
    assert "AM or" in bot.handle("5").text
    assert "remind" in bot.handle("PM").text.lower()
    assert bot.handle("no").action == "created"
    [ev] = all_events(db)
    assert (ev["date"], ev["start_time"], ev["reminders"]) == ("2026-03-13", "17:00", [])


def test_reschedule_needs_confirmation(db):
    add(db, "Meeting with Rahul", people=["Rahul"])
    text = "Move my Rahul meeting to 5 PM."
    bot = assistant_for(db, {text: {"intent": "reschedule_event", "target": "Rahul"}})
    reply = bot.handle(text)
    assert "move it to 5 PM" in reply.text
    assert all_events(db)[0]["start_time"] == "15:00"
    assert bot.handle("Yes.").action == "updated"
    assert all_events(db)[0]["start_time"] == "17:00"


def test_confirmation_can_be_corrected_or_refused(db):
    add(db, "Meeting with Rahul", people=["Rahul"])
    text = "shift the Rahul meeting to 5 PM"
    bot = assistant_for(db, {text: {"intent": "reschedule_event", "target": "Rahul"}})
    bot.handle(text)
    assert "6 PM" in bot.handle("no, make it 6 PM").text
    bot.handle("no")
    assert all_events(db)[0]["start_time"] == "15:00"


def test_delete_requires_confirmation(db):
    add(db, "Meeting with Rahul", people=["Rahul"])
    text = "Cancel my meeting with Rahul."
    bot = assistant_for(db, {text: {"intent": "delete_event", "target": "Rahul"}})
    assert "delete" in bot.handle(text).text
    assert len(all_events(db)) == 1
    assert bot.handle("yes").action == "deleted"
    assert all_events(db) == []


def test_multiple_matches_ask_which(db):
    add(db, "Meeting with Rahul", people=["Rahul"])
    add(db, "Lunch with Rahul", start=time(13), day=date(2026, 3, 13), people=["Rahul"])
    text = "cancel my meeting with Rahul"
    bot = assistant_for(db, {text: {"intent": "delete_event", "target": "Rahul"}})
    reply = bot.handle(text)
    assert len(reply.options) == 2 and len(all_events(db)) == 2
    bot.handle("the second one")
    bot.handle("yes")
    assert [e["title"] for e in all_events(db)] == ["Meeting with Rahul"]


def test_calendar_question(db):
    add(db, "Standup", start=time(9))
    add(db, "Design review")
    text = "What meetings do I have tomorrow?"
    bot = assistant_for(db, {text: {"intent": "ask_calendar"}})
    reply = bot.handle(text)
    assert reply.text == "You have 2 meetings tomorrow: Standup at 9 AM and Design review at 3 PM."


def test_change_reminder(db):
    add(db, "Project sync")
    text = "Change the reminder for my project meeting to 30 minutes before."
    bot = assistant_for(db, {text: {"intent": "set_reminder", "target": "project"}})
    assert bot.handle(text).action == "updated"
    assert [r["offset_minutes"] for r in all_events(db)[0]["reminders"]] == [30]


def test_abort_and_new_command_interrupt_follow_up(db):
    create, ask = "schedule a meeting", "what do I have today"
    bot = assistant_for(db, {create: {"intent": "create_event"}, ask: {"intent": "ask_calendar"}})
    bot.handle(create)
    assert "unchanged" in bot.handle("never mind").text
    bot.handle(create)
    assert "nothing scheduled today" in bot.handle(ask).text


def test_model_cannot_claim_success_and_outage_is_reported(db):
    bot = assistant_for(db, {"hi": {"intent": "general", "reply": "I have scheduled your meeting."}})
    assert "haven't changed" in bot.handle("hi").text

    class Down:
        def understand(self, *_):
            raise LLMUnavailable("I can't reach the language model.")

    broken = Assistant(db, llm_factory=lambda s: Down())
    assert "can't reach" in broken.handle("schedule something").text
    assert all_events(db) == []
