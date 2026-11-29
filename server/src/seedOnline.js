// Puts sample data into an EMPTY online database, for showing the app.
// MONGODB_URI and DEMO_PASSWORD must be set in the terminal first.
// It never sends messages or creates meetings in outside services.
const { MONGODB_URI, DEMO_PASSWORD } = process.env;
if (!MONGODB_URI || !DEMO_PASSWORD || DEMO_PASSWORD.length < 12) {
  console.error('Set MONGODB_URI, and a DEMO_PASSWORD of 12 or more characters.');
  process.exit(1);
}
// Set before the app loads, so server/.env cannot switch real sending on.
for (const key of [
  'SMTP_HOST',
  'WHATSAPP_API_URL',
  'WHATSAPP_API_TOKEN',
  'WHATSAPP_SESSION_ID',
  'ZOOM_ACCOUNT_ID',
  'ZOOM_CLIENT_ID',
  'ZOOM_CLIENT_SECRET',
]) {
  process.env[key] = '';
}
process.env.LLM_OFFLINE = '1';
process.env.JWT_SECRET ||= 'unused-by-this-script-'.repeat(2);

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { connectDb, disconnectDb } = require('./db');
require('./app'); // registers every model
const User = require('./models/User');
const { seedDemo, ACCOUNTS } = require('./demoData');

async function main() {
  await connectDb(MONGODB_URI);
  if (await User.exists({})) {
    throw new Error('This database already has accounts. Nothing was changed.');
  }
  // The unique indexes protect against duplicates; create them first.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  await seedDemo(await bcrypt.hash(DEMO_PASSWORD, 12));
  console.log('Sample data added. Sign in with your DEMO_PASSWORD:');
  for (const a of ACCOUNTS) console.log(`  ${a.email.padEnd(20)} ${a.about}`);
}

main()
  .catch((err) => {
    console.error(err.message);
    if (/auth/i.test(err.message)) {
      console.error('=> The database username or password is wrong.');
    } else if (/not authorized/i.test(err.message)) {
      console.error('=> This database user needs readWrite on project-tracker.');
    } else if (/server selection|timed out|ENOTFOUND|ECONN/i.test(err.message)) {
      console.error(
        '=> Could not reach it: check Network Access and that the cluster is not paused.',
      );
    }
    process.exitCode = 1;
  })
  .finally(disconnectDb);
