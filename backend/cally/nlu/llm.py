"""Language-model understanding with schema-constrained JSON output."""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import subprocess

import httpx
from pydantic import BaseModel, Field, ValidationError, field_validator

log = logging.getLogger("cally.llm")

INTENTS = [
    "create_event", "reschedule_event", "edit_event", "delete_event",
    "search_events", "ask_calendar", "set_reminder", "general",
]


class LLMUnavailable(Exception):
    pass


class Understanding(BaseModel):
    intent: str
    title: str = ""
    participants: list[str] = Field(default_factory=list)
    description: str = ""
    location: str = ""
    meeting_link: str = ""
    target: str = ""
    new_title: str = ""
    reply: str = ""

    @field_validator("intent")
    @classmethod
    def _intent(cls, value):
        if value not in INTENTS:
            raise ValueError("unknown intent")
        return value

    @field_validator("title", "description", "location", "meeting_link", "target", "new_title", "reply", mode="before")
    @classmethod
    def _text(cls, value):
        value = "" if value is None else str(value).strip()
        return "" if value.lower() in {"null", "none", "n/a", "unknown", "not specified"} else value[:1000]

    @field_validator("participants", mode="before")
    @classmethod
    def _list(cls, value):
        return [str(v) for v in (value or []) if str(v).strip()]


SCHEMA = {
    "type": "object",
    "properties": {
        "intent": {"type": "string", "enum": INTENTS},
        "title": {"type": "string"},
        "participants": {"type": "array", "items": {"type": "string"}},
        "description": {"type": "string"},
        "location": {"type": "string"},
        "meeting_link": {"type": "string"},
        "target": {"type": "string"},
        "new_title": {"type": "string"},
        "reply": {"type": "string"},
    },
    "required": ["intent", "title", "participants", "description", "location", "meeting_link", "target", "new_title", "reply"],
}

SYSTEM = """You convert one request to a calendar assistant into JSON. Never invent information. Use "" or [] for anything the user did not say. Do not work out dates or times; another component does that.

intent:
- create_event: put something new on the calendar (schedule, add, book, set up, "I have a ... on ...").
- reschedule_event: change the date or time of an existing event (move, shift, postpone, prepone, reschedule).
- edit_event: change other details of an existing event (rename, location, description, people, link).
- delete_event: remove or cancel an existing event.
- set_reminder: add or change the reminder of an event that already exists.
- search_events: find a particular event ("when is my meeting with Priya?", "find the budget review").
- ask_calendar: what is on the schedule for a period ("what do I have tomorrow?", "am I free on Friday?").
- general: anything else (greetings, questions about you).

Fields:
- title: short name for a NEW event, without dates, times or the words "schedule"/"remind".
- participants: names of other people mentioned. Never "me", "I" or "Buddy".
- description: what the event is about, only if the user said it.
- target: words that identify the EXISTING event (person or topic), e.g. "Rahul", "project", "dentist".
- new_title: only when renaming.
- reply: only for general: one or two short friendly sentences. You can only manage the calendar and reminders."""

EXAMPLES = [
    ("Schedule a meeting with Rahul tomorrow at 4 PM. We need to discuss the AI project architecture and divide the work. Remind me one hour before.",
     {"intent": "create_event", "title": "AI Project Discussion", "participants": ["Rahul"], "description": "Discuss the AI project architecture and divide the work"}),
    ("schedule a meeting with Neha on Friday at 11 am",
     {"intent": "create_event", "title": "Meeting with Neha", "participants": ["Neha"]}),
    ("Move my Rahul meeting to 5 PM", {"intent": "reschedule_event", "target": "Rahul"}),
    ("Cancel my meeting with Priya", {"intent": "delete_event", "target": "Priya"}),
    ("Change the reminder for my project meeting to 30 minutes before", {"intent": "set_reminder", "target": "project"}),
    ("What meetings do I have tomorrow?", {"intent": "ask_calendar"}),
    ("When is my dentist appointment?", {"intent": "search_events", "target": "dentist"}),
    ("Change the location of the design review to Room 4", {"intent": "edit_event", "target": "design review", "location": "Room 4"}),
    ("hello how are you", {"intent": "general", "reply": "I'm doing well. What would you like on your calendar?"}),
]


