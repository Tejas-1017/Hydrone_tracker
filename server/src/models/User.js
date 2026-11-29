const { Schema, model } = require('mongoose');

const schema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    globalRole: { type: String, enum: ['admin', 'user'], default: 'user' },
    // Granted by an admin. Admins can always create projects.
    canCreateProjects: { type: Boolean, default: false },
    // WhatsApp is used only when the person adds a number and opts in.
    phone: { type: String, default: '' },
    whatsappOptIn: { type: Boolean, default: false },
    // The person said no themselves; nobody else may turn it back on.
    whatsappOptedOut: { type: Boolean, default: false },
    // Which boss added them, and their unused set-password link (hash only).
    addedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    invite: {
      type: new Schema({ tokenHash: String, expiresAt: Date }, { _id: false }),
      default: null,
    },
    // Set by a boss's temporary password: nothing works until it is replaced.
    mustChangePassword: { type: Boolean, default: false },
    // Raised on every password change, which signs out older sessions.
    sessionVersion: { type: Number, default: 0 },
    // A "boss": may assign work and review it. Granted by an admin.
    canAssignWork: { type: Boolean, default: false },
  },
  { timestamps: true },
);

schema.methods.toPublic = function toPublic() {
  const { _id, name, email, globalRole, canCreateProjects, canAssignWork } = this;
  return {
    mustChangePassword: Boolean(this.mustChangePassword),
    id: String(_id),
    name,
    email,
    globalRole,
    canCreateProjects,
    canAssignWork,
  };
};

module.exports = model('User', schema);
