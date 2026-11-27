const { Router } = require('express');
const { z } = require('zod');
const Project = require('../models/Project');
const ProjectMember = require('../models/ProjectMember');
const Meeting = require('../models/Meeting');
const WeeklyCheckin = require('../models/WeeklyCheckin');
const ActionItem = require('../models/ActionItem');
const { requireProjectRole } = require('../middleware/auth');
const { HttpError, parse, objectId } = require('../services/http');
const { localDate } = require('../services/dates');
const { withProjectLock } = require('../services/projectLock');
const actions = require('../services/actions');
const meetingService = require('../services/meetings');
const clock = require('../services/clock');
const { present, canView, leadOnly } = require('./projects');

// Mounted under /api/projects/:projectId (after requireAuth).
const router = Router({ mergeParams: true });

/** Loads the meeting and checks it belongs to the authorised project. */
async function loadMeeting(req, res, next) {
  const { meetingId, projectId } = req.params;
  const meeting =
    objectId.safeParse(meetingId).success &&
    (await Meeting.findOne({ _id: meetingId, projectId }));
  if (!meeting) throw new HttpError(404, 'Meeting not found');
  req.meeting = meeting;
  next();
}

router.post('/complete', leadOnly, async (req, res) => {
  const { projectId } = req.params;
  const updated = await withProjectLock(projectId, ['active'], async () => {
    const project = await Project.findOneAndUpdate(
      { _id: projectId, status: 'active' },
      { status: 'completed' },
      { returnDocument: 'after' },
    );
    await meetingService.supersedeFuture(projectId);
    return project;
  });
  res.json({ project: present(updated) });
});

router.get('/meetings', canView, async (req, res) => {
  const meetings = await Meeting.find({
    projectId: req.params.projectId,
    status: { $ne: 'superseded' },
  }).sort({ scheduledAt: 1 });
  res.json({ meetings });
});

router.get('/meetings/:meetingId', canView, loadMeeting, async (req, res) => {
  const [checkins, actionItems] = await Promise.all([
    WeeklyCheckin.find({ meetingId: req.meeting._id }).populate('userId', 'name'),
    ActionItem.find({ meetingIds: req.meeting._id })
      .populate('assigneeId', 'name')
      .sort({ dueDate: 1 }),
  ]);
  res.json({ meeting: req.meeting, checkins, actionItems });
});

const meetingUpdate = z.strictObject({
  scheduledAt: z.iso.datetime({ offset: true }).optional(),
  status: z.literal('cancelled').optional(),
  scribeId: objectId.nullable().optional(),
});

router.patch('/meetings/:meetingId', leadOnly, loadMeeting, async (req, res) => {
  const input = parse(meetingUpdate, req.body);
  const { projectId } = req.params;
  if (input.scribeId) await actions.assertAssignable(projectId, input.scribeId);
  if (input.scheduledAt) {
    const project = await Project.findById(projectId);
    const when = new Date(input.scheduledAt);
    if (when <= clock.now() || localDate(when, project.timezone) > project.deadline) {
      throw new HttpError(400, 'Pick a future time on or before the deadline');
    }
  }
  // Rescheduling and cancelling need a scheduled meeting; a scribe can also be
  // set on a past meeting that still has no minutes.
  const changesSchedule = input.scheduledAt || input.status;
  const meeting = await Meeting.findOneAndUpdate(
    {
      _id: req.meeting._id,
      status: { $in: changesSchedule ? ['scheduled'] : ['scheduled', 'missed'] },
    },
    input,
    { returnDocument: 'after' },
  );
  if (!meeting) throw new HttpError(409, 'This meeting can no longer be changed');
  await actions.carryOver(projectId);
  res.json({ meeting });
});

const checkinSchema = z
  .strictObject({
    done: z.string().max(5000).default(''),
    blocked: z.string().max(5000).default(''),
    next: z.string().max(5000).default(''),
  })
  .refine((c) => c.done.trim() || c.blocked.trim() || c.next.trim(), 'Empty check-in');

router.put(
  '/meetings/:meetingId/checkins/:userId',
  requireProjectRole(['lead', 'member']),
  loadMeeting,
  async (req, res) => {
    if (req.params.userId !== String(req.user._id)) {
      throw new HttpError(403, 'You can only submit your own check-in');
    }
    const input = parse(checkinSchema, req.body);
    const open =
      req.meeting.status === 'scheduled' &&
      (await Project.exists({ _id: req.params.projectId, status: 'active' }));
    if (!open) throw new HttpError(409, 'Check-ins are closed for this meeting');
    const checkin = await WeeklyCheckin.findOneAndUpdate(
      { meetingId: req.meeting._id, userId: req.user._id },
      { ...input, projectId: req.params.projectId, submittedAt: clock.now() },
      { upsert: true, returnDocument: 'after' },
    );
    res.json({ checkin });
  },
);

router.get('/actions', canView, async (req, res) => {
  const actionItems = await ActionItem.find({ projectId: req.params.projectId })
    .populate('assigneeId', 'name')
    .sort({ dueDate: 1 });
  res.json({ actionItems });
});

router.post('/actions', requireProjectRole(['lead', 'member']), async (req, res) => {
  const input = parse(actions.newActionSchema, req.body);
  const { projectId } = req.params;
  if (!(await Project.exists({ _id: projectId, status: 'active' }))) {
    throw new HttpError(409, 'The project is not active');
  }
  await actions.assertAssignable(projectId, input.assigneeId);
  const next = await actions.nextMeeting(projectId);
  const actionItem = await ActionItem.create({
    ...input,
    projectId,
    meetingId: next?._id ?? null,
    meetingIds: next ? [next._id] : [],
    createdBy: req.user._id,
    assignedAt: clock.now(),
  });
  res.status(201).json({ actionItem });
});

router.patch(
  '/actions/:actionId',
  requireProjectRole(ProjectMember.PROJECT_ROLES.filter((r) => r !== 'viewer')),
  async (req, res) => {
    const input = parse(
      z.strictObject({ status: z.enum(ActionItem.STATUSES) }),
      req.body,
    );
    const actionId = parse(objectId, req.params.actionId);
    const { projectId } = req.params;
    const item = await ActionItem.findOne({ _id: actionId, projectId });
    if (!item) throw new HttpError(404, 'Action item not found');
    const own = String(item.assigneeId) === String(req.user._id);
    if (!own && req.membership.projectRole !== 'lead') {
      throw new HttpError(403, 'Only the assignee or a lead can update this item');
    }
    if (await Project.exists({ _id: projectId, status: 'completed' })) {
      throw new HttpError(409, 'The project is completed');
    }
    if (item.status !== input.status) {
      item.completedAt = input.status === 'done' ? clock.now() : null;
    }
    item.status = input.status;
    await item.save();
    await actions.carryOver(projectId);
    res.json({ actionItem: item });
  },
);

module.exports = router;
module.exports.loadMeeting = loadMeeting;