def _full(partial: dict) -> dict:
    base = {key: ([] if key == "participants" else "") for key in SCHEMA["required"]}
    base.update(partial)
    return base


class LLM:
    def __init__(self, provider: str, base_url: str, model: str, timeout: float = 180.0):
        self.provider = provider
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.timeout = timeout

    def _chat(self, messages: list[dict], schema: dict) -> str:
        try:
            if self.provider == "ollama":
                response = httpx.post(
                    f"{self.base_url}/api/chat",
                    json={
                        "model": self.model, "messages": messages, "format": schema, "stream": False,
                        "keep_alive": "30m", "options": {"temperature": 0, "num_ctx": 2048, "num_predict": 300},
                    },
                    timeout=self.timeout,
                )
                if response.status_code == 404:
                    raise LLMUnavailable(f"The model {self.model} is not installed. Run: ollama pull {self.model}")
                response.raise_for_status()
                return response.json()["message"]["content"]
            key = os.environ.get("CALLY_LLM_API_KEY", "")
            response = httpx.post(
                f"{self.base_url}/chat/completions",
                headers={"Authorization": f"Bearer {key}"} if key else {},
                json={"model": self.model, "messages": messages, "temperature": 0,
                      "response_format": {"type": "json_object"}},
                timeout=self.timeout,
            )
            response.raise_for_status()
            return response.json()["choices"][0]["message"]["content"]
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            log.error("language model request failed: %s", exc)
            raise LLMUnavailable("I can't reach the language model. Check that Ollama is running.") from exc

    def understand(self, text: str, context: str = "") -> Understanding:
        messages = [{"role": "system", "content": SYSTEM}]
        for user, answer in EXAMPLES:
            messages.append({"role": "user", "content": user})
            messages.append({"role": "assistant", "content": json.dumps(_full(answer))})
        content = f"{text}"
        if context:
            messages[0]["content"] += f"\n\nPreviously discussed event: {context}. Words like \"it\" or \"that\" refer to it."
        messages.append({"role": "user", "content": content})
        for _attempt in range(2):
            raw = self._chat(messages, SCHEMA)
            try:
                result = Understanding.model_validate_json(raw)
                # "When is ..." asks about one particular event, which small models often miss.
                if result.intent == "ask_calendar" and re.match(r"\s*when(?:'s| is| am i meeting)\b", text, re.I):
                    result.intent = "search_events"
                    result.target = result.target or text
                return result
            except (ValidationError, ValueError) as exc:
                log.warning("invalid model output: %s", exc)
        raise LLMUnavailable("The language model gave an unusable answer. Please rephrase.")

    def health(self) -> dict:
        if self.provider != "ollama":
            return {"ok": bool(os.environ.get("CALLY_LLM_API_KEY")), "detail": "cloud provider (key from CALLY_LLM_API_KEY)"}
        try:
            response = httpx.get(f"{self.base_url}/api/tags", timeout=4)
            response.raise_for_status()
            names = [m["name"] for m in response.json().get("models", [])]
        except (httpx.HTTPError, ValueError, KeyError):
            return {"ok": False, "detail": "Ollama is not running"}
        wanted = self.model if ":" in self.model else f"{self.model}:latest"
        if wanted not in names:
            return {"ok": False, "detail": f"Model missing: run `ollama pull {self.model}`"}
        return {"ok": True, "detail": f"Ollama with {self.model}"}

    def warm_up(self) -> None:
        try:
            self.understand("hello")
        except LLMUnavailable as exc:
            log.warning("model warm-up failed: %s", exc)


def start_ollama_if_needed(base_url: str) -> None:
    try:
        httpx.get(f"{base_url.rstrip('/')}/api/tags", timeout=2)
        return
    except httpx.HTTPError:
        pass
    exe = shutil.which("ollama")
    if exe and ("127.0.0.1" in base_url or "localhost" in base_url):
        subprocess.Popen(
            [exe, "serve"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        log.info("started ollama serve")
