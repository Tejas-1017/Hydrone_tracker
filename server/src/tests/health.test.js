const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { createApp } = require('../app');
const { connectDb, disconnectDb } = require('../db');

describe('GET /api/health', () => {
  let mongo;
  const app = createApp();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
  }, 300000); // first run downloads the MongoDB binary

  afterAll(async () => {
    await disconnectDb();
    await mongo?.stop();
  });

  it('returns 503 when the database is disconnected', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'degraded', db: 'disconnected' });
  });

  it('returns 200 when the database is connected', async () => {
    await connectDb(mongo.getUri());
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', db: 'connected' });
  });
});
