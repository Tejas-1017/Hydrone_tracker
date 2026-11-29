// Sets a new password for the SAMPLE accounts in the online database:
//   npm run reset:demo-password
// Run it yourself. What you type is hidden and never saved to a file. Only the
// accounts ending in @demo.test are changed.
const readline = require('node:readline');

const DEMO_EMAILS = ['boss@demo.test', 'member@demo.test', 'admin@demo.test'];

// Signing in is not involved here, so the app's login secret is not required.
process.env.JWT_SECRET ||= 'unused-by-this-script-'.repeat(2);

const bcrypt = require('bcryptjs');
const User = require('./models/User');
const { connectDb, disconnectDb } = require('./db');

/** Returns how many sample accounts were changed. */
async function resetDemoPasswords(password) {
  const passwordHash = await bcrypt.hash(password, 12);
  const result = await User.updateMany(
    { email: { $in: DEMO_EMAILS } },
    // Also signs out anyone using the old password.
    { passwordHash, mustChangePassword: false, $inc: { sessionVersion: 1 } },
  );
  return result.modifiedCount;
}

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

async function main() {
  const host = process.env.DB_HOST;
  if (!host) throw new Error('Set DB_HOST to your database server address.');
  const user =
    (await ask('Database username (press Enter for tracker_demo): ')) || 'tracker_demo';
  const secret = await ask(`DATABASE password of ${user} (hidden): `, { hidden: true });
  const password = await ask('NEW demo password, 12+ characters (hidden): ', {
    hidden: true,
  });
  if (password.length < 12) throw new Error('The demo password needs 12+ characters.');
  if (
    (await ask('Type the new demo password again (hidden): ', { hidden: true })) !==
    password
  ) {
    throw new Error('The two demo passwords are different. Nothing was changed.');
  }
  console.log('Connecting...');
  await connectDb(
    `mongodb+srv://${encodeURIComponent(user)}:${encodeURIComponent(secret)}@${host}/project-tracker?retryWrites=true&w=majority`,
  );
  const changed = await resetDemoPasswords(password);
  if (!changed) throw new Error('No sample accounts were found. Nothing was changed.');
  console.log(`\nDone: new password set for ${changed} sample accounts.`);
  console.log('  Boss:     https://hydrone-tracker.vercel.app/boss      boss@demo.test');
  console.log(
    '  Employee: https://hydrone-tracker.vercel.app/employee  member@demo.test',
  );
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(
        /auth/i.test(err.message)
          ? 'The database username or password is wrong.'
          : err.message,
      );
      process.exitCode = 1;
    })
    .finally(disconnectDb);
}

module.exports = { resetDemoPasswords };
