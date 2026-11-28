// A signed record of assigned work. The boss describes it, the employee gives a
// finish date and signs, the boss approves. Each step is one guarded update to
// one document, and agreements and history are only appended to.
const { createHash } = require('node:crypto');
const { z } = require('zod');
const Assignment = require('../models/Assignment');
const User = require('../models/User');
const { notify } = require('./notify');
const { calculatePoints } = require('./points');
const { HttpError } = require('./http');
const { localDate, isTimeZone } = require('./dates');
const clock = require('./clock');

const text = (max) => z.string().trim().min(1).max(max);
const optionalText = z.string().trim().max(5000).default('');
const hashField = z.string().length(64);

const termsShape = {
  title: text(200),
  details: optionalText,
  doneMeans: text(5000),
  neededBy: z.iso.date().nullable().default(null),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
};

const schemas = {
  create: z.strictObject({
    ...termsShape,
    employeeId: z.string().regex(/^[a-f\d]{24}$/i, 'Choose an employee'),
    timezone: z.string().refine(isTimeZone, 'Unknown time zone'),
  }),
  estimate: z.strictObject({
    dueDate: z.iso.date(),
    hours: z.number().positive().max(10000).nullable().default(null),
    note: optionalText,
    // Hash of the task wording the employee had on screen.
    termsHash: hashField,
    signatureType: z.enum(['drawn', 'typed']),
    signature: z.string().trim().min(2).max(500_000),
    agreed: z.literal(true, 'You must tick the agreement box'),
  }),
  decline: z.strictObject({ reason: text(5000), termsHash: hashField }),
  decision: z.discriminatedUnion('approve', [
    z.strictObject({ approve: z.literal(true), proposalHash: hashField }),
    z.strictObject({
      approve: z.literal(false),
      proposalHash: hashField,
      reason: text(5000),
    }),
  ]),
  submit: z.strictObject({ note: text(5000) }),
  review: z.discriminatedUnion('approve', [
    z.strictObject({ approve: z.literal(true), comment: optionalText }),
    z.strictObject({ approve: z.literal(false), comment: text(5000) }),
  ]),
  revise: z.strictObject(termsShape),
  cancel: z.strictObject({ reason: text(5000) }),
  notice: z.strictObject({ message: text(5000) }),
  reply: z.strictObject({ reply: text(5000) }),
};

const sha256 = (value) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
// Key order is fixed here so the hashes are stable.
const termsOf = (a) => ({
  title: a.title,
  details: a.details,
  doneMeans: a.doneMeans,
  difficulty: a.difficulty,
});
const termsHash = (a) => sha256(termsOf(a));

const activeAgreement = (a) =>
  a.agreements.find((g) => g.version === a.activeVersion) ?? null;

/** Lateness is computed from dates, never typed in by anyone. */
function lateness(a, now = clock.now()) {
  const agreement = activeAgreement(a);
  if (!agreement) return { overdue: false, submittedLate: false };
  const after = (date) => localDate(date, a.timezone) > agreement.dueDate;
  return {
    overdue: a.status === 'in_progress' && after(now),
    submittedLate: ['submitted', 'completed'].includes(a.status) && after(a.submittedAt),
  };
}

function requireStatus(a, ...allowed) {
  if (!allowed.includes(a.status)) {
    throw new HttpError(409, 'This is no longer possible. Reload the page.');
  }
}

const entry = (user, what, comment = '') => ({
  at: clock.now(),
  by: user._id,
  byName: user.name,
  text: what,
  comment,
});

/** Applies a change only if nobody else changed the record in the meantime. */
async function commit(a, set, user, what, comment, push = {}) {
  const saved = await Assignment.findOneAndUpdate(
    { _id: a._id, rev: a.rev },
    {
      $set: set,
      $push: { events: entry(user, what, comment), ...push },
      $inc: { rev: 1 },
    },
    { returnDocument: 'after', runValidators: true },
  );
  if (!saved)
    throw new HttpError(409, 'Someone else just changed this. Reload the page.');
  return saved;
}

function assertNotPast(date, timezone, label) {
  if (date && date < localDate(clock.now(), timezone)) {
    throw new HttpError(400, `${label} cannot be in the past`);
  }
}

async function create(boss, input) {
  const employee = await User.findById(input.employeeId);
  if (!employee) throw new HttpError(404, 'Employee not found');
  if (String(employee._id) === String(boss._id)) {
    throw new HttpError(400, 'You cannot assign work to yourself');
  }
  assertNotPast(input.neededBy, input.timezone, 'The "needed by" date');
  const saved = await Assignment.create({
    ...input,
    bossId: boss._id,
    events: [entry(boss, `assigned this work to ${employee.name}`)],
  });
  await notify(
    employee._id,
    `New work: ${saved.title}`,
    'Please give your finish date and sign.',
  );
  return saved;
}

/** The employee's signed estimate, or a signed request for a new date. */
async function estimate(a, user, input, ip) {
  requireStatus(a, 'awaiting_estimate', 'declined', 'in_progress');
  if (input.termsHash !== termsHash(a)) {
    throw new HttpError(409, 'The task changed. Reload and read it again.');
  }
  assertNotPast(input.dueDate, a.timezone, 'Your finish date');
  const changing = a.status === 'in_progress';
  if (changing && !input.note) {
    throw new HttpError(400, 'Explain why you need a different date');
  }
  if (
    input.signatureType === 'drawn' &&
    !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(input.signature)
  ) {
    throw new HttpError(400, 'The drawn signature must be a PNG image');
  }
  if (input.signatureType === 'typed' && input.signature.length > 100) {
    throw new HttpError(400, 'The typed name is too long');
  }
  const { dueDate, hours, note, signatureType, signature } = input;
  const terms = termsOf(a);
  const proposal = {
    terms,
    dueDate,
    hours,
    note,
    hash: sha256({ ...terms, dueDate, hours, employeeId: String(a.employeeId) }),
    signatureType,
    signature,
    signedAt: clock.now(),
    ip,
  };
  const saved = await commit(
    a,
    { proposal, ...(!changing && { status: 'awaiting_approval' }) },
    user,
    changing
      ? `signed a request to change the finish date to ${dueDate}`
      : `signed an estimate: finish by ${dueDate}${hours ? `, about ${hours} hours` : ''}`,
    note,
  );
  await notify(a.bossId, `Estimate to review: ${a.title}`, `Proposed date: ${dueDate}`);
  return saved;
}

