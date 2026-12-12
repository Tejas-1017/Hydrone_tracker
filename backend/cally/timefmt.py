"""Human phrasing shared by the assistant and reminders."""

from __future__ import annotations

from datetime import date, time


def say_time(t: time) -> str:
    hour = t.hour % 12 or 12
    suffix = "AM" if t.hour < 12 else "PM"
    return f"{hour} {suffix}" if t.minute == 0 else f"{hour}:{t.minute:02d} {suffix}"


def say_day(day: date, today: date) -> str:
    delta = (day - today).days
    if delta == 0:
        return "today"
    if delta == 1:
        return "tomorrow"
    if delta == -1:
        return "yesterday"
    if 1 < delta < 7:
        return f"on {day:%A}"
    text = f"on {day:%A}, {day.day} {day:%B}"
    return text if day.year == today.year else f"{text} {day.year}"


def say_duration(minutes: int) -> str:
    if minutes == 0:
        return "0 minutes"
    parts = []
    days, minutes = divmod(minutes, 1440)
    hours, minutes = divmod(minutes, 60)
    for value, unit in ((days, "day"), (hours, "hour"), (minutes, "minute")):
        if value:
            parts.append(f"{value} {unit}{'s' if value != 1 else ''}")
    return " and ".join(parts)


def join_words(items: list[str]) -> str:
    if len(items) <= 1:
        return "".join(items)
    return ", ".join(items[:-1]) + " and " + items[-1]
