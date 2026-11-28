const { Router } = require('express');
const WorkMeeting = require('../models/WorkMeeting');
const User = require('../models/User');
const { requireAuth } = require('../middleware/auth');
const { HttpError, parse, objectId } = require('../services/http');
const service = require('../services/workMeetings');
const zoom = require('../services/zoom');
const clock = require('../services/clock');

const router = Router();
router.use(requireAuth);

const same = (a, b) => String(a) === String(b);

function requireBoss(req, res, next) {
  if (req.user.globalRole !== 'admin' && !req.user.canAssignWork) {
    throw new HttpError(403, 'Only a boss can schedule meetings');
  }
  next();
}

/** Only the person who scheduled it may change or cancel a meeting. */
async function requireOrganiser(req, res, next) {
  const { id } = req.params;
  const meeting = objectId.safeParse(id).success && (await WorkMeeting.findById(id));
  const invited =
    meeting &&
    (same(meeting.organiserId, req.user._id) ||
      meeting.attendeeIds.some((a) => same(a, req.user._id)));
  if (!invited) throw new HttpError(404, 'Meeting not found');
  if (!same(meeting.organiserId, req.user._id)) {
    throw new HttpError(403, 'Only the organiser can do this');
  }
  next();
}

async function present(meetings, viewer) {
  const ids = meetings.flatMap((m) => [m.organiserId, ...m.attendeeIds]);
  const users = await User.find({ _id: { $in: ids } });
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  // Still "next" for an hour after it starts, so late joiners find the link.
  const from = new Date(clock.now().getTime() - 3600 * 1000);
  return meetings.map((m) => ({
    ...m.toObject(),
    organiserName: names.get(String(m.organiserId)),
    attendees: m.attendeeIds.map((id) => ({
      id: String(id),
      name: names.get(String(id)),
    })),
    mine: same(m.organiserId, viewer._id),
    nextAt: service.nextOccurrence(m, from),
  }));
}

router.get('/options', (req, res) => res.json({ zoomEnabled: zoom.isConfigured() }));

router.get('/', async (req, res) => {
  const meetings = await WorkMeeting.find({
    $or: [{ organiserId: req.user._id }, { attendeeIds: req.user._id }],
  })
    .sort({ createdAt: -1 })
    .limit(200);
  const list = await present(meetings, req.user);
  list.sort((a, b) => (a.nextAt ?? Infinity) - (b.nextAt ?? Infinity));
  res.json({ meetings: list });
});

const send = async (res, meeting, user, status = 200) =>
  res.status(status).json({ meeting: (await present([meeting], user))[0] });

router.post('/', requireBoss, async (req, res) => {
  const input = parse(service.meetingSchema, req.body);
  await send(res, await service.create(req.user, input), req.user, 201);
});

router.put('/:id', requireOrganiser, async (req, res) => {
  const input = parse(service.meetingSchema, req.body);
  await send(res, await service.update(req.params.id, input), req.user);
});

router.post('/:id/cancel', requireOrganiser, async (req, res) => {
  await send(res, await service.cancel(req.params.id), req.user);
});

module.exports = router;
