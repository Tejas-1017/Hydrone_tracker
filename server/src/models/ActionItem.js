const { Schema, model } = require('mongoose');

const STATUSES = ['not_started', 'in_progress', 'blocked', 'done'];

const schema = new Schema(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    title: { type: String, required: true, trim: true },
    assigneeId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    dueDate: { type: String, required: true }, // YYYY-MM-DD
    status: { type: String, enum: STATUSES, default: 'not_started' },
    // The meeting it is currently on, and every meeting it has been on.
    meetingId: { type: Schema.Types.ObjectId, ref: 'Meeting', default: null },
    meetingIds: [{ type: Schema.Types.ObjectId, ref: 'Meeting' }],
    carriedFromMeetingId: { type: Schema.Types.ObjectId, ref: 'Meeting', default: null },
    // Who assigned it and when, and when it was finished (for the project feed).
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    assignedAt: Date,
    completedAt: { type: Date, default: null },
    // Set for items created by minutes; makes that creation repeatable safely.
    sourceKey: { type: String },
  },
  { timestamps: true },
);
schema.index({ projectId: 1, meetingId: 1 });
schema.index({ sourceKey: 1 }, { unique: true, sparse: true });

module.exports = model('ActionItem', schema);
module.exports.STATUSES = STATUSES;
