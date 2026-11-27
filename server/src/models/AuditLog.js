const { Schema, model } = require('mongoose');

const schema = new Schema({
  actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  action: { type: String, required: true },
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  targetId: { type: Schema.Types.ObjectId, default: null },
  at: { type: Date, required: true },
});
schema.index({ projectId: 1, at: 1 });

module.exports = model('AuditLog', schema);
