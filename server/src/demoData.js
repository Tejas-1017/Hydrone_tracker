// Sample data, built through the same services the app uses. The clock is moved
// back so the project has a history, then returned to real time.
const User = require('./models/User');
const Project = require('./models/Project');
const Meeting = require('./models/Meeting');
const WeeklyCheckin = require('./models/WeeklyCheckin');
const ActionItem = require('./models/ActionItem');
const MeetingReport = require('./models/MeetingReport');
const Message = require('./models/Message');
const work = require('./services/assignments');
const meetings = require('./services/workMeetings');
const projects = require('./services/projects');
const signing = require('./services/signing');
const actions = require('./services/actions');
const reports = require('./services/reports');
const { submitMinutes } = require('./services/minutes');
const { DAY_MS, localDate } = require('./services/dates');
const clock = require('./services/clock');

const PASSWORD = 'demo-password';
const ACCOUNTS = [
  { key: 'admin', name: 'Asha (admin)', about: 'grants project-creation rights' },
  { key: 'member', name: 'Mia (employee)', about: 'estimates, signs and does the work' },
  { key: 'boss', name: 'Ben (boss)', about: 'assigns work and manages everything' },
].map((a) => ({ ...a, email: `${a.key}@demo.test` }));

/** One piece of assigned work in each important state. */
async function seedWork(boss, employee) {
  const day = (offset) =>
    localDate(new Date(clock.now().getTime() + offset * DAY_MS), 'UTC');
  const assign = (title, doneMeans, difficulty = 'medium') =>
    work.create(boss, {
      title,
      difficulty,
      details: '',
      doneMeans,
      neededBy: null,
      employeeId: employee._id,
      timezone: 'UTC',
    });
  const estimate = (a, dueDate, note = '') =>
    work.estimate(
      a,
      employee,
      {
        dueDate,
        hours: 6,
        note,
        termsHash: work.termsHash(a),
        signatureType: 'typed',
        signature: 'Mia',
      },
      '127.0.0.1',
    );
  const approve = (a) =>
    work.decide(a, boss, { approve: true, proposalHash: a.proposal.hash });

  // Late: Mia signed for two days ago and has not submitted.
  const lateDue = day(-2);
  clock.advanceDays(-8);
  const late = await assign(
    'Run the vibration test',
    'Test done and results uploaded',
    'hard',
  );
  await approve(await estimate(late, lateDue));
  clock.reset();

  // Finished on time.
  let done = await assign(
    'Order spare propellers',
    'Order placed and receipt shared',
    'easy',
  );
  done = await approve(await estimate(done, day(3)));
  done = await work.submit(done, employee, { note: 'Ordered. Receipt is shared.' });
  await work.review(done, boss, { approve: true, comment: 'Thanks' });

  // Waiting for the boss to review.
  let review = await assign(
    'Write the flight test notes',
    'Notes cover all three flights',
  );
  review = await approve(await estimate(review, day(2)));
  await work.submit(review, employee, { note: 'Notes for all three flights added.' });

  // Signed estimate waiting for approval.
  const proposed = await assign('Calibrate the survey camera', 'Calibration file saved');
  await estimate(proposed, day(5), 'I need the calibration board first.');

  await meetings.create(boss, {
    title: 'Weekly team meeting (sample link)',
    link: 'https://zoom.us/j/0000000000',
    notes: 'Replace this with your own Zoom link.',
    startsAt: new Date(clock.now().getTime() + 20 * 3600 * 1000).toISOString(),
    timezone: 'UTC',
    repeat: 'weekly',
    until: null,
    attendeeIds: [String(employee._id)],
  });

  // Not accepted yet: the employee's turn.
  await assign('Prepare the battery safety checklist', 'Checklist reviewed by the team');
}

