const Project = require('../models/Project');
const ProjectMember = require('../models/ProjectMember');
const Meeting = require('../models/Meeting');
const WeeklyCheckin = require('../models/WeeklyCheckin');
const ActionItem = require('../models/ActionItem');
const { localDate, daysBetween } = require('./dates');
const clock = require('./clock');

const IGNORED = ['cancelled', 'superseded'];
const id = (value) => String(value);

/**
 * Pure: plain objects in, plain JSON out. Every number the report can mention
 * is computed here, never by the LLM.
 */
function computeReportInput({
  project,
  meeting,
  meetings,
  members,
  checkins,
  actionItems,
  now,
}) {
  const today = localDate(now, project.timezone);
  const previous = meetings
    .filter((m) => !IGNORED.includes(m.status) && m.scheduledAt < meeting.scheduledAt)
    .sort((a, b) => b.scheduledAt - a.scheduledAt)[0];
  const names = new Map(members.map((m) => [id(m.userId), m.name]));
  const nameOf = (userId) => names.get(id(userId)) ?? 'former member';
  const onMeeting = (item, m) => item.meetingIds.some((x) => id(x) === id(m._id));

  const describe = (item) => ({
    title: item.title,
    assignee: nameOf(item.assigneeId),
    dueDate: item.dueDate,
    status: item.status,
    carriedOver: Boolean(item.carriedFromMeetingId),
  });
  const sorted = [...actionItems].sort(
    (a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title),
  );
  const done = sorted.filter((i) => i.status === 'done').length;
  const total = sorted.length;
  const overdue = sorted.filter((i) => i.status !== 'done' && i.dueDate < today);
  const expected = members.filter((m) => ['lead', 'member'].includes(m.projectRole));
  const submitted = new Map(checkins.map((c) => [id(c.userId), c]));

  return {
    project: {
      title: project.title,
      description: project.description,
      deadline: project.deadline,
      status: project.status,
    },
    meeting: {
      weekNumber: meeting.weekNumber,
      date: localDate(meeting.scheduledAt, project.timezone),
    },
    generatedOn: today,
    // Negative once the deadline has passed.
    daysLeft: daysBetween(today, project.deadline),
    actionItemTotals: {
      done,
      total,
      completionPercent: total ? Math.round((done / total) * 100) : 0,
      overdueCount: overdue.length,
    },
    overdueItems: overdue.map((i) => ({
      ...describe(i),
      daysOverdue: daysBetween(i.dueDate, today),
    })),
    missedCheckins: expected
      .filter((m) => !submitted.has(id(m.userId)))
      .map((m) => m.name)
      .sort(),
    // Items that were on the previous meeting, with their status now.
    lastWeekItems: previous
      ? sorted.filter((i) => onMeeting(i, previous)).map(describe)
      : [],
    thisWeekItems: sorted.filter((i) => onMeeting(i, meeting)).map(describe),
    checkins: expected
      .filter((m) => submitted.has(id(m.userId)))
      .map((m) => {
        const c = submitted.get(id(m.userId));
        return { member: m.name, done: c.done, blocked: c.blocked, next: c.next };
      })
      .sort((a, b) => a.member.localeCompare(b.member)),
  };
}

async function buildReportInput(meetingId) {
  const meeting = await Meeting.findById(meetingId).lean();
  if (!meeting) throw new Error('Meeting not found');
  const { projectId } = meeting;
  const [project, meetings, memberDocs, checkins, actionItems] = await Promise.all([
    Project.findById(projectId).lean(),
    Meeting.find({ projectId }).lean(),
    ProjectMember.find({ projectId }).populate('userId', 'name').lean(),
    WeeklyCheckin.find({ meetingId }).lean(),
    ActionItem.find({ projectId }).lean(),
  ]);
  const members = memberDocs.map((m) => ({
    userId: m.userId._id,
    name: m.userId.name,
    projectRole: m.projectRole,
  }));
  return computeReportInput({
    project,
    meeting,
    meetings,
    members,
    checkins,
    actionItems,
    now: clock.now(),
  });
}

module.exports = { computeReportInput, buildReportInput };
