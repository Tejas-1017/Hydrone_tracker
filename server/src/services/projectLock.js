const { randomUUID } = require('node:crypto');
const Project = require('../models/Project');
const { HttpError } = require('./http');

const LOCK_MS = 30_000;

/**
 * Runs `fn(project)` while holding the project's content lock. Taking the lock
 * is one atomic update that also checks the status, so nothing can change the
 * status between the check and the work.
 */
async function withProjectLock(projectId, allowedStatuses, fn) {
  const token = randomUUID();
  const now = new Date(); // lock expiry uses real time
  const project = await Project.findOneAndUpdate(
    {
      _id: projectId,
      status: { $in: allowedStatuses },
      $or: [{ 'contentLock.token': null }, { 'contentLock.expiresAt': { $lt: now } }],
    },
    {
      $set: { contentLock: { token, expiresAt: new Date(now.getTime() + LOCK_MS) } },
    },
    { returnDocument: 'after' },
  );
  if (!project) {
    const current = await Project.findById(projectId);
    if (!current) throw new HttpError(404, 'Project not found');
    if (!allowedStatuses.includes(current.status)) {
      throw new HttpError(409, `Not allowed while the project is ${current.status}`);
    }
    throw new HttpError(409, 'Project is being changed; try again');
  }
  try {
    return await fn(project);
  } finally {
    await Project.updateOne(
      { _id: projectId, 'contentLock.token': token },
      { $set: { contentLock: { token: null, expiresAt: null } } },
    );
  }
}

module.exports = { withProjectLock };
