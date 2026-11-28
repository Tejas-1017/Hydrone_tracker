const { Router } = require('express');
const { z } = require('zod');
const User = require('../models/User');
const { requireAuth, requireGlobalRole } = require('../middleware/auth');
const { HttpError, parse, objectId } = require('../services/http');

const router = Router();
router.use(requireAuth, requireGlobalRole('admin'));

router.get('/', async (req, res) => {
  const users = await User.find().sort({ name: 1 });
  res.json({ users: users.map((u) => u.toPublic()) });
});

router.patch('/:userId', async (req, res) => {
  const flags = z.strictObject({
    canCreateProjects: z.boolean().optional(),
    canAssignWork: z.boolean().optional(),
  });
  const update = parse(flags, req.body);
  const id = parse(objectId, req.params.userId);
  const user = await User.findByIdAndUpdate(id, update, { returnDocument: 'after' });
  if (!user) throw new HttpError(404, 'User not found');
  res.json({ user: user.toPublic() });
});

module.exports = router;
