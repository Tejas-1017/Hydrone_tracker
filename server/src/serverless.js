// The whole API as one request handler, for Vercel. A function instance may be
// reused, so the app and the database connection are created once and shared.
const config = require('./config');
const { connectDb } = require('./db');
const { createApp } = require('./app');

let app;
let connecting;

async function handler(req, res) {
  try {
    connecting ??= connectDb(config.MONGODB_URI).catch((err) => {
      connecting = null; // try again on the next request
      throw err;
    });
    await connecting;
  } catch (err) {
    console.error('Database connection failed:', err.message);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'The database is not reachable' }));
    return;
  }
  if (!app) {
    app = createApp();
    app.set('trust proxy', 1); // Vercel is the one proxy in front
  }
  app(req, res);
}

module.exports = handler;
