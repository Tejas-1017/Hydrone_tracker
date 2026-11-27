const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { connectDb, disconnectDb } = require('../db');
const User = require('../models/User');

function useDb() {
  let mongo;
  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await connectDb(mongo.getUri());
    // Unique indexes must exist before tests rely on them.
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  }, 300000);
  afterEach(async () => {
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

module.exports = { useDb, makeUser };
