// Run on the computer with OpenWA: npm run relay
// It takes WhatsApp messages queued by the ONLINE app and sends them through your
// local OpenWA. It asks for the database password (hidden, never saved) and for
// the only phone numbers it may message.
const path = require('node:path');
const readline = require('node:readline');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
// This process delivers to OpenWA itself; signing in is not involved.
process.env.WHATSAPP_MODE = 'direct';
process.env.JWT_SECRET ||= 'unused-by-this-script-'.repeat(2);

const { connectDb, disconnectDb } = require('./db');
const whatsapp = require('./services/whatsapp');
const { processOne, digits } = require('./services/relay');

const PAUSE_MS = 5000; // also keeps the sending rate low

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    if (hidden) {
      let shown = false;
      rl._writeToOutput = (text) => {
        if (!shown) rl.output.write(text);
        shown = true;
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  if (!whatsapp.isConfigured()) {
    throw new Error('Fill in the three WHATSAPP_ settings in server/.env first.');
  }
  const host = process.env.DB_HOST;
  if (!host) throw new Error('Set DB_HOST to your database server address.');
  const user =
    (await ask('Database username (press Enter for tracker_demo): ')) || 'tracker_demo';
  const secret = await ask(`DATABASE password of ${user} (hidden): `, { hidden: true });
  console.log(
    '\nType the phone numbers that AGREED to receive messages, with country code,\n' +
      'separated by commas. Nothing is sent to any other number.',
  );
  const typed = await ask('Allowed numbers: ');
  const allowed = new Set(
    typed
      .split(',')
      .map(digits)
      .filter((n) => n.length >= 8),
  );
  if (!allowed.size) throw new Error('Add at least one number, such as +919999999999.');

  console.log('Connecting...');
  await connectDb(
    `mongodb+srv://${encodeURIComponent(user)}:${encodeURIComponent(secret)}@${host}/project-tracker?retryWrites=true&w=majority`,
  );
  console.log(
    `RELAY RUNNING for ${allowed.size} number(s). Keep this window open. Ctrl+C stops it.`,
  );
  for (;;) {
    try {
      const result = await processOne(allowed);
      if (result) {
        const why = result.error ? ` (${result.error})` : '';
        const time = new Date().toLocaleTimeString();
        console.log(`${time}  number ${result.to}: ${result.status}${why}`);
      }
    } catch (err) {
      console.log(`Connection problem, trying again: ${err.name}`);
    }
    await wait(PAUSE_MS);
  }
}

main().catch(async (err) => {
  console.error(
    /auth/i.test(err.message)
      ? 'The database username or password is wrong.'
      : err.message,
  );
  await disconnectDb();
  process.exitCode = 1;
});
