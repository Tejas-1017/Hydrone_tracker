const config = require('./config');
const { connectDb } = require('./db');
const { createApp } = require('./app');
const { startJobs, runJobs } = require('./jobs');

async function main() {
  await connectDb(config.MONGODB_URI);
  await runJobs();
  startJobs();
  createApp().listen(config.PORT, (err) => {
    if (err) throw err;
    console.log(`API listening on http://localhost:${config.PORT}`);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
