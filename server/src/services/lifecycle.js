const Project = require('../models/Project');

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
}

async function onAmended() {}

module.exports = { onActivated, onAmended };
