const Project = require('../models/Project');
const meetings = require('./meetings');

/**
 * Follow-up work after the last signature. Safe to run repeatedly: the cron job
 * calls it again to repair a crash between locking and this step.
 */
async function onActivated(projectId) {
  const project = await Project.findById(projectId);
  if (!project || project.status !== 'active') return;
  const { revision, documentHash, signingSnapshot, activatedAt } = project;
  await Project.updateOne(
    { _id: projectId, 'signedVersions.revision': { $ne: revision } },
    {
      $push: {
        signedVersions: {
          revision,
          documentHash,
          snapshot: signingSnapshot,
          lockedAt: activatedAt,
        },
      },
    },
  );
  await meetings.generateMeetings(project);
}

/** Pauses the old schedule; signing again builds a new one. */
async function onAmended(project) {
  await meetings.supersedeFuture(project._id, project.revision);
}

async function reconcileActive() {
  const active = await Project.find({ status: 'active' }).select('_id');
  for (const { _id } of active) await onActivated(_id);
}

module.exports = { onActivated, onAmended, reconcileActive };
