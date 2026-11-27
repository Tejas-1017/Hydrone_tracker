const { createHash } = require('node:crypto');
const { z } = require('zod');
const Project = require('../models/Project');
const ProjectMember = require('../models/ProjectMember');
const Signature = require('../models/Signature');
const User = require('../models/User');
const { HttpError, objectId } = require('./http');
const { withProjectLock } = require('./projectLock');
const projects = require('./projects');
const lifecycle = require('./lifecycle');
const audit = require('./audit');
const clock = require('./clock');

const signSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('typed'),
    signature: z.string().trim().min(2).max(100),
    documentHash: z.string().length(64),
  }),
  z.strictObject({
    type: z.literal('drawn'),
    signature: z
      .string()
      .max(500_000)
      .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/, 'Must be a PNG image'),
    documentHash: z.string().length(64),
  }),
]);

const amendSchema = z.strictObject({
  changes: projects.updateSchema.default({}),
  upsertMembers: z.array(projects.memberSchema).max(100).default([]),
  removeMemberIds: z.array(objectId).max(100).default([]),
});

const contentOf = (p) => ({
  title: p.title,
  description: p.description,
  deadline: p.deadline,
  timezone: p.timezone,
});

/** Canonical form of everything a signature covers. Key order is fixed here. */
function buildSnapshot(content, members) {
  return {
    ...contentOf(content),
    members: members
      .map((m) => ({
        userId: String(m.userId),
        projectRole: m.projectRole,
        mustSign: m.mustSign,
      }))
      .sort((a, b) => a.userId.localeCompare(b.userId)),
  };
}

const hashSnapshot = (snapshot) =>
  createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');

function signingState(project, snapshot) {
  const signers = snapshot.members.filter((m) => m.mustSign).map((m) => m.userId);
  if (!signers.length) throw new HttpError(400, 'At least one member must sign');
  return {
    status: 'pending_signatures',
    revision: project.revision + 1,
    signingSnapshot: snapshot,
    documentHash: hashSnapshot(snapshot),
    pendingSignerIds: signers,
    activatedAt: null,
  };
}

/** Writes the new signing state, only if we still hold the lock. */
async function commitSigningState(project, update) {
  const saved = await Project.findOneAndUpdate(
    { _id: project._id, 'contentLock.token': project.contentLock.token },
    { $set: update },
    { returnDocument: 'after' },
  );
  if (!saved) throw new HttpError(409, 'Project is being changed; try again');
  return saved;
}

function requestSignoff(projectId) {
  return withProjectLock(projectId, ['draft'], async (project) => {
    projects.assertFutureDeadline(project);
    const members = await ProjectMember.find({ projectId });
    const snapshot = buildSnapshot(project, members);
    return commitSigningState(project, signingState(project, snapshot));
  });
}

/** Changes signed (or being signed) content. All old signatures stop counting. */
function amend(projectId, input) {
  const { changes, upsertMembers, removeMemberIds } = input;
  return withProjectLock(projectId, ['pending_signatures', 'active'], async (project) => {
    const content = { ...contentOf(project), ...changes };
    if (changes.deadline || changes.timezone) projects.assertFutureDeadline(content);

    // Plan and validate the whole member list before writing anything.
    const current = await ProjectMember.find({ projectId });
    const planned = new Map(current.map((m) => [String(m.userId), m]));
    for (const id of removeMemberIds) {
      if (!planned.delete(id)) throw new HttpError(404, 'Member not found');
    }
    const upserts = [];
    for (const { email, projectRole, mustSign } of upsertMembers) {
      if (mustSign && projectRole === 'viewer') {
        throw new HttpError(400, 'Viewers cannot be required to sign');
      }
      const user = await User.findOne({ email });
      if (!user) throw new HttpError(404, `No registered user: ${email}`);
      const member = { userId: user._id, projectRole, mustSign };
      planned.set(String(user._id), member);
      upserts.push(member);
    }
    const members = [...planned.values()];
    if (!members.some((m) => m.projectRole === 'lead')) {
      throw new HttpError(409, 'A project needs at least one lead');
    }
    const snapshot = buildSnapshot(content, members);
    if (hashSnapshot(snapshot) === project.documentHash) {
      throw new HttpError(400, 'The amendment changes nothing');
    }

    // Invalidate signatures first: if a later write fails, nothing stays signed.
    const saved = await commitSigningState(project, {
      ...content,
      ...signingState(project, snapshot),
    });
    await ProjectMember.deleteMany({ projectId, userId: { $in: removeMemberIds } });
    for (const m of upserts) {
      await ProjectMember.updateOne({ projectId, userId: m.userId }, m, {
        upsert: true,
      });
    }
    await lifecycle.onAmended(saved);
    return saved;
  });
}

async function sign(project, user, input, ip) {
  if (project.status !== 'pending_signatures') {
    throw new HttpError(409, 'This project is not awaiting signatures');
  }
  if (input.documentHash !== project.documentHash) {
    throw new HttpError(409, 'The document changed. Reload and review it again.');
  }
  const userId = user._id;
  if (
    !project.signingSnapshot.members.some(
      (m) => m.userId === String(userId) && m.mustSign,
    )
  ) {
    throw new HttpError(403, 'You are not a required signer');
  }
  const { revision, documentHash } = project;
  let duplicate = false;
  try {
    await Signature.create({
      projectId: project._id,
      revision,
      userId,
      type: input.type,
      signature: input.signature,
      signedAt: clock.now(),
      ip,
      documentHash,
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
    // Carry on: if an earlier attempt saved the signature but stopped before
    // the update below, this finishes it. Otherwise the guard rejects it.
    duplicate = true;
  }

  // One atomic step: remove this signer and, if none remain, lock the project.
  const updated = await Project.findOneAndUpdate(
    {
      _id: project._id,
      status: 'pending_signatures',
      revision,
      documentHash,
      pendingSignerIds: userId,
    },
    [
      {
        $set: {
          pendingSignerIds: {
            $filter: { input: '$pendingSignerIds', cond: { $ne: ['$$this', userId] } },
          },
        },
      },
      {
        $set: {
          status: {
            $cond: [
              { $eq: [{ $size: '$pendingSignerIds' }, 0] },
              'active',
              'pending_signatures',
            ],
          },
          activatedAt: {
            $cond: [{ $eq: [{ $size: '$pendingSignerIds' }, 0] }, clock.now(), null],
          },
        },
      },
    ],
    { returnDocument: 'after', updatePipeline: true },
  );
  if (!updated) {
    throw new HttpError(
      409,
      duplicate ? 'You have already signed' : 'The document changed. Reload it.',
    );
  }
  await audit.record(userId, 'signature.sign', project._id);
  if (updated.status === 'active') {
    await audit.record(userId, 'project.lock', project._id);
    await lifecycle.onActivated(updated._id);
  }
  return updated;
}

module.exports = {
  signSchema,
  amendSchema,
  buildSnapshot,
  hashSnapshot,
  requestSignoff,
  amend,
  sign,
};
