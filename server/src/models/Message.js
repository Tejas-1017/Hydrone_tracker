const { Schema, model } = require('mongoose');

const schema = new Schema({
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, required: true, trim: true },
  at: { type: Date, required: true },
});
schema.index({ projectId: 1, at: -1 });

module.exports = model('Message', schema);
