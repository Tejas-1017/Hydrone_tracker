const { Router } = require('express');
const { z } = require('zod');
const { scoreboard } = require('../services/points');
const Assignment = require('../models/Assignment');
const User = require('../models/User');
const { requireAuth } = require('../middleware/auth');
const { HttpError, parse, objectId } = require('../services/http');
const service = require('../services/assignments');
const pdf = require('../services/pdf');
const { onSheet } = require('../services/workDocument');

const router = Router();
router.use(requireAuth);

const isBoss = (user) => user.globalRole === 'admin' || user.canAssignWork;
const same = (a, b) => String(a) === String(b);

function requireBossPermission(req, res, next) {
  if (!isBoss(req.user)) throw new HttpError(403, 'You are not allowed to assign work');
  next();
}

/**
 * Only the two people involved may see a record (admins may read it). `who`
 * limits an action to one of them.
 */
const load =
  (who = 'reader') =>
  async (req, res, next) => {
    const { id } = req.params;
    const a = objectId.safeParse(id).success && (await Assignment.findById(id));
    const boss = a && same(a.bossId, req.user._id);
    const employee = a && same(a.employeeId, req.user._id);
    const admin = req.user.globalRole === 'admin';
    // Do not reveal that a record exists to people who cannot see it.
    if (!a || !(boss || employee || admin)) throw new HttpError(404, 'Not found');
    if ((who === 'boss' && !boss) || (who === 'employee' && !employee)) {
      throw new HttpError(403, `Only the ${who} can do this`);
    }
    req.assignment = a;
    next();
  };

async function present(list, viewer) {
  const ids = list.flatMap((a) => [a.bossId, a.employeeId]);
  const users = await User.find({ _id: { $in: ids } });
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  return list.map((a) => {
    const plain = a.toObject();
    // Network addresses are kept for evidence but not sent to the browser.
    delete plain.proposal?.ip;
    plain.agreements.forEach((g) => delete g.ip);
    let myRole = 'admin';
    if (same(a.bossId, viewer._id)) myRole = 'boss';
    if (same(a.employeeId, viewer._id)) myRole = 'employee';
    return {
      ...plain,
      bossName: names.get(String(a.bossId)),
      employeeName: names.get(String(a.employeeId)),
      termsHash: service.termsHash(a),
      myRole,
      ...service.lateness(a),
    };
  });
}

router.get('/', async (req, res) => {
  const filter =
    req.user.globalRole === 'admin'
      ? {}
      : { $or: [{ bossId: req.user._id }, { employeeId: req.user._id }] };
  const list = await Assignment.find(filter)
    // Signature images are only needed on the detail page.
    .select('-proposal.signature -agreements.signature')
    .sort({ updatedAt: -1 })
    .limit(500);
  res.json({ assignments: await present(list, req.user) });
});

router.get('/people', requireBossPermission, async (req, res) => {
  const users = await User.find({ _id: { $ne: req.user._id } }).sort({ name: 1 });
  res.json({
    people: users.map((u) => ({ id: String(u._id), name: u.name, email: u.email })),
  });
});

router.post('/', requireBossPermission, async (req, res) => {
  const input = parse(service.schemas.create, req.body);
  const saved = await service.create(req.user, input);
  res.status(201).json({ assignment: (await present([saved], req.user))[0] });
});

const send = async (res, saved, user) =>
  res.json({ assignment: (await present([saved], user))[0] });

// A boss sees the people they gave work to; an employee sees only themselves.
router.get('/scores', async (req, res) => {
  const range = parse(
    z.strictObject({ from: z.iso.date().optional(), to: z.iso.date().optional() }),
    req.query,
  );
  const filter = { status: 'completed', points: { $ne: null } };
  if (req.user.globalRole !== 'admin') {
    filter.$or = [{ bossId: req.user._id }, { employeeId: req.user._id }];
  }
  if (range.from || range.to) {
    filter['points.awardedAt'] = {
      ...(range.from && { $gte: new Date(`${range.from}T00:00:00Z`) }),
      ...(range.to && { $lte: new Date(`${range.to}T23:59:59.999Z`) }),
    };
  }
  const records = await Assignment.find(filter).sort({ 'points.awardedAt': -1 }).lean();
  const scores = scoreboard(records);
  const users = await User.find({ _id: { $in: scores.map((s) => s.employeeId) } });
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  res.json({ scores: scores.map((s) => ({ ...s, name: names.get(s.employeeId) })) });
});

// The combined task sheet for the next meeting. A boss gets the people they gave
// work to (or one of them); an employee gets only their own.
router.get('/sheet', async (req, res) => {
  const query = parse(
    z.object({ employeeId: objectId.optional(), from: z.iso.date().optional() }),
    req.query,
  );
  const filter = { status: { $ne: 'cancelled' } };
  if (req.user.globalRole !== 'admin') {
    filter.$or = [{ bossId: req.user._id }, { employeeId: req.user._id }];
  }
  if (query.employeeId) filter.employeeId = query.employeeId;
  const found = await Assignment.find(filter).sort({ createdAt: 1 }).limit(500);
  const records = onSheet(await present(found, req.user), query.from);
  if (!records.length) throw new HttpError(404, 'There are no tasks for the sheet');
  pdf.taskSheet(res, records);
});

router.get('/:id', load(), (req, res) => send(res, req.assignment, req.user));

/** POST /:id/<path> by one of the two people, with a validated body. */
function action(path, who, schema, run) {
  router.post(`/:id/${path}`, load(who), async (req, res) => {
    const input = parse(schema, req.body);
    await send(res, await run(req.assignment, req.user, input, req), req.user);
  });
}
const { schemas } = service;
action('sign', 'employee', schemas.sign, (a, u, input, req) =>
  service.sign(a, u, input, req.ip),
);
action('updates', 'employee', schemas.update, service.addUpdate);
action('submit', 'employee', schemas.submit, service.submit);
action('review', 'boss', schemas.review, service.review);
action('revise', 'boss', schemas.revise, service.revise);
action('cancel', 'boss', schemas.cancel, service.cancel);
action('late-notice', 'boss', schemas.notice, service.lateNotice);
action('notices/:noticeId/reply', 'employee', schemas.reply, (a, u, input, req) =>
  service.replyToNotice(a, u, req.params.noticeId, input),
);

router.get('/:id/pdf', load(), async (req, res) => {
  const [record] = await present([req.assignment], req.user);
  pdf.workRecord(res, record);
});

module.exports = router;
