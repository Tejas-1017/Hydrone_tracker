const { z } = require('zod');
const Project = require('../models/Project');
const ProjectMember = require('../models/ProjectMember');
const User = require('../models/User');
const { HttpError, objectId } = require('./http');
const { isTimeZone, localDate } = require('./dates');
const clock = require('./clock');

const contentFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(20000),
  deadline: z.iso.date(),
  timezone: z.string().refine(isTimeZone, 'Unknown time zone'),
};
const createSchema = z.strictObject({
  ...contentFields,
  timezone: contentFields.timezone.default('UTC'),
});
const updateSchema = z.strictObject(contentFields).partial();

const memberSchema = z.strictObject({
  email: z.email().transform((v) => v.toLowerCase()),
  projectRole: z.enum(ProjectMember.PROJECT_ROLES),
  mustSign: z.boolean().default(false),
});
const memberUpdateSchema = memberSchema.omit({ email: true });
const memberIdSchema = objectId;

function assertFutureDeadline({ deadline, timezone }) {
  if (deadline <= localDate(clock.now(), timezone)) {
    throw new HttpError(400, 'The deadline must be after today');
  }
}

function assertCanSign({ projectRole, mustSign }) {
  if (mustSign && projectRole === 'viewer') {
    throw new HttpError(400, 'Viewers cannot be required to sign');
  }
}

async function createProject(user, input) {
  if (user.globalRole !== 'admin' && !user.canCreateProjects) {
    throw new HttpError(403, 'You are not allowed to create projects');
  }
  assertFutureDeadline(input);
  const project = await Project.create({ ...input, createdBy: user._id });
  await ProjectMember.create({
    projectId: project._id,
    userId: user._id,
    projectRole: 'lead',
    mustSign: true,
  });
  return project;
}

async function addMember(projectId, input) {
  assertCanSign(input);
  const user = await User.findOne({ email: input.email });
  if (!user) throw new HttpError(404, 'No registered user has that email');
  try {
    return await ProjectMember.create({
      projectId,
      userId: user._id,
      projectRole: input.projectRole,
      mustSign: input.mustSign,
    });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'Already a member');
    throw err;
  }
}

/** A project must always keep at least one lead. Call under the project lock. */
async function assertKeepsALead(projectId, member, nextRole) {
  if (member.projectRole !== 'lead' || nextRole === 'lead') return;
  const others = await ProjectMember.countDocuments({
    projectId,
    projectRole: 'lead',
    _id: { $ne: member._id },
  });
  if (!others) throw new HttpError(409, 'A project needs at least one lead');
}

async function updateMember(projectId, userId, input) {
  assertCanSign(input);
  const member = await ProjectMember.findOne({ projectId, userId });
  if (!member) throw new HttpError(404, 'Member not found');
  await assertKeepsALead(projectId, member, input.projectRole);
  member.set(input);
  return member.save();
}

async function removeMember(projectId, userId) {
  const member = await ProjectMember.findOne({ projectId, userId });
  if (!member) throw new HttpError(404, 'Member not found');
  await assertKeepsALead(projectId, member, null);
  await member.deleteOne();
}

async function listMembers(projectId) {
  const members = await ProjectMember.find({ projectId })
    .populate('userId', 'name email')
    .sort({ createdAt: 1 });
  return members.map((m) => ({
    userId: String(m.userId._id),
    name: m.userId.name,
    email: m.userId.email,
    projectRole: m.projectRole,
    mustSign: m.mustSign,
  }));
}

module.exports = {
  createSchema,
  updateSchema,
  memberSchema,
  memberUpdateSchema,
  memberIdSchema,
  assertFutureDeadline,
  createProject,
  addMember,
  updateMember,
  removeMember,
  listMembers,
};
