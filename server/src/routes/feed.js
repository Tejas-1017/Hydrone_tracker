const { Router } = require('express');
const { z } = require('zod');
const { db, t, withId } = require('../db');
const { requireProjectRole } = require('../middleware/auth');
const { parse } = require('../services/http');
const { buildFeed } = require('../services/feed');
const clock = require('../services/clock');
const { canView } = require('./projects');

// Mounted under /api/projects/:projectId (after requireAuth).
const router = Router({ mergeParams: true });
const messageSchema = z.strictObject({ text: z.string().trim().min(1).max(2000) });

router.get('/feed', canView, async (req, res) => {
  const isLead = req.membership?.projectRole === 'lead';
  res.json({ items: await buildFeed(req.params.projectId, { isLead }) });
});

router.post(
  '/messages',
  requireProjectRole(['lead', 'member', 'approver']),
  async (req, res) => {
    const { text } = parse(messageSchema, req.body);
    const [message] = await db
      .insert(t.messages)
      .values({
        projectId: req.params.projectId,
        userId: req.user.id,
        text,
        at: clock.now(),
      })
      .returning();
    res.status(201).json({ message: withId(message) });
  },
);

module.exports = router;
