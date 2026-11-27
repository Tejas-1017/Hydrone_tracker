const { z } = require('zod');
const Meeting = require('../models/Meeting');
const ActionItem = require('../models/ActionItem');
const ProjectMember = require('../models/ProjectMember');
const { HttpError, objectId } = require('./http');
const clock = require('./clock');

const newActionSchema = z.strictObject({
  title: z.string().trim().min(1).max(300),
  assigneeId: objectId,
  dueDate: z.iso.date(),
});

const OPEN = ['not_started', 'in_progress', 'blocked'];

async function assertAssignable(projectId, userId) {
  const ok = await ProjectMember.exists({
    projectId,
    userId,
    projectRole: { $ne: 'viewer' },
  });
  if (!ok) throw new HttpError(400, 'The assignee must be a non-viewer project member');
}

/** The first scheduled meeting after `after`. */
const nextMeeting = (projectId, after = clock.now()) =>
  Meeting.findOne({ projectId, status: 'scheduled', scheduledAt: { $gt: after } }).sort({
    scheduledAt: 1,
  });

/**
 * Moves unfinished items off closed meetings onto the next one. Each move is
 * guarded by the item's current meeting, so running it again does nothing.
 */
async function carryOver(projectId) {
  const items = await ActionItem.find({ projectId, status: { $in: OPEN } });
  const meetings = await Meeting.find({ projectId });
  const byId = new Map(meetings.map((m) => [String(m._id), m]));
  for (const item of items) {
    const from = item.meetingId && byId.get(String(item.meetingId));
    if (from?.status === 'scheduled') continue;
    // A dropped future meeting hands its items to whatever comes next from now.
    let after = from?.scheduledAt ?? clock.now();
    if (from?.status === 'superseded') after = clock.now();
    const target = await nextMeeting(projectId, after);
    if (!target) continue;
    await ActionItem.updateOne(
      { _id: item._id, meetingId: item.meetingId, status: { $in: OPEN } },
      {
        $set: { meetingId: target._id, carriedFromMeetingId: item.meetingId },
        $addToSet: { meetingIds: target._id },
      },
    );
  }
}

module.exports = { newActionSchema, assertAssignable, nextMeeting, carryOver };
