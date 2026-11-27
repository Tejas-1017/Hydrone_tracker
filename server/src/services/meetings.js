const Meeting = require('../models/Meeting');
const Project = require('../models/Project');
const { DAY_MS, localDate } = require('./dates');
const actions = require('./actions');
const clock = require('./clock');

const MISSED_AFTER_MS = 2 * DAY_MS;
const MAX_MEETINGS = 520;

/**
 * Every 7 days from the last signature, while the meeting's local date is on or
 * before the deadline. Spacing is exactly 7 x 24h in UTC.
 */
function weeklyDates(signedAt, deadline, timeZone) {
  const dates = [];
  for (let week = 1; week <= MAX_MEETINGS; week += 1) {
    const date = new Date(signedAt.getTime() + week * 7 * DAY_MS);
    if (localDate(date, timeZone) > deadline) break;
    dates.push(date);
  }
  return dates;
}

/** Drops future meetings of older revisions (or all, when `before` is omitted). */
async function supersedeFuture(projectId, beforeRevision) {
  await Meeting.updateMany(
    {
      projectId,
      status: 'scheduled',
      scheduledAt: { $gt: clock.now() },
      ...(beforeRevision && { revision: { $lt: beforeRevision } }),
    },
    { status: 'superseded' },
  );
}

/** Idempotent: each (project, revision, sequence) is inserted at most once. */
async function generateMeetings(project) {
  const { _id: projectId, revision, activatedAt, deadline, timezone } = project;
  await supersedeFuture(projectId, revision);
  const last = await Meeting.findOne({
    projectId,
    revision: { $lt: revision },
    status: { $ne: 'superseded' },
  }).sort({ weekNumber: -1 });
  const offset = last?.weekNumber ?? 0;
  const dates = weeklyDates(activatedAt, deadline, timezone);
  if (dates.length) {
    await Meeting.bulkWrite(
      dates.map((scheduledAt, i) => ({
        updateOne: {
          filter: { projectId, revision, sequence: i + 1 },
          update: { $setOnInsert: { scheduledAt, weekNumber: offset + i + 1 } },
          upsert: true,
        },
      })),
    );
  }
  // An amendment may have landed while we were writing.
  const still = await Project.exists({ _id: projectId, revision, status: 'active' });
  if (!still) {
    await Meeting.updateMany(
      { projectId, revision, status: 'scheduled' },
      { status: 'superseded' },
    );
  }
  await actions.carryOver(projectId);
}

/**
 * Marks meetings with no minutes 48h after their time as missed. The status
 * guard makes a re-run a no-op.
 */
async function sweepMissed() {
  const filter = {
    status: 'scheduled',
    minutesSubmittedAt: null,
    scheduledAt: { $lt: new Date(clock.now().getTime() - MISSED_AFTER_MS) },
  };
  const projectIds = await Meeting.distinct('projectId', filter);
  const { modifiedCount } = await Meeting.updateMany(filter, { status: 'missed' });
  for (const id of projectIds) await actions.carryOver(id);
  return modifiedCount;
}

module.exports = { weeklyDates, generateMeetings, supersedeFuture, sweepMissed };
