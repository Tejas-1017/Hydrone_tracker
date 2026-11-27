const { Schema, model } = require('mongoose');

const schema = new Schema(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    meetingId: { type: Schema.Types.ObjectId, ref: 'Meeting', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    done: { type: String, default: '' },
    blocked: { type: String, default: '' },
    next: { type: String, default: '' },
    submittedAt: { type: Date, required: true },
  },
  { timestamps: true },
);
schema.index({ meetingId: 1, userId: 1 }, { unique: true });

module.exports = model('WeeklyCheckin', schema);
