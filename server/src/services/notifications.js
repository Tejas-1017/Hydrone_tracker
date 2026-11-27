const Project = require('../models/Project');
const ProjectMember = require('../models/ProjectMember');
const Meeting = require('../models/Meeting');
const WeeklyCheckin = require('../models/WeeklyCheckin');
const User = require('../models/User');
const ReminderLog = require('../models/ReminderLog');
const mailer = require('./mailer');
const { DAY_MS, localDate } = require('./dates');
const clock = require('./clock');

/** The unique key is claimed before sending, so re-runs send nothing twice. */
async function sendOnce(key, userId, subject, text) {
  try {
    await ReminderLog.create({ key });
  } catch (err) {
    if (err.code === 11000) return 0;
    throw err;
  }
  try {
    const user = await User.findById(userId);
    await mailer.send({ to: user.email, subject, text });
    return 1;
  } catch (err) {
    await ReminderLog.deleteOne({ key }); // retry on the next run
    console.error('Reminder failed:', err.message);
    return 0;
  }
}

/** At most one signature reminder per signer per day. */
async function remindSigners() {
  let sent = 0;
  for (const p of await Project.find({ status: 'pending_signatures' })) {
    const day = localDate(clock.now(), p.timezone);
    for (const userId of p.pendingSignerIds) {
      sent += await sendOnce(
        `sign:${p._id}:${p.revision}:${userId}:${day}`,
        userId,
        `Signature needed: ${p.title}`,
        `Please review and sign "${p.title}".`,
      );
    }
  }
  return sent;
}

/**
 * Meeting reminders go to everyone 48h ahead, with a check-in nudge for those
 * who have not submitted: early enough to land before the 24h report draft.
 */
async function remindMeetings() {
  const now = clock.now();
  const meetings = await Meeting.find({
    status: 'scheduled',
    scheduledAt: { $gt: now, $lte: new Date(now.getTime() + 2 * DAY_MS) },
  });
  let sent = 0;
  for (const m of meetings) {
    const project = await Project.findOne({ _id: m.projectId, status: 'active' });
    if (!project) continue;
    const when = m.scheduledAt.toISOString();
    const submitted = new Set(
      (await WeeklyCheckin.find({ meetingId: m._id })).map((c) => String(c.userId)),
    );
    for (const member of await ProjectMember.find({ projectId: m.projectId })) {
      const id = String(member.userId);
      sent += await sendOnce(
        `meeting:${m._id}:${when}:${id}`,
        id,
        `Upcoming meeting: ${project.title}, week ${m.weekNumber}`,
        `The week ${m.weekNumber} meeting is at ${when}.`,
      );
      if (['lead', 'member'].includes(member.projectRole) && !submitted.has(id)) {
        sent += await sendOnce(
          `checkin:${m._id}:${when}:${id}`,
          id,
          `Check-in missing: ${project.title}, week ${m.weekNumber}`,
          `Please submit your check-in before ${when}.`,
        );
      }
    }
  }
  return sent;
}

module.exports = { remindSigners, remindMeetings };
