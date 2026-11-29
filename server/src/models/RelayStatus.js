const { Schema, model } = require('mongoose');

// One record the laptop relay keeps fresh, so the Boss section can show it.
const schema = new Schema({
  _id: String,
  seenAt: { type: Date, required: true },
  whatsappReady: { type: Boolean, required: true },
});

module.exports = model('RelayStatus', schema);
