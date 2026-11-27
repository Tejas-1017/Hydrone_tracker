const AuditLog = require('../models/AuditLog');
const clock = require('./clock');

// A logging failure must not undo or fail the action that already happened.
async function record(actorId, action, projectId, targetId = null) {
  try {
    await AuditLog.create({ actorId, action, projectId, targetId, at: clock.now() });
  } catch (err) {
    console.error(`Audit write failed (${action}):`, err.message);
  }
}

module.exports = { record };
