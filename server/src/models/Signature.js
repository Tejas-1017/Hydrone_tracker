const { Schema, model } = require('mongoose');

const schema = new Schema({
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  revision: { type: Number, required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: ['drawn', 'typed'], required: true },
  // PNG data URL (drawn) or the typed name.
  signature: { type: String, required: true },
  signedAt: { type: Date, required: true },
  ip: { type: String, default: '' },
  documentHash: { type: String, required: true },
});
// One signature per signer per revision.
schema.index({ projectId: 1, revision: 1, userId: 1 }, { unique: true });

module.exports = model('Signature', schema);
