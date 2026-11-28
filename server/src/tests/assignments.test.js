const { createApp } = require('../app');
const Assignment = require('../models/Assignment');
const clock = require('../services/clock');
const { workDocument } = require('../services/workDocument');
const { useDb, makeUser } = require('./helpers');

useDb();
const app = createApp();
const API = '/api/assignments';

async function setup() {
  clock.set('2026-03-02T09:00:00Z');
  const boss = await makeUser(app, 'boss', { canAssignWork: true });
  const employee = await makeUser(app, 'employee');
  const other = await makeUser(app, 'other');
  const res = await boss.agent
    .post(API)
    .send({
      title: 'Vibration test',
      doneMeans: 'Results uploaded',
      employeeId: employee.id,
      timezone: 'UTC',
    })
    .expect(201);
  const url = `${API}/${res.body.assignment._id}`;
  const get = async () => (await boss.agent.get(url).expect(200)).body.assignment;
  const estimate = async (dueDate, extra = {}) =>
    employee.agent.post(`${url}/estimate`).send({
      dueDate,
      hours: 6,
      termsHash: (await get()).termsHash,
      signatureType: 'typed',
      signature: 'Employee Name',
      agreed: true,
      ...extra,
    });
  const approve = async () =>
    boss.agent
      .post(`${url}/decision`)
      .send({ approve: true, proposalHash: (await get()).proposal.hash });
  return { boss, employee, other, url, get, estimate, approve };
}

