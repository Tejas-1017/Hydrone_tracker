const { createApp } = require('../app');
const Meeting = require('../models/Meeting');
const MeetingReport = require('../models/MeetingReport');
const clock = require('../services/clock');
const { useDb, makeProject, makeUser } = require('./helpers');

useDb();
const app = createApp();

async function setup() {
  const ctx = await makeProject(app);
  await ctx.signAll();
  return ctx;
}
const feed = async (user, url) =>
  (await user.agent.get(`${url}/feed`).expect(200)).body.items;

describe('project feed', () => {
  it('lets the team chat; viewers read only and outsiders see nothing', async () => {
    const { lead, approver, viewer, url } = await setup();
    const outsider = await makeUser(app, 'outsider');
    await approver.agent.post(`${url}/messages`).send({ text: 'Hello' }).expect(201);
    await viewer.agent.post(`${url}/messages`).send({ text: 'x' }).expect(403);
    await outsider.agent.post(`${url}/messages`).send({ text: 'x' }).expect(403);
    await outsider.agent.get(`${url}/feed`).expect(403);
    await lead.agent.post(`${url}/messages`).send({ text: '   ' }).expect(400);
    const messages = (await feed(viewer, url)).filter((i) => i.type === 'message');
    expect(messages.map((m) => [m.actor.name, m.text])).toEqual([['approver', 'Hello']]);
  });

  it('shows signing, task assignment and completion', async () => {
    const { lead, member, url } = await setup();
    const created = await lead.agent
      .post(`${url}/actions`)
      .send({ title: 'Mount camera', assigneeId: member.id, dueDate: '2098-01-01' })
      .expect(201);
    clock.advanceDays(0.1);
    await member.agent
      .patch(`${url}/actions/${created.body.actionItem._id}`)
      .send({ status: 'done' })
      .expect(200);
    const items = await feed(lead, url);
    expect(items.filter((i) => i.text === 'signed the project')).toHaveLength(3);
    const assigned = items.find((i) => i.type === 'assigned');
    expect(assigned).toMatchObject({
      task: 'Mount camera',
      assignee: 'member',
      actor: { name: 'lead' },
    });
    expect(items.at(-1)).toMatchObject({ type: 'done', actor: { name: 'member' } });
  });

  it('mentions a draft report only to the lead', async () => {
    const { lead, member, approver, url, id } = await setup();
    const meeting = await Meeting.findOne().sort({ scheduledAt: 1 });
    await MeetingReport.create({
      projectId: id,
      meetingId: meeting._id,
      status: 'draft',
    });
    const reports = async (user) =>
      (await feed(user, url)).filter((i) => i.type === 'report');
    expect(await reports(lead)).toHaveLength(1);
    expect(await reports(member)).toHaveLength(0);
    expect(await reports(approver)).toHaveLength(0);
  });
});
