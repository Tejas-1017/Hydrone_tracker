const { Schema, model } = require('mongoose');

const STATUSES = [
  'awaiting_estimate',
  'declined',
  'awaiting_approval',
  'in_progress',
  'submitted',
  'completed',
  'cancelled',
];

const person = { type: Schema.Types.ObjectId, ref: 'User', required: true };

// What the employee signed: the task wording plus their own estimate.
const signedFields = {
  terms: { title: String, details: String, doneMeans: String, difficulty: String },
  dueDate: String, // YYYY-MM-DD in `timezone`
  hours: Number,
  note: String,
  hash: String,
  signatureType: { type: String, enum: ['drawn', 'typed'] },
  signature: String,
  signedAt: Date,
  ip: String,
};

const schema = new Schema(
  {
    bossId: person,
    employeeId: person,
    title: { type: String, required: true },
    details: { type: String, default: '' },
    doneMeans: { type: String, required: true },
    // Set by the boss and part of what the employee signs.
    difficulty: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium' },
    // Awarded when the boss approves the finished work.
    points: {
      type: new Schema(
        {
          base: Number,
          bonus: Number,
          total: Number,
          result: { type: String, enum: ['early', 'on_time', 'late'] },
          daysEarly: Number,
          awardedAt: Date,
        },
        { _id: false },
      ),
      default: null,
    },
    neededBy: { type: String, default: null }, // the boss's wish, not a promise
    timezone: { type: String, required: true },
    status: { type: String, enum: STATUSES, default: 'awaiting_estimate' },
    // Signed by the employee, waiting for the boss. While in progress this is a
    // request to change the date; the agreed date stays until it is approved.
    proposal: { type: new Schema(signedFields, { _id: false }), default: null },
    // Approved promises. Only ever appended to.
    agreements: [
      new Schema(
        { ...signedFields, version: Number, approvedAt: Date, approvedByName: String },
        { _id: false },
      ),
    ],
    // The employee's progress notes. Only ever appended to.
    updates: [new Schema({ at: Date, text: String }, { _id: false })],
    // The agreement in force; null before approval or after the task is changed.
    activeVersion: { type: Number, default: null },
    submittedAt: { type: Date, default: null },
    notices: [
      {
        message: String,
        sentAt: Date,
        dueDate: String,
        reply: { type: String, default: null },
        repliedAt: { type: Date, default: null },
      },
    ],
    // The history. Only ever appended to.
    events: [
      new Schema(
        { at: Date, by: person, byName: String, text: String, comment: String },
        { _id: false },
      ),
    ],
    // Every change is guarded by this, so two actions cannot both win.
    rev: { type: Number, default: 0 },
  },
  { timestamps: true },
);
schema.index({ bossId: 1 });
schema.index({ employeeId: 1 });

module.exports = model('Assignment', schema);
module.exports.STATUSES = STATUSES;
