const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { connectDb, disconnectDb } = require('../db');
const User = require('../models/User');
const clock = require('../services/clock');

function useDb() {
  let mongo;
  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await connectDb(mongo.getUri());
    // Unique indexes must exist before tests rely on them.
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  }, 300000);
  afterEach(async () => {
    clock.reset();
    const all = Object.values(mongoose.connection.collections);
    await Promise.all(all.map((c) => c.deleteMany({})));
  });
  afterAll(async () => {
    await disconnectDb();
    await mongo?.stop();
  });
}

/** Registers a user and returns a cookie-keeping agent for them. */
async function makeUser(app, name, extra = {}) {
  const agent = request.agent(app);
  const email = `${name}@example.test`;
  const res = await agent
    .post('/api/auth/register')
    .send({ name, email, password: 'password123' });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  const id = res.body.user.id;
  if (Object.keys(extra).length) await User.updateOne({ _id: id }, extra);
  return { agent, id, email, name };
}

/** A project awaiting signatures from a lead, a member and an approver. */
async function makeProject(app, overrides = {}) {
  const lead = await makeUser(app, 'lead', { canCreateProjects: true });
  const member = await makeUser(app, 'member');
  const approver = await makeUser(app, 'approver');
  const viewer = await makeUser(app, 'viewer');
  const created = await lead.agent
    .post('/api/projects')
    .send({ title: 'T', description: 'D', deadline: '2099-01-01', ...overrides })
    .expect(201);
  const id = created.body.project._id;
  const url = `/api/projects/${id}`;
  for (const [user, projectRole] of [
    [member, 'member'],
    [approver, 'approver'],
    [viewer, 'viewer'],
  ]) {
    await lead.agent
      .post(`${url}/members`)
      .send({ email: user.email, projectRole, mustSign: projectRole !== 'viewer' })
      .expect(201);
  }
  const res = await lead.agent.post(`${url}/request-signoff`).expect(200);
  const sign = async (user, extra = {}) => {
    const current = (await user.agent.get(url)).body.project;
    return user.agent.post(`${url}/signatures`).send({
      type: 'typed',
      signature: user.name,
      documentHash: current.documentHash,
      ...extra,
    });
  };
  const signAll = async () => {
    for (const user of [lead, member, approver]) {
      const result = await sign(user);
      if (result.status !== 201) throw new Error(JSON.stringify(result.body));
    }
  };
  return {
    lead,
    member,
    approver,
    viewer,
    id,
    url,
    sign,
    signAll,
    project: res.body.project,
  };
}

module.exports = { useDb, makeUser, makeProject };
