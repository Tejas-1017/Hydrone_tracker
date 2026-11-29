const { Schema, model } = require('mongoose');

// WhatsApp messages waiting for the relay that runs next to OpenWA.
const schema = new Schema({
  to: { type: String, required: true },
  // Cleared once handled: it can contain a set-password link.
  message: { type: String, default: null },
  status: {
    type: String,
    enum: ['pending', 'sending', 'sent', 'failed', 'blocked', 'expired'],
    default: 'pending',
  },
  attempts: { type: Number, default: 0 },
  createdAt: { type: Date, required: true },
  nextTryAt: { type: Date, required: true },
  claimedAt: Date,
  finishedAt: Date,
});
schema.index({ status: 1, nextTryAt: 1 });
// Old records disappear on their own after a week.
schema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });

module.exports = model('OutboxMessage', schema);
