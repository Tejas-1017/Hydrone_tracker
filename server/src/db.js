const mongoose = require('mongoose');

async function connectDb(uri) {
  // Online databases can be slow to answer, especially after being resumed.
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 20000 });
}

async function disconnectDb() {
  await mongoose.disconnect();
}

module.exports = { connectDb, disconnectDb };
