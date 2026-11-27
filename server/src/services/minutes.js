const { z } = require('zod');
const Meeting = require('../models/Meeting');
const ActionItem = require('../models/ActionItem');
const MeetingMinutes = require('../models/MeetingMinutes');
const actions = require('./actions');
const audit = require('./audit');
const { HttpError } = require('./http');
const clock = require('./clock');

const minutesSchema = z.strictObject({
  content: z.string().trim().min(1).max(20000),
  decisions: z.array(z.string().trim().min(1).max(1000)).max(50).default([]),
  actionItems: z.array(actions.newActionSchema).max(50).default([]),
});
const addendumSchema = z.strictObject({ text: z.string().trim().min(1).max(10000) });

function canWrite(meeting, membership) {
  return (
    membership.projectRole === 'lead' ||
    String(meeting.scribeId) === String(membership.userId)
  );
}

async function submitMinutes(meeting, user, input) {
  const { projectId } = meeting;
  for (const item of input.actionItems) {
    await actions.assertAssignable(projectId, item.assigneeId);
  }
  const submittedAt = clock.now();
  // One atomic claim: only one submission can win, and the missed-meeting
  // sweep no longer matches this meeting.
  const claimed = await Meeting.findOneAndUpdate(
    {
      _id: meeting._id,
      status: { $in: ['scheduled', 'missed'] },
      minutesSubmittedAt: null,
      scheduledAt: { $lte: submittedAt },
    },
    { status: 'completed', minutesSubmittedAt: submittedAt },
  );
  if (!claimed) {
    throw new HttpError(
      409,
      meeting.scheduledAt > submittedAt
        ? 'Minutes open once the meeting has started'
        : 'Minutes were already submitted or the meeting is not open',
    );
  }
  let minutes;
  try {
    minutes = await MeetingMinutes.create({
      projectId,
      meetingId: meeting._id,
      content: input.content,
      decisions: input.decisions,
      writtenBy: user._id,
      submittedAt,
    });
  } catch (err) {
    await Meeting.updateOne(
      { _id: meeting._id },
      { status: claimed.status, minutesSubmittedAt: null },
    );
    throw err;
  }
  const next = await actions.nextMeeting(projectId, meeting.scheduledAt);
  const created = await ActionItem.insertMany(
    input.actionItems.map((item, i) => ({
      ...item,
      projectId,
      meetingId: next?._id ?? null,
      meetingIds: next ? [next._id] : [],
      sourceKey: `minutes:${meeting._id}:${i}`,
      createdBy: user._id,
      assignedAt: submittedAt,
    })),
  );
  minutes.actionItems = created.map((item) => item._id);
  await minutes.save();
  await actions.carryOver(projectId);
  await audit.record(user._id, 'minutes.lock', projectId, minutes._id);
  return minutes;
}

async function addAddendum(meeting, user, text) {
  const minutes = await MeetingMinutes.findOneAndUpdate(
    { meetingId: meeting._id, locked: true },
    { $push: { addenda: { text, writtenBy: user._id, at: clock.now() } } },
    { returnDocument: 'after' },
  );
  if (!minutes) throw new HttpError(404, 'No minutes to add to');
  await audit.record(user._id, 'minutes.addendum', meeting.projectId, minutes._id);
  return minutes;
}

module.exports = {
  minutesSchema,
  addendumSchema,
  canWrite,
  submitMinutes,
  addAddendum,
};
