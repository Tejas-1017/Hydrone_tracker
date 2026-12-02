const { z } = require('zod');
const { and, count, eq, inArray } = require('drizzle-orm');
const { db, t, first, withId, withIds } = require('../db');
const { notify } = require('./notify');
const zoom = require('./zoom');
const { HttpError } = require('./http');
const { DAY_MS, localDate, isTimeZone } = require('./dates');
const clock = require('./clock');

const HOUR_MS = 3600 * 1000;
const WEEK_MS = 7 * DAY_MS;

const meetingFields = z.strictObject({
  createZoom: z.boolean().default(false),
  title: z.string().trim().min(1).max(200),
  // https only, so a stored link can never run script when clicked.
  link: z
    .url({ protocol: /^https$/, error: 'Paste a full link starting with https://' })
    .max(1000)
    .optional(),
  notes: z.string().trim().max(2000).default(''),
  startsAt: z.iso.datetime({ offset: true }),
  timezone: z.string().refine(isTimeZone, 'Unknown time zone'),
  repeat: z.enum(['none', 'weekly']),
  until: z.iso.date().nullable().default(null),
  attendeeIds: z.array(z.uuid()).min(1, 'Choose at least one person').max(100),
});
const meetingSchema = meetingFields.refine((m) => m.createZoom || m.link, {
  path: ['link'],
  message: 'Paste the meeting link',
});

/**
 * The next time the meeting happens at or after `from`, or null. Weekly meetings
 * are exactly 7 x 24h apart, so a daylight-saving change can shift the hour.
 */
function nextOccurrence(meeting, from) {
  if (meeting.status === 'cancelled') return null;
  const start = meeting.startsAt.getTime();
  if (meeting.repeat === 'none') return start >= from.getTime() ? meeting.startsAt : null;
  const weeks = Math.max(0, Math.ceil((from.getTime() - start) / WEEK_MS));
  const next = new Date(start + weeks * WEEK_MS);
  if (meeting.until && localDate(next, meeting.timezone) > meeting.until) return null;
  return next;
}

const everyone = (m) => [...new Set([m.organiserId, ...m.attendeeIds].map(String))];

function describe(meeting, when) {
  const time = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: meeting.timezone,
  }).format(when);
  return `${time} (${meeting.timezone})\nJoin: ${meeting.link}`;
}

async function tellEveryone(meeting, subject, text) {
  for (const id of everyone(meeting)) await notify(id, subject, text);
}

async function checkInput(input) {
  const wanted = [...new Set(input.attendeeIds)];
  const [{ found }] = await db
    .select({ found: count() })
    .from(t.users)
    .where(inArray(t.users.id, wanted));
  if (found !== wanted.length) {
    throw new HttpError(404, 'One of those people was not found');
  }
  const startsAt = new Date(input.startsAt);
  if (startsAt <= clock.now()) throw new HttpError(400, 'Pick a time in the future');
  if (
    input.repeat === 'weekly' &&
    input.until &&
    input.until < localDate(startsAt, input.timezone)
  ) {
    throw new HttpError(400, 'The last day is before the first meeting');
  }
  return {
    ...input,
    startsAt,
    until: input.repeat === 'weekly' ? input.until : null,
  };
}

const weekly = (m) => (m.repeat === 'weekly' ? 'Repeats every week.\n' : '');

async function create(organiser, input) {
  const { createZoom, ...details } = await checkInput(input);
  let zoomMeeting = null;
  if (createZoom) {
    if (!zoom.isConfigured()) throw new HttpError(400, 'Zoom is not connected yet');
    zoomMeeting = await zoom.createMeeting(details);
  }
  let meeting;
  try {
    const [row] = await db
      .insert(t.workMeetings)
      .values({
        ...details,
        ...(zoomMeeting && {
          link: zoomMeeting.joinUrl,
          zoomMeetingId: String(zoomMeeting.id),
        }),
        organiserId: organiser.id,
      })
      .returning();
    meeting = withId(row);
  } catch (err) {
    if (zoomMeeting) await zoom.deleteMeeting(zoomMeeting.id).catch(() => {});
    throw err;
  }
  await tellEveryone(
    meeting,
    `Meeting scheduled: ${meeting.title}`,
    `${weekly(meeting)}${describe(meeting, meeting.startsAt)}`,
  );
  return meeting;
}

async function update(id, input) {
  const { createZoom, ...details } = await checkInput(input);
  const current = first(
    await db
      .select()
      .from(t.workMeetings)
      .where(and(eq(t.workMeetings.id, id), eq(t.workMeetings.status, 'active'))),
  );
  if (!current) throw new HttpError(409, 'This meeting is cancelled');
  if (current.zoomMeetingId) {
    // Zoom first: if it refuses, nothing here changes.
    await zoom.updateMeeting(current.zoomMeetingId, details);
    details.link = current.link;
  } else if (createZoom) {
    throw new HttpError(400, 'Schedule a new meeting to create it in Zoom');
  }
  const meeting = first(
    await db
      .update(t.workMeetings)
      .set({ ...details, updatedAt: new Date() })
      .where(and(eq(t.workMeetings.id, id), eq(t.workMeetings.status, 'active')))
      .returning(),
  );
  if (!meeting) throw new HttpError(409, 'This meeting is cancelled');
  await tellEveryone(
    meeting,
    `Meeting changed: ${meeting.title}`,
    `${weekly(meeting)}${describe(meeting, meeting.startsAt)}`,
  );
  return meeting;
}

async function cancel(id) {
  const meeting = first(
    await db
      .update(t.workMeetings)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(and(eq(t.workMeetings.id, id), eq(t.workMeetings.status, 'active')))
      .returning(),
  );
  if (!meeting) throw new HttpError(409, 'This meeting is already cancelled');
  if (meeting.zoomMeetingId) {
    await zoom.deleteMeeting(meeting.zoomMeetingId).catch(() => {
      console.error('Cancelled here, but delete the meeting in Zoom by hand.');
    });
  }
  await tellEveryone(
    meeting,
    `Meeting cancelled: ${meeting.title}`,
    'It will not take place.',
  );
  return meeting;
}

/**
 * Job: reminds the organiser and attendees a day before and an hour before.
 * Safe to re-run: each person gets each reminder once per channel.
 */
async function remindDueMeetings() {
  const now = clock.now();
  let sent = 0;
  const active = withIds(
    await db.select().from(t.workMeetings).where(eq(t.workMeetings.status, 'active')),
  );
  for (const meeting of active) {
    const when = nextOccurrence(meeting, now);
    if (!when) continue;
    const away = when - now;
    if (away > DAY_MS) continue;
    const [kind, lead] =
      away <= HOUR_MS ? ['1h', 'within 1 hour'] : ['24h', 'within 24 hours'];
    for (const id of everyone(meeting)) {
      sent += await notify(
        id,
        `Reminder: ${meeting.title} is ${lead}`,
        describe(meeting, when),
        { onceKey: `meet:${meeting.id}:${when.toISOString()}:${kind}` },
      );
    }
  }
  return sent;
}

module.exports = {
  meetingSchema,
  nextOccurrence,
  create,
  update,
  cancel,
  remindDueMeetings,
};
