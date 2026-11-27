const { Schema, model } = require('mongoose');

// superseded = a future meeting dropped by an amendment or project completion.
const STATUSES = ['scheduled', 'completed', 'missed', 'cancelled', 'superseded'];

const schema = new Schema(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    // Which signed revision generated it, and its position in that schedule.
    revision: { type: Number, required: true },
    sequence: { type: Number, required: true },
    weekNumber: { type: Number, required: true },
    scheduledAt: { type: Date, required: true },
    status: { type: String, enum: STATUSES, default: 'scheduled' },
    scribeId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    minutesSubmittedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
schema.index({ projectId: 1, revision: 1, sequence: 1 }, { unique: true });
schema.index({ status: 1, scheduledAt: 1 });

module.exports = model('Meeting', schema);
