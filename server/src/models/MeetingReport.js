const { Schema, model } = require('mongoose');

const schema = new Schema(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    meetingId: { type: Schema.Types.ObjectId, ref: 'Meeting', required: true },
    // `generating` is a claim held while the model is being called.
    status: { type: String, enum: ['generating', 'draft', 'published'], required: true },
    claimToken: String,
    claimedAt: Date,
    generatedJson: { type: Schema.Types.Mixed, default: null },
    // Exactly what the model was given, for the "Source data" view.
    inputJson: { type: Schema.Types.Mixed, default: null },
    model: String,
    promptVersion: String,
    editedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    publishedAt: { type: Date, default: null },
  },
  { timestamps: true, minimize: false },
);
// At most one report per meeting.
schema.index({ meetingId: 1 }, { unique: true });

module.exports = model('MeetingReport', schema);
