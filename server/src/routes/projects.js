const { Router } = require('express');
const Project = require('../models/Project');
const ProjectMember = require('../models/ProjectMember');
const { requireAuth, requireProjectRole } = require('../middleware/auth');
const { HttpError, parse } = require('../services/http');
const { withProjectLock } = require('../services/projectLock');
const service = require('../services/projects');

const router = Router();
router.use(requireAuth);

const ALL = ProjectMember.PROJECT_ROLES;
const canView = requireProjectRole(ALL, { adminCanView: true });
const leadOnly = requireProjectRole(['lead']);

function present(project) {
  const { contentLock, signingSnapshot, signedVersions, ...rest } = project.toObject();
  return {
    ...rest,
    signedVersions: signedVersions.map((v) => ({
      revision: v.revision,
      documentHash: v.documentHash,
      lockedAt: v.lockedAt,
    })),
  };
}

router.get('/', async (req, res) => {
  let filter = {};
  if (req.user.globalRole !== 'admin') {
    const mine = await ProjectMember.find({ userId: req.user._id });
    filter = { _id: { $in: mine.map((m) => m.projectId) } };
  }
  const projects = await Project.find(filter).sort({ createdAt: -1 });
  res.json({ projects: projects.map(present) });
});

router.post('/', async (req, res) => {
  const input = parse(service.createSchema, req.body);
  const project = await service.createProject(req.user, input);
  res.status(201).json({ project: present(project) });
});

router.get('/:projectId', canView, async (req, res) => {
  const project = await Project.findById(req.params.projectId);
  if (!project) throw new HttpError(404, 'Project not found');
  res.json({
    project: present(project),
    members: await service.listMembers(project._id),
    myRole: req.membership?.projectRole ?? null,
  });
});

router.patch('/:projectId', leadOnly, async (req, res) => {
  const input = parse(service.updateSchema, req.body);
  const updated = await withProjectLock(req.params.projectId, ['draft'], (project) => {
    project.set(input);
    if (input.deadline || input.timezone) service.assertFutureDeadline(project);
    return project.save();
  });
  res.json({ project: present(updated) });
});

router.delete('/:projectId', leadOnly, async (req, res) => {
  const { projectId } = req.params;
  await withProjectLock(projectId, ['draft'], async (project) => {
    // A draft that was never signed is the only thing that can be deleted.
    await ProjectMember.deleteMany({ projectId });
    await project.deleteOne();
  });
  res.status(204).end();
});

router.post('/:projectId/members', leadOnly, async (req, res) => {
  const input = parse(service.memberSchema, req.body);
  await withProjectLock(req.params.projectId, ['draft'], () =>
    service.addMember(req.params.projectId, input),
  );
  res.status(201).json({ members: await service.listMembers(req.params.projectId) });
});

router.patch('/:projectId/members/:userId', leadOnly, async (req, res) => {
  const input = parse(service.memberUpdateSchema, req.body);
  const userId = parse(service.memberIdSchema, req.params.userId);
  await withProjectLock(req.params.projectId, ['draft'], () =>
    service.updateMember(req.params.projectId, userId, input),
  );
  res.json({ members: await service.listMembers(req.params.projectId) });
});

router.delete('/:projectId/members/:userId', leadOnly, async (req, res) => {
  const userId = parse(service.memberIdSchema, req.params.userId);
  await withProjectLock(req.params.projectId, ['draft'], () =>
    service.removeMember(req.params.projectId, userId),
  );
  res.json({ members: await service.listMembers(req.params.projectId) });
});

module.exports = router;
module.exports.present = present;
module.exports.canView = canView;
module.exports.leadOnly = leadOnly;