function decline(a, user, { reason, termsHash: seen }) {
  requireStatus(a, 'awaiting_estimate');
  if (seen !== termsHash(a)) {
    throw new HttpError(409, 'The task changed. Reload and read it again.');
  }
  return commit(a, { status: 'declined' }, user, 'did not accept this work', reason);
}

async function decide(a, boss, input) {
  const { proposal } = a;
  if (!proposal) throw new HttpError(409, 'There is nothing to approve');
  requireStatus(a, 'awaiting_approval', 'in_progress');
  if (input.proposalHash !== proposal.hash) {
    throw new HttpError(409, 'The estimate changed. Reload and read it again.');
  }
  const changing = a.status === 'in_progress';
  let saved;
  if (input.approve) {
    const version = a.agreements.length + 1;
    // A new date must not hide that the old one was already missed.
    const missed = lateness(a).overdue
      ? ` (the earlier date ${activeAgreement(a).dueDate} had already passed)`
      : '';
    saved = await commit(
      a,
      { status: 'in_progress', proposal: null, activeVersion: version },
      boss,
      `approved version ${version}: due ${proposal.dueDate}${missed}`,
      '',
      {
        agreements: {
          ...proposal.toObject(),
          version,
          approvedAt: clock.now(),
          approvedByName: boss.name,
        },
      },
    );
  } else {
    saved = await commit(
      a,
      { proposal: null, ...(!changing && { status: 'awaiting_estimate' }) },
      boss,
      changing
        ? 'refused the date change; the agreed date stays'
        : 'asked for a new estimate',
      input.reason,
    );
  }
  await notify(
    a.employeeId,
    `Estimate ${input.approve ? 'approved' : 'returned'}: ${a.title}`,
    input.reason ?? `Due ${proposal.dueDate}`,
  );
  return saved;
}

function submit(a, user, { note }) {
  requireStatus(a, 'in_progress');
  const now = clock.now();
  const late = localDate(now, a.timezone) > activeAgreement(a).dueDate;
  return commit(
    a,
    { status: 'submitted', submittedAt: now, proposal: null },
    user,
    late ? 'submitted the work, after the agreed date' : 'submitted the work on time',
    note,
  );
}

function review(a, boss, { approve, comment }) {
  requireStatus(a, 'submitted');
  const points = approve && {
    ...calculatePoints(a.toObject()),
    awardedAt: clock.now(),
  };
  return commit(
    a,
    approve
      ? { status: 'completed', points }
      : { status: 'in_progress', submittedAt: null },
    boss,
    approve
      ? `approved the finished work: ${points.total} points`
      : 'sent the work back; the agreed date stays the same',
    comment,
  );
}

async function revise(a, boss, input) {
  requireStatus(
    a,
    'awaiting_estimate',
    'declined',
    'awaiting_approval',
    'in_progress',
    'submitted',
  );
  assertNotPast(input.neededBy, a.timezone, 'The "needed by" date');
  const missed = lateness(a).overdue
    ? ` while it was overdue (due ${activeAgreement(a).dueDate})`
    : '';
  const saved = await commit(
    a,
    {
      ...input,
      status: 'awaiting_estimate',
      proposal: null,
      activeVersion: null,
      submittedAt: null,
    },
    boss,
    `changed the task${missed}; a new signed estimate is needed`,
  );
  await notify(a.employeeId, `Task changed: ${saved.title}`, 'Please sign again.');
  return saved;
}

function cancel(a, boss, { reason }) {
  if (['completed', 'cancelled'].includes(a.status)) {
    throw new HttpError(409, 'This work is already closed');
  }
  return commit(
    a,
    { status: 'cancelled', proposal: null },
    boss,
    'cancelled this work',
    reason,
  );
}

async function lateNotice(a, boss, { message }) {
  const { overdue, submittedLate } = lateness(a);
  if (!overdue && !submittedLate) {
    throw new HttpError(409, 'This work is not late against a signed date');
  }
  const saved = await commit(a, {}, boss, 'sent a late notice', message, {
    notices: { message, sentAt: clock.now(), dueDate: activeAgreement(a).dueDate },
  });
  await notify(a.employeeId, `Late notice: ${a.title}`, message);
  return saved;
}

async function replyToNotice(a, user, noticeId, { reply }) {
  const index = a.notices.findIndex((n) => String(n._id) === noticeId);
  if (index < 0) throw new HttpError(404, 'Notice not found');
  if (a.notices[index].repliedAt) {
    throw new HttpError(409, 'You already replied to this notice');
  }
  return commit(
    a,
    {
      [`notices.${index}.reply`]: reply,
      [`notices.${index}.repliedAt`]: clock.now(),
    },
    user,
    'confirmed seeing the late notice and replied',
    reply,
  );
}

module.exports = {
  schemas,
  termsHash,
  activeAgreement,
  lateness,
  create,
  estimate,
  decline,
  decide,
  submit,
  review,
  revise,
  cancel,
  lateNotice,
  replyToNotice,
};