async function seedDemo(passwordHash) {
  const users = {};
  for (const a of ACCOUNTS) {
    users[a.key] = await User.create({
      name: a.name,
      email: a.email,
      passwordHash,
      globalRole: a.key === 'admin' ? 'admin' : 'user',
      canCreateProjects: a.key === 'boss',
      canAssignWork: a.key === 'boss',
    });
  }
  const { member, boss } = users;
  const lead = boss; // the boss runs the projects too
  await User.updateOne({ _id: member._id }, { addedBy: boss._id });
  const day = (offset) =>
    localDate(new Date(clock.now().getTime() + offset * DAY_MS), 'UTC');
  const deadline = day(40);

  async function create(title, description) {
    const project = await projects.createProject(lead, {
      title,
      description,
      deadline,
      timezone: 'UTC',
    });
    await projects.addMember(project._id, {
      email: member.email,
      projectRole: 'member',
      mustSign: true,
    });
    return project;
  }
  async function signAs(id, user) {
    const project = await Project.findById(id);
    await signing.sign(
      project,
      user,
      { type: 'typed', signature: user.name, documentHash: project.documentHash },
      '127.0.0.1',
    );
  }

  // 1. A draft, ready to edit and send for sign-off.
  await create('Battery swap station', 'Design a field battery swap station.');

  // 2. Waiting on one signature: sign in as the employee to lock it.
  const pending = await create(
    'Flight log analyser',
    'Parse flight logs and flag unusual motor temperatures.',
  );
  await signing.requestSignoff(pending._id);
  await signAs(pending._id, lead); // the employee's signature is still needed

  // 3. Active for 13 days: week 1 is finished, week 2 is tomorrow.
  clock.advanceDays(-13);
  const active = await create(
    'Survey drone payload',
    'Integrate a mapping camera on the survey drone and complete field tests.',
  );
  await signing.requestSignoff(active._id);
  for (const user of [lead, member]) await signAs(active._id, user);
  const [week1, week2] = await Meeting.find({ projectId: active._id }).sort({
    scheduledAt: 1,
  });
  await Meeting.updateOne({ _id: week1._id }, { scribeId: member._id });
  await Meeting.updateOne({ _id: week2._id }, { scribeId: member._id });

  const addTask = async (title, assignee, dueOffset, status) => {
    await ActionItem.create({
      projectId: active._id,
      title,
      assigneeId: assignee._id,
      dueDate: day(13 + dueOffset),
      status,
      createdBy: lead._id,
      assignedAt: clock.now(),
      completedAt: status === 'done' ? clock.now() : null,
      meetingId: week1._id,
      meetingIds: [week1._id],
    });
  };
  await addTask('Choose the camera mount', member, -7, 'done');
  await addTask('Run vibration bench test', member, -2, 'in_progress');
  await addTask('Book the test field', lead, 5, 'not_started');

  const checkin = (meeting, user, done, blocked, next) =>
    WeeklyCheckin.create({
      projectId: active._id,
      meetingId: meeting._id,
      userId: user._id,
      done,
      blocked,
      next,
      submittedAt: clock.now(),
    });

  const say = (user, text) =>
    Message.create({ projectId: active._id, userId: user._id, text, at: clock.now() });
  await say(lead, 'Welcome! I have added the first tasks. Check your list.');

  clock.advanceDays(6); // the day before week 1
  await checkin(week1, member, 'Mount chosen and ordered', '', 'Bench test');
  await checkin(week1, lead, 'Agreed the test plan', '', 'Book the field');
  await reports.generateReport(week1);
  await MeetingReport.updateOne(
    { meetingId: week1._id },
    { status: 'published', publishedAt: clock.now() },
  );

  clock.advanceDays(1.1); // just after week 1
  await submitMinutes(await Meeting.findById(week1._id), member, {
    content: 'Reviewed the mount choice. The bench test needs a damping plate.',
    decisions: ['Order a damping plate'],
    actionItems: [
      {
        title: 'Order damping plate',
        assigneeId: String(lead._id),
        dueDate: day(10),
      },
    ],
  });

  clock.reset();
  // Week 2 is tomorrow. Only the member has checked in, so the lead shows as
  // missing in the draft report.
  await checkin(
    week2,
    member,
    'Started the vibration test',
    'Waiting for the damping plate',
    'Finish the test',
  );
  await say(member, 'The vibration test has started. I need the damping plate.');
  await say(lead, 'I will chase the order today.');
  await actions.carryOver(active._id);
  await seedWork(boss, member);
}

module.exports = { seedDemo, PASSWORD, ACCOUNTS };
