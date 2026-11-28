const { Schema, model } = require('mongoose');

const schema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    globalRole: { type: String, enum: ['admin', 'user'], default: 'user' },
    // Granted by an admin. Admins can always create projects.
    canCreateProjects: { type: Boolean, default: false },
    // A "boss": may assign work and review it. Granted by an admin.
    canAssignWork: { type: Boolean, default: false },
  },
  { timestamps: true },
);

schema.methods.toPublic = function toPublic() {
  const { _id, name, email, globalRole, canCreateProjects, canAssignWork } = this;
  return {
    id: String(_id),
    name,
    email,
    globalRole,
    canCreateProjects,
    canAssignWork,
  };
};

module.exports = model('User', schema);
