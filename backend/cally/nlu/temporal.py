"""Deterministic date, time, duration and reminder resolution.

The language model decides *what* the user wants; calendar arithmetic happens here
so that "next Monday" can never be hallucinated.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta

WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
MONTHS = ["january", "february", "march", "april", "may", "june",
          "july", "august", "september", "october", "november", "december"]
_UNITS = {
    "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7,
    "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13,
    "fourteen": 14, "fifteen": 15, "sixteen": 16, "seventeen": 17, "eighteen": 18, "nineteen": 19,
}
_TENS = {"twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "ninety": 90}
_ORDINALS = {
    "first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5, "sixth": 6, "seventh": 7,
    "eighth": 8, "ninth": 9, "tenth": 10, "eleventh": 11, "twelfth": 12, "thirteenth": 13,
    "fourteenth": 14, "fifteenth": 15, "sixteenth": 16, "seventeenth": 17, "eighteenth": 18,
    "nineteenth": 19, "twentieth": 20, "thirtieth": 30,
}
_MONTH = r"(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)"
_WEEKDAY = r"(monday|tuesday|wednesday|thursday|friday|saturday|sunday)"
_UNIT = r"(minutes?|mins?|hours?|hrs?|days?|weeks?)"


@dataclass
class Temporal:
    date: date | None = None
    start: time | None = None
    end: time | None = None
    duration: int | None = None  # minutes
    reminders: list[int] = field(default_factory=list)
    no_reminder: bool = False
    ambiguous_hour: tuple[int, int] | None = None  # (hour 1-11, minute): AM or PM?
    range_start: date | None = None  # for questions such as "this week"
    range_end: date | None = None  # inclusive
    shift: int | None = None  # "push it back by 30 minutes"
    error: str | None = None
    leftover: str = ""

    @property
    def has_when(self) -> bool:
        return bool(self.date or self.start or self.ambiguous_hour or self.shift)


def normalize(text: str) -> str:
    t = " " + text.lower().strip() + " "
    t = t.replace("’", "'")
    t = re.sub(r"\ba\.\s?m\.?(?=\W)", "am", t)
    t = re.sub(r"\bp\.\s?m\.?(?=\W)", "pm", t)
    t = re.sub(r"(?<=\d),(?=\d{3}\b)", "", t)
    # spoken numbers -> digits
    tens = "|".join(_TENS)
    ones = "one|two|three|four|five|six|seven|eight|nine"
    t = re.sub(rf"\b({tens})[\s-]({ones})\b", lambda m: str(_TENS[m[1]] + _UNITS[m[2]]), t)
    t = re.sub(rf"\b({tens})[\s-](first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\b",
               lambda m: f"{_TENS[m[1]] + _ORDINALS[m[2]]}th", t)
    t = re.sub(rf"\b({tens})\b", lambda m: str(_TENS[m[1]]), t)
    t = re.sub(r"\b(" + "|".join(_UNITS) + r")\b",
               lambda m: str(_UNITS[m[1]]) if m[1] != "one" or not _is_pronoun(t, m) else m[1], t)
    ordinal_alt = "|".join(_ORDINALS)
    t = re.sub(rf"\b({ordinal_alt})\b(?=\s+(?:of\s+)?{_MONTH}\b)", lambda m: f"{_ORDINALS[m[1]]}th", t)
    t = re.sub(rf"\b{_MONTH}\s+({ordinal_alt})\b", lambda m: f"{m[1]} {_ORDINALS[m[2]]}th", t)
    # fractions
    t = re.sub(r"\b(\d+) and a half hours?\b", lambda m: f"{int(m[1]) * 60 + 30} minutes", t)
    t = re.sub(r"\b(?:an|a) hour and a half\b", "90 minutes", t)
    t = re.sub(r"\bhalf (?:an|a) hour\b", "30 minutes", t)
    t = re.sub(r"\b(?:a )?quarter of an hour\b", "15 minutes", t)
    t = re.sub(r"\b(?:an|a) (hour|minute|day|week)\b", r"1 \1", t)
    t = re.sub(r"\ba couple of (hours|minutes|days|weeks)\b", r"2 \1", t)
    return _minute_forms(re.sub(r"\s+", " ", t))


def _minute_forms(t: str) -> str:
    """Rewrite the ways speech-to-text writes minutes ("7.8", "7 oh 8", "708") as "7:08"."""
    hour = r"(?<![\d.:/])(1[0-2]|[1-9])"
    meridiem = r"(?=\s*(?:am|pm)\b)"
    after = r"(\b(?:at|to|by|from)\s+)"
    not_amount = rf"(?![\d.:/]|\s*(?:%|{_UNIT}\b))"
    pad = lambda h, m: f"{h}:{int(m):02d}"
    t = re.sub(rf"{hour}\s+(?:oh|o|0)\s+([1-9])\b{not_amount}", lambda m: pad(m[1], m[2]), t)
    # followed by am/pm
    t = re.sub(rf"{hour}[.:]([0-9]){meridiem}", lambda m: pad(m[1], m[2]), t)
    t = re.sub(rf"{hour}([0-5]\d){meridiem}", lambda m: pad(m[1], m[2]), t)
    # introduced by "at", "to" and so on
    t = re.sub(rf"{after}{hour}(?:[.:]|\s)([0-9])\b{not_amount}", lambda m: m[1] + pad(m[2], m[3]), t)
    # the whole answer to "What time?"
    return re.sub(rf"^ {hour}[.:]([0-9]) $", lambda m: f" {pad(m[1], m[2])} ", t)


def _is_pronoun(text: str, match: re.Match) -> bool:
    """Keep "the first one" / "that one" as words."""
    before = text[: match.start()].rstrip()
    return before.endswith(("the", "that", "this", "first", "second", "third", "last"))


def _minutes(value: float, unit: str) -> int:
    unit = unit[0]
    return int(round(value * {"m": 1, "h": 60, "d": 1440, "w": 10080}[unit]))


class _Text:
    """Consumes matched phrases so later rules cannot re-read them."""

    def __init__(self, value: str):
        self.value = value

    def take(self, pattern: str) -> re.Match | None:
        match = re.search(pattern, self.value)
        if match:
            self.value = self.value[: match.start()] + " | " + self.value[match.end():]
        return match


def _reminders(t: _Text, out: Temporal) -> None:
    if t.take(r"\b(?:no reminders?(?: needed)?|without (?:a |any )?reminders?|don't remind me|do not remind me)\b"):
        out.no_reminder = True
    item = rf"\d+(?:\.\d+)?\s*{_UNIT}"
    chain = rf"{item}(?:\s*(?:,|and|,\s*and|&)\s*(?:\d+(?:\.\d+)?\s*{_UNIT}|\d+(?=\s*(?:,|and))))*"
    tail = r"\s*(?:before(?:hand)?|earlier|prior|in advance|ahead)(?:\s+(?:of\s+)?(?:the |that |my )?(?:meeting|event|call|appointment|it|that|time))?"
    intro = r"(?:(?:and\s+)?(?:please\s+)?(?:remind me|set (?:a |the )?reminders?|reminders?|alert me|notify me)(?:\s+(?:for|at|to|of))?\s+)?"
    while True:
        match = t.take(rf"{intro}\b({chain}){tail}\b")
        if not match:
            break
        for value, unit in re.findall(rf"(\d+(?:\.\d+)?)\s*{_UNIT}", match[1]):
            out.reminders.append(_minutes(float(value), unit))
    if t.take(r"\bremind me (?:at (?:the )?(?:start|time)|when it starts|on time)\b"):
        out.reminders.append(0)
    out.reminders = sorted(set(out.reminders), reverse=True)


def _durations(t: _Text, out: Temporal) -> None:
    match = t.take(rf"\b(?:for|lasting|duration(?: of)?)\s+(\d+(?:\.\d+)?)\s*{_UNIT}\b")
    if not match:
        match = t.take(rf"\b(\d+(?:\.\d+)?)[\s-]*(minute|hour)(?:-|\s+)long\b")
    if not match:
        match = t.take(r"\b(\d+)[\s-](minute|hour)(?=\s+(?:meeting|call|session|appointment))")
    if match:
        out.duration = _minutes(float(match[1]), match[2])
    match = t.take(rf"\b(?:push(?: it)?(?: back)?|postpone|delay|move|shift)\b[^|]*?\bby\s+(\d+)\s*{_UNIT}\b")
    if match:
        out.shift = _minutes(float(match[1]), match[2])
    else:
        match = t.take(rf"\b(?:prepone|bring(?: it)? forward|advance)\b[^|]*?\bby\s+(\d+)\s*{_UNIT}\b")
        if match:
            out.shift = -_minutes(float(match[1]), match[2])


def _month_number(name: str) -> int:
    return next(i + 1 for i, m in enumerate(MONTHS) if m.startswith(name[:3]))


def _calendar_date(out: Temporal, today: date, day: int, month: int, year: str | None) -> None:
    try:
        if year:
            out.date = date(int(year), month, day)
        else:
            out.date = date(today.year, month, day)
            if out.date < today:
                out.date = date(today.year + 1, month, day)
    except ValueError:
        out.error = "That date doesn't exist on the calendar."


def _dates(t: _Text, out: Temporal, today: date) -> None:
    if t.take(r"\bday after tomorrow\b"):
        out.date = today + timedelta(days=2)
    elif t.take(r"\btomorrow\b"):
        out.date = today + timedelta(days=1)
    elif t.take(r"\byesterday\b"):
        out.date = today - timedelta(days=1)
    elif t.take(r"\b(?:today|tonight)\b|\bthis (?=morning|afternoon|evening)"):
        out.date = today
    if out.date:
        return

    if m := t.take(r"\b(\d{4})-(\d{2})-(\d{2})\b"):
        return _calendar_date(out, today, int(m[3]), int(m[2]), m[1])
    if m := t.take(rf"\b(?:on )?(?:the )?(\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of )?{_MONTH}\b(?:,?\s*(20\d\d))?"):
        return _calendar_date(out, today, int(m[1]), _month_number(m[2]), m[3])
    if m := t.take(rf"\b{_MONTH}\s+(?:the )?(\d{{1,2}})(?:st|nd|rd|th)?\b(?!\s*(?::|am|pm))(?:,?\s*(20\d\d))?"):
        return _calendar_date(out, today, int(m[2]), _month_number(m[1]), m[3])
    if m := t.take(r"\b(\d{1,2})/(\d{1,2})(?:/(20\d\d))?\b"):  # Indian order: day/month
        return _calendar_date(out, today, int(m[1]), int(m[2]), m[3])

    if m := t.take(rf"\b(?:in|after)\s+(\d+)\s+(days?|weeks?)\b|\b(\d+)\s+(days?|weeks?)\s+(?:from now|later)\b"):
        amount, unit = (m[1], m[2]) if m[1] else (m[3], m[4])
        out.date = today + timedelta(days=int(amount) * (7 if unit.startswith("week") else 1))
        return

    if m := t.take(rf"\b(?:(next|this|coming|on)\s+(?:coming\s+)?)?{_WEEKDAY}\b"):
        ahead = (WEEKDAYS.index(m[2]) - today.weekday()) % 7
        if ahead == 0 and m[1] != "this":
            ahead = 7
        out.date = today + timedelta(days=ahead)
        if t.take(r"\b(?:of )?next week\b"):
            monday = today + timedelta(days=7 - today.weekday())
            out.date = monday + timedelta(days=WEEKDAYS.index(m[2]))
        return

    week_start = today - timedelta(days=today.weekday())
    if t.take(r"\bnext week\b"):
        out.range_start, out.range_end = week_start + timedelta(7), week_start + timedelta(13)
    elif t.take(r"\bthis week\b"):
        out.range_start, out.range_end = today, week_start + timedelta(6)
    elif t.take(r"\b(?:this |the )?weekend\b"):
        out.range_start, out.range_end = week_start + timedelta(5), week_start + timedelta(6)
    elif t.take(r"\bthis month\b"):
        next_month = (today.replace(day=28) + timedelta(days=4)).replace(day=1)
        out.range_start, out.range_end = today, next_month - timedelta(1)
    elif t.take(r"\bnext month\b"):
        first = (today.replace(day=28) + timedelta(days=4)).replace(day=1)
        after = (first.replace(day=28) + timedelta(days=4)).replace(day=1)
        out.range_start, out.range_end = first, after - timedelta(1)
    elif m := t.take(r"\b(?:on )?(?:the )?(\d{1,2})(?:st|nd|rd|th)\b"):
        day = int(m[1])
        month_start = today.replace(day=1)
        for _ in range(3):
            try:
                candidate = month_start.replace(day=day)
            except ValueError:
                candidate = None
            if candidate and candidate >= today:
                out.date = candidate
                return
            month_start = (month_start + timedelta(days=32)).replace(day=1)
        out.error = "That date doesn't exist on the calendar."


def _daypart(text: str) -> str | None:
    if re.search(r"\b(morning)\b", text):
        return "am"
    if re.search(r"\b(afternoon|evening|tonight|night)\b", text):
        return "pm"
    return None


def _resolve(hour: int, minute: int, meridiem: str | None, daypart: str | None, explicit24: bool):
    """Return (time, None) or (None, (hour, minute)) when AM/PM is unclear."""
    meridiem = meridiem or (daypart if 1 <= hour <= 12 else None)
    if meridiem:
        if not 1 <= hour <= 12:
            return None, None
        return time(hour % 12 + (12 if meridiem == "pm" else 0), minute), None
    if explicit24 or hour == 0 or hour > 12:
        return time(hour, minute), None
    if hour == 12:
        return time(12, minute), None
    return None, (hour, minute)


def _times(t: _Text, out: Temporal, now: datetime, daypart: str | None) -> None:
    if m := t.take(rf"\b(?:in|after)\s+(\d+)\s*(minutes?|mins?|hours?|hrs?)\b(?:\s+from now)?"):
        moment = (now + timedelta(minutes=_minutes(float(m[1]), m[2]))).replace(second=0, microsecond=0)
        out.start, out.date = moment.time(), moment.date()
        return
    if t.take(r"\b(?:at )?(?:12 )?(?:noon|midday)\b"):
        out.start = time(12, 0)
        return
    if t.take(r"\b(?:at )?(?:12 )?midnight\b"):
        out.start = time(0, 0)
        return

    clock_re = r"(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?"
    # ranges: "from 3 to 5 pm", "between 10 and 11 am", "3-4pm"
    m = t.take(rf"\b(?:from |between )?{clock_re}\s*(?:to|till|until|and|-)\s*{clock_re}(?=\W)(?!\s*{_UNIT})")
    if m and (m[3] or m[6]) and int(m[1]) <= 23 and int(m[4]) <= 23:
        end, _ = _resolve(int(m[4]), int(m[5] or 0), m[6], daypart, False)
        start_meridiem = m[3] or m[6]
        if not m[3] and m[6] and int(m[1]) % 12 > int(m[4]) % 12:
            start_meridiem = "am" if m[6] == "pm" else "pm"  # "11 to 1 pm"
        start, _ = _resolve(int(m[1]), int(m[2] or 0), start_meridiem, daypart, False)
        if start:
            out.start, out.end = start, end
            return
    elif m:
        t.value += " " + m[0]

    words = r"(half past|quarter past|quarter to)\s+(\d{1,2})\s*(am|pm)?"
    if m := t.take(rf"\b(?:at )?{words}\b"):
        hour = int(m[2])
        minute = {"half past": 30, "quarter past": 15, "quarter to": 45}[m[1]]
        if m[1] == "quarter to":
            hour = hour - 1 or 12
        out.start, out.ambiguous_hour = _resolve(hour, minute, m[3], daypart, False)
        return

    patterns = [
        (r"\b(\d{1,2})(?:[:.\s](\d{2}))?\s*(am|pm)\b", False),
        (r"\b([01]?\d|2[0-3]):([0-5]\d)()\b", True),
        (r"\b(\d{3,4})\s*hours\b", True),
        (r"\b(?:at|to|by|@)\s+(\d{1,2})(?:[:.]([0-5]\d))?()(?:\s*o'?\s?clock)?\b(?!\s*(?:%|people|persons|st\b|nd\b|rd\b|th\b|" + _UNIT + r"))", False),
        (r"\b(\d{1,2})()()\s*o'?\s?clock\b", False),
    ]
    for index, (pattern, explicit24) in enumerate(patterns):
        m = t.take(pattern)
        if not m:
            continue
        if index == 2:
            digits = m[1].zfill(4)
            hour, minute, meridiem = int(digits[:2]), int(digits[2:]), None
        else:
            hour, minute, meridiem = int(m[1]), int(m[2] or 0), m[3] or None
        if hour > 23 or minute > 59:
            out.error = "That time doesn't look valid."
            return
        # "17:00" is unambiguous; "3:30" without am/pm is not.
        explicit = explicit24 and (index == 2 or hour > 12 or m[1].startswith("0"))
        out.start, out.ambiguous_hour = _resolve(hour, minute, meridiem, daypart, explicit)
        if not out.start and not out.ambiguous_hour:
            out.error = "That time doesn't look valid."
        return


def parse(text: str, now: datetime, *, bare_time: bool = False) -> Temporal:
    """Resolve temporal phrases in `text` relative to the aware local `now`.

    `bare_time` accepts "5" or "5 30" as a time (answer to "What time?").
    """
    out = Temporal()
    normalized = normalize(text)
    t = _Text(normalized)
    _reminders(t, out)
    _durations(t, out)
    daypart = _daypart(t.value)
    _dates(t, out, now.date())
    _times(t, out, now, daypart)
    if bare_time and not (out.start or out.ambiguous_hour):
        m = re.search(r"^\W*(\d{1,2})(?:[:.\s]([0-5]\d))?\W*$", t.value.replace("|", " "))
        if m and int(m[1]) <= 23:
            out.start, out.ambiguous_hour = _resolve(int(m[1]), int(m[2] or 0), None, daypart, False)
    out.leftover = " ".join(t.value.replace("|", " ").split())
    return out


def parse_offsets(text: str) -> tuple[list[int], bool]:
    """Answer to "Should I remind you?". Returns (offsets, declined)."""
    normalized = normalize(text)
    if re.search(r"\b(no|nope|nah|none|don't|do not|not needed|skip)\b", normalized):
        return [], True
    offsets = [_minutes(float(v), u) for v, u in re.findall(rf"(\d+(?:\.\d+)?)\s*{_UNIT}", normalized)]
    return sorted(set(offsets), reverse=True), False
