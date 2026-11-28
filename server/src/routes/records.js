// Reports, minutes, PDF exports and the audit log.
const { Router } = require('express');
const Project = require('../models/Project');
const User = require('../models/User');
const Signature = require('../models/Signature');
const MeetingReport = require('../models/MeetingReport');
const MeetingMinutes = require('../models/MeetingMinutes');
const AuditLog = require('../models/AuditLog');
const { requireProjectRole } = require('../middleware/auth');
const { HttpError, parse } = require('../services/http');
const reports = require('../services/reports');
const minutesService = require('../services/minutes');
const audit = require('../services/audit');
const pdf = require('../services/pdf');
const clock = require('../services/clock');
const { canView, leadOnly } = require('./projects');
const { loadMeeting } = require('./meetings');

// Mounted under /api/projects/:projectId (after requireAuth).
const router = Router({ mergeParams: true });
const writers = requireProjectRole(['lead', 'member', 'approver']);
const reportPath = '/meetings/:meetingId/report';

async function userNames(ids) {
  const users = await User.find({ _id: { $in: ids } });
  return new Map(users.map((u) => [String(u._id), u.name]));
}

const presentReport = (r) => {
  const { claimToken, claimedAt, ...rest } = r.toObject();
  return rest;
};

/** Drafts exist only for leads; everyone else sees published reports. */
async function visibleReport(req) {
  const isLead = req.membership?.projectRole === 'lead';
  return MeetingReport.findOne({
    meetingId: req.meeting._id,
    status: isLead ? { $in: ['draft', 'published'] } : 'published',
  });
}

router.get(reportPath, canView, loadMeeting, async (req, res) => {
  const report = await visibleReport(req);
  if (!report) throw new HttpError(404, 'No report available');
  res.json({ report: presentReport(report) });
});

router.post(`${reportPath}/generate`, leadOnly, loadMeeting, async (req, res) => {
  const active = await Project.exists({ _id: req.params.projectId, status: 'active' });
  if (!active || ['cancelled', 'superseded'].includes(req.meeting.status)) {
    throw new HttpError(409, 'Reports cannot be generated for this meeting');
  }
  let report;
  try {
    report = await reports.generateReport(req.meeting, { replaceDraft: true });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.error('Report generation failed:', err.message);
    throw new HttpError(502, 'The language model request failed');
  }
  if (!report) {
    throw new HttpError(409, 'The report is published or already being generated');
  }
  res.status(201).json({ report: presentReport(report) });
});

router.put(reportPath, leadOnly, loadMeeting, async (req, res) => {
  const generatedJson = parse(reports.reportSchema, req.body);
  const report = await MeetingReport.findOneAndUpdate(
    { meetingId: req.meeting._id, status: 'draft' },
    { generatedJson, editedBy: req.user._id },
    { returnDocument: 'after' },
  );
  if (!report) throw new HttpError(409, 'Only a draft can be edited');
  res.json({ report: presentReport(report) });
});

router.post(`${reportPath}/publish`, leadOnly, loadMeeting, async (req, res) => {
  const report = await MeetingReport.findOneAndUpdate(
    { meetingId: req.meeting._id, status: 'draft' },
    { status: 'published', publishedAt: clock.now() },
    { returnDocument: 'after' },
  );
  if (!report) throw new HttpError(409, 'There is no draft to publish');
  await audit.record(req.user._id, 'report.publish', req.meeting.projectId, report._id);
  res.json({ report: presentReport(report) });
});

router.get('/meetings/:meetingId/minutes', canView, loadMeeting, async (req, res) => {
  const minutes = await MeetingMinutes.findOne({ meetingId: req.meeting._id })
    .populate('writtenBy', 'name')
    .populate('addenda.writtenBy', 'name')
    .populate('actionItems', 'title dueDate status');
  res.json({ minutes });
});

function assertWriter(req) {
  if (!minutesService.canWrite(req.meeting, req.membership)) {
    throw new HttpError(403, 'Only the assigned scribe or the boss can write minutes');
  }
}

router.post('/meetings/:meetingId/minutes', writers, loadMeeting, async (req, res) => {
  assertWriter(req);
  const input = parse(minutesService.minutesSchema, req.body);
  if (
    !(await Project.exists({ _id: req.params.projectId, status: { $ne: 'completed' } }))
  ) {
    throw new HttpError(409, 'The project is completed');
  }
  const minutes = await minutesService.submitMinutes(req.meeting, req.user, input);
  res.status(201).json({ minutes });
});

router.post(
  '/meetings/:meetingId/minutes/addenda',
  writers,
  loadMeeting,
  async (req, res) => {
    assertWriter(req);
    const { text } = parse(minutesService.addendumSchema, req.body);
    const minutes = await minutesService.addAddendum(req.meeting, req.user, text);
    res.status(201).json({ minutes });
  },
);

router.get('/pdf', canView, async (req, res) => {
  const project = await Project.findById(req.params.projectId).lean();
  const version = project.signedVersions.at(-1);
  if (!version) throw new HttpError(404, 'No signed version yet');
  const signatures = await Signature.find({
    projectId: project._id,
    revision: version.revision,
  }).sort({ signedAt: 1 });
  const names = await userNames(version.snapshot.members.map((m) => m.userId));
  pdf.signedProject(res, { version, signatures, names });
});

router.get('/meetings/:meetingId/pdf', canView, loadMeeting, async (req, res) => {
  const report = await MeetingReport.findOne({
    meetingId: req.meeting._id,
    status: 'published',
  });
  if (!report) throw new HttpError(404, 'The report is not published');
  const minutes = await MeetingMinutes.findOne({ meetingId: req.meeting._id });
  const names = await userNames(minutes ? [minutes.writtenBy] : []);
  const project = await Project.findById(req.params.projectId);
  pdf.meetingRecord(res, { project, meeting: req.meeting, report, minutes, names });
});

router.get(
  '/audit',
  requireProjectRole(['lead'], { adminCanView: true }),
  async (req, res) => {
    const entries = await AuditLog.find({ projectId: req.params.projectId })
      .populate('actorId', 'name')
      .sort({ at: 1 });
    res.json({ entries });
  },
);

module.exports = router;
