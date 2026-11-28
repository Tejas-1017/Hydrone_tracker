const { Router } = require('express');
const { requireAuth } = require('../middleware/auth');
const { HttpError, parse, objectId } = require('../services/http');
const employees = require('../services/employees');

const router = Router();
router.use(requireAuth, (req, res, next) => {
  if (req.user.globalRole !== 'admin' && !req.user.canAssignWork) {
    throw new HttpError(403, 'Only a boss can manage employees');
  }
  next();
});

const idOf = (req) => parse(objectId, req.params.id);

router.get('/', async (req, res) => {
  res.json({ employees: await employees.list(req.user) });
});

router.post('/', async (req, res) => {
  const input = parse(employees.addSchema, req.body);
  res.status(201).json(await employees.add(req.user, input));
});

router.patch('/:id', async (req, res) => {
  const input = parse(employees.editSchema, req.body);
  res.json({ employee: await employees.edit(req.user, idOf(req), input) });
});

router.post('/:id/invite', async (req, res) => {
  res.json({ invitation: await employees.reinvite(req.user, idOf(req)) });
});

router.post('/:id/test-message', async (req, res) => {
  res.json(await employees.testMessage(req.user, idOf(req)));
});

router.delete('/:id', async (req, res) => {
  await employees.remove(req.user, idOf(req));
  res.status(204).end();
});

module.exports = router;
