// A project's timeline: chat messages plus what happened, built from the
// records themselves so there is no second copy to keep in step.
const Message = require('../models/Message');
const Meeting = require('../models/Meeting');
const AuditLog = require('../models/AuditLog');
const WeeklyCheckin = require('../models/WeeklyCheckin');
const ActionItem = require('../models/ActionItem');
const MeetingReport = require('../models/MeetingReport');
const MeetingMinutes = require('../models/MeetingMinutes');
const User = require('../models/User');

const LIMIT = 150;

const AUDIT_TEXT = {
  'project.request_signoff': 'sent the project for signing',
  'project.amend': 'changed the signed project. Everyone must sign again',
  'signature.sign': 'signed the project',
  'project.lock': 'added the last signature. The project is now locked and active',
};

/** `isLead` decides whether draft reports are mentioned at all. */
async function buildFeed(projectId, { isLead }) {
  const latest = (query, field) =>
    query
      .sort({ [field]: -1 })
      .limit(LIMIT)
      .lean();
  const [messages, audit, checkins, tasks, reports, minutes, meetings] =
    await Promise.all([
      latest(Message.find({ projectId }), 'at'),
      latest(AuditLog.find({ projectId, action: Object.keys(AUDIT_TEXT) }), 'at'),
      latest(WeeklyCheckin.find({ projectId }), 'submittedAt'),
      latest(ActionItem.find({ projectId }), 'updatedAt'),
      MeetingReport.find({
        projectId,
        status: isLead ? ['draft', 'published'] : 'published',
      }).lean(),
      MeetingMinutes.find({ projectId }).lean(),
      Meeting.find({ projectId }).lean(),
    ]);
  const weeks = new Map(meetings.map((m) => [String(m._id), m.weekNumber]));
  const week = (id) => weeks.get(String(id));
  const items = [];
  const add = (id, type, at, actorId, text, extra = {}) => {
    if (at) items.push({ id, type, at, actorId, text, ...extra });
  };
  const toMeeting = (meetingId, tab) => ({ link: { meetingId: String(meetingId), tab } });

  for (const m of messages) add(`msg:${m._id}`, 'message', m.at, m.userId, m.text);
  for (const a of audit) {
    add(`log:${a._id}`, 'event', a.at, a.actorId, AUDIT_TEXT[a.action]);
  }
  for (const c of checkins) {
    add(
      `checkin:${c._id}`,
      'checkin',
      c.submittedAt,
      c.userId,
      `sent a check-in for week ${week(c.meetingId)}`,
      {
        checkin: { done: c.done, blocked: c.blocked, next: c.next },
        ...toMeeting(c.meetingId, 'checkins'),
      },
    );
  }
  for (const t of tasks) {
    const extra = { assigneeId: t.assigneeId, task: t.title, link: { tab: 'tasks' } };
    add(`task:${t._id}`, 'assigned', t.assignedAt, t.createdBy, 'assigned a task', extra);
    if (t.status === 'done') {
      add(`done:${t._id}`, 'done', t.completedAt, t.assigneeId, 'finished a task', extra);
    }
  }
  for (const r of reports) {
    const published = r.status === 'published';
    add(
      `report:${r._id}`,
      'report',
      published ? r.publishedAt : r.updatedAt,
      null,
      published
        ? `The week ${week(r.meetingId)} report is published`
        : `A draft of the week ${week(r.meetingId)} report is waiting for review`,
      toMeeting(r.meetingId, 'report'),
    );
  }
  for (const m of minutes) {
    const link = toMeeting(m.meetingId, 'minutes');
    add(
      `minutes:${m._id}`,
      'minutes',
      m.submittedAt,
      m.writtenBy,
      `locked the minutes for week ${week(m.meetingId)}`,
      link,
    );
    m.addenda.forEach((a, i) =>
      add(
        `addendum:${m._id}:${i}`,
        'minutes',
        a.at,
        a.writtenBy,
        `added a correction to the week ${week(m.meetingId)} minutes`,
        link,
      ),
    );
  }

  const newest = items.sort((a, b) => new Date(a.at) - new Date(b.at)).slice(-LIMIT);
  const users = await User.find({
    _id: newest.flatMap((i) => [i.actorId, i.assigneeId]).filter(Boolean),
  }).lean();
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  return newest.map(({ actorId, assigneeId, ...item }) => ({
    ...item,
    actor: actorId ? { id: String(actorId), name: names.get(String(actorId)) } : null,
    ...(assigneeId && { assignee: names.get(String(assigneeId)) }),
  }));
}

module.exports = { buildFeed };
