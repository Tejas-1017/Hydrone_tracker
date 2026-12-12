"""End-to-end understanding with the real local model. Skipped if Ollama is not available."""

import pytest

from cally.nlu.assistant import Assistant
from cally.nlu.llm import LLM
from cally.schemas import EventCreate
from cally.services import events

pytestmark = pytest.mark.skipif(
    not LLM("ollama", "http://127.0.0.1:11434", "llama3.2:3b").health()["ok"],
    reason="Ollama with llama3.2:3b is not running",
)

INTENT_CASES = [
    ("Schedule a meeting with Rahul tomorrow at 3 PM.", "create_event"),
    ("I have a dentist appointment on Friday at 5 pm", "create_event"),
    ("Book a call with Priya next Monday at 11 am", "create_event"),
    ("Move my Rahul meeting to 5 PM.", "reschedule_event"),
    ("Shift the design review to Thursday", "reschedule_event"),
    ("Postpone my dentist appointment by one hour", "reschedule_event"),
    ("Cancel my meeting with Rahul.", "delete_event"),
    ("Delete the budget review", "delete_event"),
    ("What meetings do I have tomorrow?", "ask_calendar"),
    ("Am I free on Friday?", "ask_calendar"),
    ("When is my meeting with Priya?", "search_events"),
    ("Change the reminder for my project meeting to 30 minutes before.", "set_reminder"),
    ("Rename the design review to sprint planning", "edit_event"),
    ("Hello, what can you do?", "general"),
]


def llm():
    return LLM("ollama", "http://127.0.0.1:11434", "llama3.2:3b")


@pytest.mark.parametrize("text,intent", INTENT_CASES)
def test_intent(text, intent):
    assert llm().understand(text).intent == intent


def listing(db):
    with db.session() as s:
        return [events.serialize(e, "Asia/Kolkata") for e in events.list_events(s)]


def test_create_conversation(db):
    bot = Assistant(db)
    assert "about" in bot.handle("Schedule a meeting with Rahul tomorrow at 3 PM.").text
    assert "remind" in bot.handle("Discuss our new AI project.").text
    assert bot.handle("One hour before.").action == "created"
    [ev] = listing(db)
    assert (ev["date"], ev["start_time"], ev["participants"]) == ("2026-03-11", "15:00", ["Rahul"])
    assert "project" in ev["title"].lower()

    assert "5 PM" in bot.handle("Move my Rahul meeting to 5 PM.").text
    assert bot.handle("Yes.").action == "updated"
    assert listing(db)[0]["start_time"] == "17:00"

    assert "1 meeting tomorrow" in bot.handle("What meetings do I have tomorrow?").text

    assert bot.handle("Change the reminder for my project meeting to 30 minutes before.").action == "updated"
    assert [r["offset_minutes"] for r in listing(db)[0]["reminders"]] == [30]

    assert "delete" in bot.handle("Cancel my meeting with Rahul.").text
    assert bot.handle("Yes").action == "deleted"
    assert listing(db) == []


def test_single_sentence_create(db):
    reply = Assistant(db).handle(
        "Schedule a meeting with Rahul tomorrow at 4 PM. We need to discuss the AI project "
        "architecture and divide the work. Remind me one hour before.")
    assert reply.action == "created", reply.text
    [ev] = listing(db)
    assert ev["start_time"] == "16:00" and ev["participants"] == ["Rahul"]
    assert "architecture" in ev["description"].lower()
    assert [r["offset_minutes"] for r in ev["reminders"]] == [60]


def test_rename_and_search(db):
    with db.session() as s:
        events.create_event(s, EventCreate(title="Design review", date="2026-03-12", start_time="11:00"))
    bot = Assistant(db)
    assert bot.handle("Rename the design review to sprint planning").action == "updated"
    assert listing(db)[0]["title"].lower() == "sprint planning"
    assert "sprint planning" in bot.handle("When is my sprint planning?").text.lower()
