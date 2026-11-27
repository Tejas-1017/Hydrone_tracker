const { Schema, model } = require('mongoose');

const schema = new Schema(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    meetingId: { type: Schema.Types.ObjectId, ref: 'Meeting', required: true },
    content: { type: String, required: true, immutable: true },
    decisions: { type: [String], immutable: true },
    actionItems: [{ type: Schema.Types.ObjectId, ref: 'ActionItem' }],
    writtenBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    submittedAt: { type: Date, required: true, immutable: true },
    locked: { type: Boolean, default: true, immutable: true },
    // Corrections are appended; the original text above never changes.
    addenda: [
      {
        _id: false,
        text: String,
        writtenBy: { type: Schema.Types.ObjectId, ref: 'User' },
        at: Date,
      },
    ],
  },
  { timestamps: true },
);
schema.index({ meetingId: 1 }, { unique: true });

module.exports = model('MeetingMinutes', schema);
