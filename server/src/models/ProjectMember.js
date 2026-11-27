const { Schema, model } = require('mongoose');

const PROJECT_ROLES = ['lead', 'member', 'approver', 'viewer'];

const schema = new Schema(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    projectRole: { type: String, enum: PROJECT_ROLES, required: true },
    mustSign: { type: Boolean, default: false },
  },
  { timestamps: true },
);
schema.index({ projectId: 1, userId: 1 }, { unique: true });

module.exports = model('ProjectMember', schema);
module.exports.PROJECT_ROLES = PROJECT_ROLES;
