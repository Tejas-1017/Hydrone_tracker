const { Schema, model } = require('mongoose');

const STATUSES = ['draft', 'pending_signatures', 'active', 'completed'];

// The only legal status changes.
const TRANSITIONS = {
  draft: ['pending_signatures'],
  pending_signatures: ['pending_signatures', 'active'], // self = amendment
  active: ['pending_signatures', 'completed'],
  completed: [],
};

const schema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true },
    // Calendar date (YYYY-MM-DD) in `timezone`; the whole day counts.
    deadline: { type: String, required: true },
    timezone: { type: String, required: true, default: 'UTC' },
    status: { type: String, enum: STATUSES, default: 'draft' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },

    // Short mutex that serialises content, member and status changes.
    contentLock: {
      token: { type: String, default: null },
      expiresAt: { type: Date, default: null },
    },

    // Signing state. `revision` increases on every sign-off request/amendment.
    revision: { type: Number, default: 0 },
    documentHash: { type: String, default: null },
    signingSnapshot: { type: Schema.Types.Mixed, default: null },
    pendingSignerIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    activatedAt: { type: Date, default: null },
    // Permanent record of every version that was fully signed.
    signedVersions: [
      {
        _id: false,
        revision: Number,
        documentHash: String,
        snapshot: Schema.Types.Mixed,
        lockedAt: Date,
      },
    ],
  },
  { timestamps: true, minimize: false },
);

module.exports = model('Project', schema);
module.exports.STATUSES = STATUSES;
module.exports.TRANSITIONS = TRANSITIONS;
