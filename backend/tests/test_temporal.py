from datetime import date, time

import pytest

from cally.nlu import temporal
from conftest import NOW


@pytest.mark.parametrize("text,expected", [
    ("tomorrow at 3 PM", date(2026, 3, 11)),
    ("day after tomorrow", date(2026, 3, 12)),
    ("next Monday", date(2026, 3, 16)),
    ("on Friday", date(2026, 3, 13)),
    ("next Tuesday", date(2026, 3, 17)),
    ("on 15th December", date(2026, 12, 15)),
    ("December 15", date(2026, 12, 15)),
    ("fifteenth December", date(2026, 12, 15)),
    ("on 5th January", date(2027, 1, 5)),
    ("on 25/03", date(2026, 3, 25)),
    ("in three days", date(2026, 3, 13)),
    ("on the 20th", date(2026, 3, 20)),
    ("2026-04-01", date(2026, 4, 1)),
    ("Monday next week", date(2026, 3, 16)),
])
def test_dates(text, expected):
    assert temporal.parse(text, NOW).date == expected


@pytest.mark.parametrize("text,expected", [
    ("at 3 PM", time(15, 0)),
    ("at 3 p.m.", time(15, 0)),
    ("at 3:30pm", time(15, 30)),
    ("at 15:45", time(15, 45)),
    ("at noon", time(12, 0)),
    ("tomorrow morning at 9", time(9, 0)),
    ("in the evening at 7", time(19, 0)),
    ("at half past four pm", time(16, 30)),
    ("at quarter to 5 pm", time(16, 45)),
    ("at four thirty pm", time(16, 30)),
    ("Shift the meeting to 5 PM", time(17, 0)),
])
def test_times(text, expected):
    assert temporal.parse(text, NOW).start == expected


def test_hour_without_meridiem_is_ambiguous():
    result = temporal.parse("tomorrow at 3", NOW)
    assert result.start is None and result.ambiguous_hour == (3, 0)


def test_ranges_and_duration():
    result = temporal.parse("tomorrow from 3 to 5 pm", NOW)
    assert (result.start, result.end) == (time(15), time(17))
    assert temporal.parse("11 to 1 pm", NOW).start == time(11)
    assert temporal.parse("tomorrow at 4 pm for 45 minutes", NOW).duration == 45


@pytest.mark.parametrize("text,offsets", [
    ("Remind me 2 hours before", [120]),
    ("remind me one hour before the meeting", [60]),
    ("remind me half an hour before", [30]),
    ("one day, one hour and 10 minutes before", [1440, 60, 10]),
    ("remind me 1 day before and 15 minutes before", [1440, 15]),
    ("remind me an hour and a half before", [90]),
])
def test_reminders(text, offsets):
    result = temporal.parse(text, NOW)
    assert result.reminders == offsets
    assert result.start is None and result.date is None


def test_reminder_does_not_swallow_event_time():
    result = temporal.parse("Meet Rahul tomorrow at 4 PM and remind me 1 hour before", NOW)
    assert (result.date, result.start, result.reminders) == (date(2026, 3, 11), time(16), [60])


def test_relative_start_and_shift():
    result = temporal.parse("call mom in 2 hours", NOW)
    assert (result.date, result.start) == (NOW.date(), time(12))
    assert temporal.parse("push it back by 30 minutes", NOW).shift == 30


def test_invalid_date_and_ranges():
    assert temporal.parse("on 31st February", NOW).error
    week = temporal.parse("what is on next week", NOW)
    assert (week.range_start, week.range_end) == (date(2026, 3, 16), date(2026, 3, 22))


def test_offset_answers():
    assert temporal.parse_offsets("One hour before.") == ([60], False)
    assert temporal.parse_offsets("no thanks") == ([], True)


@pytest.mark.parametrize("said,hour,minute", [
    ("at 7.8 pm", 19, 8), ("at 7.08 pm", 19, 8), ("at 7:08 PM", 19, 8), ("at 7.12 p.m.", 19, 12),
    ("at seven oh eight pm", 19, 8), ("at seven eight pm", 19, 8), ("at seven twelve pm", 19, 12),
    ("at 708 pm", 19, 8), ("at 1208 pm", 12, 8), ("7.8 pm", 19, 8), ("at 8 pm", 20, 0),
])
def test_minutes_are_not_mistaken_for_the_hour(said, hour, minute):
    result = temporal.parse(f"schedule a meeting tomorrow {said}", NOW)
    assert result.start == time(hour, minute), (said, result)


def test_short_minutes_in_a_bare_answer_and_not_in_amounts():
    assert temporal.parse("7.8", NOW, bare_time=True).ambiguous_hour == (7, 8)
    assert temporal.parse("move it to 7.8", NOW).ambiguous_hour == (7, 8)
    assert temporal.parse("meeting at 3 pm for 1.5 hours", NOW).duration == 90
