// `npm run demo`: a throwaway database, sample data, API and web app.
// Nothing is saved, no email is sent and no external service is called.
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const path = require('node:path');

// Set before config is loaded, and override anything in server/.env.
Object.assign(process.env, {
  NODE_ENV: 'development',
  PORT: '4000',
  CLIENT_ORIGIN: 'http://localhost:5173',
  JWT_SECRET: randomBytes(32).toString('hex'),
  LLM_OFFLINE: '1',
  SMTP_HOST: '',
});

const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { connectDb, disconnectDb } = require('./db');
const { createApp } = require('./app');
const { startJobs, runJobs } = require('./jobs');
const { seedDemo, PASSWORD, ACCOUNTS } = require('./demoData');

async function main() {
  console.log('Starting a temporary database (first run downloads MongoDB)...');
  const mongo = await MongoMemoryServer.create();
  await connectDb(mongo.getUri());
  await seedDemo(await bcrypt.hash(PASSWORD, 12));
  await runJobs(); // drafts the report for tomorrow's meeting

  const server = createApp().listen(4000, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  startJobs();

  const client = path.join(__dirname, '..', '..', 'client');
  const vite = path.join(
    path.dirname(require.resolve('vite/package.json')),
    'bin',
    'vite.js',
  );
  const web = spawn(process.execPath, [vite, '--strictPort'], {
    cwd: client,
    stdio: 'inherit',
  });

  console.log('\nDemo ready: open http://localhost:5173');
  console.log(`Password for every account: ${PASSWORD}`);
  for (const a of ACCOUNTS) console.log(`  ${a.email.padEnd(22)} ${a.about}`);
  console.log('Walkthrough: DEMO.md. Press Ctrl+C to stop.\n');

  let stopping = false;
  const stop = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    web.kill();
    server.close();
    await disconnectDb();
    await mongo.stop();
    process.exit(code);
  };
  process.on('SIGINT', () => stop());
  process.on('SIGTERM', () => stop());
  web.on('exit', (code) => stop(code ?? 1));
}

main().catch((err) => {
  console.error('Demo failed:', err.message);
  process.exit(1);
});
