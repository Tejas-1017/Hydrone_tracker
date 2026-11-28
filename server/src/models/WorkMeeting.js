const { Schema, model } = require('mongoose');

// A meeting held in Zoom, Google Meet or Teams; the app keeps the link.
const schema = new Schema(
  {
    organiserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    attendeeIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    title: { type: String, required: true },
    link: { type: String, required: true },
    // Set when the app created the meeting in Zoom.
    zoomMeetingId: { type: String, default: null },
    notes: { type: String, default: '' },
    startsAt: { type: Date, required: true }, // the first meeting
    timezone: { type: String, required: true },
    repeat: { type: String, enum: ['none', 'weekly'], default: 'none' },
    until: { type: String, default: null }, // last day, YYYY-MM-DD
    status: { type: String, enum: ['active', 'cancelled'], default: 'active' },
  },
  { timestamps: true },
);
schema.index({ organiserId: 1 });
schema.index({ attendeeIds: 1 });

module.exports = model('WorkMeeting', schema);