describe('assigning work', () => {
  it('needs permission, and only the two people can see the record', async () => {
    const { boss, employee, other, url } = await setup();
    await employee.agent.post(API).send({}).expect(403);
    await employee.agent.get(`${API}/people`).expect(403);
    await other.agent.get(url).expect(404);
    await other.agent.get(`${url}/pdf`).expect(404);
    expect((await other.agent.get(API)).body.assignments).toEqual([]);
    await boss.agent.get(url).expect(200);
    await employee.agent.get(url).expect(200);
  });

  it('refuses a screen that shows a different user from the signed-in one', async () => {
    const { boss, employee, url, get, estimate, approve } = await setup();
    await estimate('2026-03-06');
    await approve();
    // A tab still showing the boss, while the cookie now belongs to the employee.
    const res = await employee.agent
      .post(`${url}/submit`)
      .set('X-Screen-User', boss.id)
      .send({ note: 'Done' })
      .expect(409);
    expect(res.body.details).toEqual({ reason: 'user_changed' });
    await employee.agent.get(url).set('X-Screen-User', boss.id).expect(409);
    expect((await get()).status).toBe('in_progress');
    await employee.agent.get(url).set('X-Screen-User', employee.id).expect(200);
    // And the boss can never submit, whatever the screen says.
    await boss.agent.post(`${url}/submit`).send({ note: 'Done' }).expect(403);
  });

  it('only the employee signs, only the boss approves', async () => {
    const { boss, employee, url, get, estimate } = await setup();
    await boss.agent.post(`${url}/estimate`).send({}).expect(403);
    expect((await estimate('2026-03-06', { agreed: false })).status).toBe(400);
    expect((await estimate('2026-03-01')).status).toBe(400); // in the past
    expect((await estimate('2026-03-06', { termsHash: 'a'.repeat(64) })).status).toBe(
      409,
    );
    expect((await estimate('2026-03-06')).status).toBe(200);
    const { proposal } = await get();
    const body = { approve: true, proposalHash: proposal.hash };
    await employee.agent.post(`${url}/decision`).send(body).expect(403);
    await boss.agent
      .post(`${url}/decision`)
      .send({ approve: false, proposalHash: proposal.hash })
      .expect(400); // a reason is required
  });

  it('locks the signed promise and keeps it when the date changes', async () => {
    const { boss, employee, url, get, estimate, approve } = await setup();
    await estimate('2026-03-06');
    const results = await Promise.all([approve(), approve()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);

    let record = await get();
    expect(record.status).toBe('in_progress');
    expect(record.agreements).toHaveLength(1);
    expect(record.agreements[0]).toMatchObject({
      dueDate: '2026-03-06',
      signature: 'Employee Name',
      version: 1,
    });
    expect(record.agreements[0]).not.toHaveProperty('ip');
    expect((await Assignment.findById(record._id)).agreements[0].ip).toBeTruthy();

    // A date change needs a reason, and changes nothing until approved.
    expect((await estimate('2026-03-10')).status).toBe(400);
    expect((await estimate('2026-03-10', { note: 'Part is late' })).status).toBe(200);
    clock.set('2026-03-07T09:00:00Z');
    expect((await get()).overdue).toBe(true);
    await approve().then((r) => expect(r.status).toBe(200));
    record = await get();
    expect(record.agreements.map((g) => g.dueDate)).toEqual(['2026-03-06', '2026-03-10']);
    expect(record.events.at(-1).text).toContain('2026-03-06 had already passed');
    await employee.agent.put(url).send({}).expect(404);
    await boss.agent.delete(url).expect(404);
  });

  it('flags lateness only after the whole agreed day, and records notices', async () => {
    const { boss, employee, url, get, estimate, approve } = await setup();
    await estimate('2026-03-06');
    await approve();
    const notice = { message: 'This is late' };
    clock.set('2026-03-06T23:00:00Z');
    expect((await get()).overdue).toBe(false);
    await boss.agent.post(`${url}/late-notice`).send(notice).expect(409);
    clock.set('2026-03-07T01:00:00Z');
    expect((await get()).overdue).toBe(true);
    await employee.agent.post(`${url}/late-notice`).send(notice).expect(403);
    const sent = await boss.agent.post(`${url}/late-notice`).send(notice).expect(200);
    const replyUrl = `${url}/notices/${sent.body.assignment.notices[0]._id}/reply`;
    await boss.agent.post(replyUrl).send({ reply: 'x' }).expect(403);
    await employee.agent.post(replyUrl).send({ reply: 'Part was late' }).expect(200);
    await employee.agent.post(replyUrl).send({ reply: 'again' }).expect(409);
    await employee.agent.post(`${url}/submit`).send({ note: 'Done' }).expect(200);
    const record = await get();
    expect(record).toMatchObject({ submittedLate: true, overdue: false });
    expect(record.notices[0].reply).toBe('Part was late');
  });

  it('does not count review time, and keeps the date when sent back', async () => {
    const { boss, employee, url, get, estimate, approve } = await setup();
    await estimate('2026-03-06');
    await approve();
    clock.set('2026-03-05T10:00:00Z');
    await employee.agent.post(`${url}/submit`).send({ note: 'Done' }).expect(200);
    clock.set('2026-03-20T10:00:00Z');
    expect((await get()).submittedLate).toBe(false);
    await boss.agent.post(`${url}/review`).send({ approve: false }).expect(400);
    await boss.agent
      .post(`${url}/review`)
      .send({ approve: false, comment: 'Results missing' })
      .expect(200);
    expect(await get()).toMatchObject({ status: 'in_progress', overdue: true });
  });

  it('never calls unsigned work late, and a changed task must be signed again', async () => {
    const { boss, employee, url, get, estimate, approve } = await setup();
    clock.set('2026-04-01T09:00:00Z');
    await boss.agent.post(`${url}/late-notice`).send({ message: 'x' }).expect(409);
    await employee.agent
      .post(`${url}/decline`)
      .send({ reason: 'Unclear', termsHash: (await get()).termsHash })
      .expect(200);
    await estimate('2026-04-10');
    await approve();
    const oldHash = (await get()).termsHash;
    await boss.agent
      .post(`${url}/revise`)
      .send({ title: 'Vibration test v2', doneMeans: 'Report too' })
      .expect(200);
    const record = await get();
    expect(record).toMatchObject({ status: 'awaiting_estimate', activeVersion: null });
    // The first promise is still on record with its original wording.
    expect(record.agreements[0].terms.title).toBe('Vibration test');
    expect((await estimate('2026-04-12', { termsHash: oldHash })).status).toBe(409);
  });

  it('gives the boss a dated signed document as soon as the employee signs', async () => {
    const { boss, url, get, estimate, approve } = await setup();
    const words = async () =>
      workDocument(await get(), clock.now())
        .map(([, value]) => (typeof value === 'string' ? value : ''))
        .join('\n');
    await estimate('2026-03-06');
    await boss.agent
      .get(`${url}/pdf`)
      .expect(200)
      .expect('Content-Disposition', /work-signed-2026-03-02\.pdf/);
    let text = await words();
    expect(text).toContain('Date signed: 2 March 2026');
    expect(text).toContain('Promised finish date: 6 March 2026');
    expect(text).toContain('Date assigned: 2 March 2026');
    expect(text).toContain('Boss approval: not approved yet');
    clock.set('2026-03-03T09:00:00Z');
    await approve();
    text = await words();
    expect(text).toContain('Date approved: 3 March 2026');
    expect(text).toContain('Date signed: 2 March 2026');
  });

  it('exports the record as a PDF', async () => {
    const { employee, url, estimate, approve } = await setup();
    await estimate('2026-03-06');
    await approve();
    await employee.agent.get(`${url}/pdf`).expect(200).expect('Content-Type', /pdf/);
  });
});
