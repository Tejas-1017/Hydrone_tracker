const { Router } = require('express');
const Project = require('../models/Project');
const Signature = require('../models/Signature');
const { requireProjectRole } = require('../middleware/auth');
const { parse } = require('../services/http');
const signing = require('../services/signing');
const audit = require('../services/audit');
const { present, canView, leadOnly } = require('./projects');

// Mounted under /api/projects/:projectId (after requireAuth).
const router = Router({ mergeParams: true });

router.post('/request-signoff', leadOnly, async (req, res) => {
  const project = await signing.requestSignoff(req.params.projectId);
  await audit.record(req.user._id, 'project.request_signoff', project._id);
  res.json({ project: present(project) });
});

router.post('/amend', leadOnly, async (req, res) => {
  const input = parse(signing.amendSchema, req.body);
  const project = await signing.amend(req.params.projectId, input);
  await audit.record(req.user._id, 'project.amend', project._id);
  res.json({ project: present(project) });
});

router.get('/signatures', canView, async (req, res) => {
  const project = await Project.findById(req.params.projectId);
  const signatures = await Signature.find({
    projectId: project._id,
    revision: project.revision,
  })
    .select('-ip')
    .populate('userId', 'name')
    .sort({ signedAt: 1 });
  res.json({ signatures });
});

router.post(
  '/signatures',
  requireProjectRole(['lead', 'member', 'approver']),
  async (req, res) => {
    const input = parse(signing.signSchema, req.body);
    const project = await Project.findById(req.params.projectId);
    const updated = await signing.sign(project, req.user, input, req.ip);
    res.status(201).json({ project: present(updated) });
  },
);

module.exports = router;
