const { Schema, model } = require('mongoose');

const schema = new Schema(
  { key: { type: String, required: true, unique: true } },
  { timestamps: true },
);

module.exports = model('ReminderLog', schema);
