const { z } = require('zod');
const WorkMeeting = require('../models/WorkMeeting');
const User = require('../models/User');
const { notify } = require('./notify');
const { HttpError } = require('./http');
const { DAY_MS, localDate, isTimeZone } = require('./dates');
const clock = require('./clock');

const HOUR_MS = 3600 * 1000;
const WEEK_MS = 7 * DAY_MS;

const meetingSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  // https only, so a stored link can never run script when clicked.
  link: z
    .url({ protocol: /^https$/, error: 'Paste a full link starting with https://' })
    .max(1000),
  notes: z.string().trim().max(2000).default(''),
  startsAt: z.iso.datetime({ offset: true }),
  timezone: z.string().refine(isTimeZone, 'Unknown time zone'),
  repeat: z.enum(['none', 'weekly']),
  until: z.iso.date().nullable().default(null),
  attendeeIds: z
    .array(z.string().regex(/^[a-f\d]{24}$/i))
    .min(1, 'Choose at least one person')
    .max(100),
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
  const found = await User.countDocuments({ _id: { $in: input.attendeeIds } });
  if (found !== new Set(input.attendeeIds).size) {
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
  const meeting = await WorkMeeting.create({
    ...(await checkInput(input)),
    organiserId: organiser._id,
  });
  await tellEveryone(
    meeting,
    `Meeting scheduled: ${meeting.title}`,
    `${weekly(meeting)}${describe(meeting, meeting.startsAt)}`,
  );
  return meeting;
}

async function update(id, input) {
  const meeting = await WorkMeeting.findOneAndUpdate(
    { _id: id, status: 'active' },
    await checkInput(input),
    { returnDocument: 'after', runValidators: true },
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
  const meeting = await WorkMeeting.findOneAndUpdate(
    { _id: id, status: 'active' },
    { status: 'cancelled' },
    { returnDocument: 'after' },
  );
  if (!meeting) throw new HttpError(409, 'This meeting is already cancelled');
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
  for (const meeting of await WorkMeeting.find({ status: 'active' })) {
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
        { onceKey: `meet:${meeting._id}:${when.toISOString()}:${kind}` },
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
