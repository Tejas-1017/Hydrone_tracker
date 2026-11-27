// Creates one admin: ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run seed -w server
const bcrypt = require('bcryptjs');
const config = require('./config');
const User = require('./models/User');
const { connectDb, disconnectDb } = require('./db');

async function main() {
  const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME = 'Admin' } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (8+ characters)');
  }
  await connectDb(config.MONGODB_URI);
  const result = await User.updateOne(
    { email: ADMIN_EMAIL.toLowerCase() },
    {
      $setOnInsert: {
        name: ADMIN_NAME,
        passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 12),
        globalRole: 'admin',
      },
    },
    { upsert: true },
  );
  console.log(result.upsertedCount ? 'Admin created' : 'User already exists; unchanged');
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(disconnectDb);
