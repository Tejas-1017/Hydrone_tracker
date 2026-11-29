const request = require('supertest');
const { createApp } = require('../app');
const User = require('../models/User');
const { resetDemoPasswords } = require('../resetDemoPassword');
const { useDb, makeUser } = require('./helpers');

useDb();
const app = createApp();

const login = (email, password) =>
  request(app).post('/api/auth/login').send({ email, password });

it('changes only the sample accounts', async () => {
  const sample = await makeUser(app, 'sample');
  await User.updateOne({ _id: sample.id }, { email: 'boss@demo.test' });
  const real = await makeUser(app, 'real');
  expect(await resetDemoPasswords('a-new-demo-password')).toBe(1);
  await login('boss@demo.test', 'a-new-demo-password').expect(200);
  await login('boss@demo.test', 'password123').expect(401);
  await login(real.email, 'password123').expect(200);
});
