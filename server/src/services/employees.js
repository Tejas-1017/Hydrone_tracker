// The boss's employee directory. The boss enters contact details; only the
// employee ever chooses a password, so the boss cannot sign in as them.
const { createHash, randomBytes } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const config = require('../config');
const User = require('../models/User');
const Assignment = require('../models/Assignment');
const WorkMeeting = require('../models/WorkMeeting');
const ProjectMember = require('../models/ProjectMember');
const mailer = require('./mailer');
const whatsapp = require('./whatsapp');
const { HttpError } = require('./http');
const clock = require('./clock');

const INVITE_HOURS = 72;

// International format, e.g. +919999999999
const phone = z.union([
  z.literal(''),
  z.string().regex(/^\+[1-9]\d{7,14}$/, 'Use the form +919999999999'),
]);
const details = {
  name: z.string().trim().min(1).max(100),
  phone,
  whatsappOptIn: z.boolean(),
};
const consentRule = [
  (c) => !c.whatsappOptIn || c.phone,
  'Add a phone number to use WhatsApp',
];
const addSchema = z
  .strictObject({ ...details, email: z.email().transform((v) => v.toLowerCase()) })
  .refine(...consentRule);
const editSchema = z.strictObject(details).refine(...consentRule);

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

function newInvite() {
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    invite: {
      tokenHash: hashToken(token),
      expiresAt: new Date(clock.now().getTime() + INVITE_HOURS * 3600 * 1000),
    },
  };
}

/** Which real channels exist for this person right now. */
function channelsFor(user) {
  const list = [];
  if (config.SMTP_HOST && !user.email.endsWith('.test')) {
    list.push(['email', (s, t) => mailer.send({ to: user.email, subject: s, text: t })]);
  }
  if (whatsapp.isConfigured() && user.whatsappOptIn && user.phone) {
    list.push([
      'WhatsApp',
      (s, t) => whatsapp.send({ to: user.phone, message: `${s}\n${t}` }),
    ]);
  }
  return list;
}

/** Sends now and says honestly which channels accepted or failed. */
async function deliver(user, subject, text) {
  const sent = [];
  const failed = [];
  for (const [name, send] of channelsFor(user)) {
    try {
      await send(subject, text);
      sent.push(name);
    } catch (err) {
      console.error(`${name} message failed:`, err.message);
      failed.push(name);
    }
  }
  return { sent, failed };
}

/**
 * Sends the set-password link to the employee. The boss is given the link only
 * when nothing could deliver it, to pass on by hand.
 */
async function sendInvite(user, token) {
  // In the fragment, so the token never reaches server logs.
  const link = `${config.CLIENT_ORIGIN}/invite#${token}`;
  const result = await deliver(
    user,
    'Set your Project Tracker password',
    `Hello ${user.name}, open this link to set your password. It works once, for ${INVITE_HOURS} hours: ${link}`,
  );
  return { ...result, link: result.sent.length ? null : link };
}

const present = (u) => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  phone: u.phone,
  whatsappOptIn: u.whatsappOptIn,
  whatsappOptedOut: u.whatsappOptedOut,
  waiting: Boolean(u.invite?.tokenHash),
});

/** A boss manages the people they added; an admin manages everyone else. */
const scopeFor = (boss) =>
  boss.globalRole === 'admin'
    ? { _id: { $ne: boss._id }, globalRole: 'user' }
    : { addedBy: boss._id };

async function list(boss) {
  const users = await User.find(scopeFor(boss)).sort({ name: 1 });
  return users.map(present);
}

async function find(boss, id) {
  const user = await User.findOne({ $and: [scopeFor(boss), { _id: id }] });
  if (!user) throw new HttpError(404, 'Employee not found');
  return user;
}

async function add(boss, input) {
  const { token, invite } = newInvite();
  let user;
  try {
    user = await User.create({
      ...input,
      // Nobody knows this value: signing in is impossible until the invite is used.
      passwordHash: await bcrypt.hash(randomBytes(32).toString('base64'), 12),
      invite,
      addedBy: boss._id,
    });
  } catch (err) {
    if (err.code === 11000) {
      throw new HttpError(409, 'Someone with that email already has an account');
    }
    throw err;
  }
  return { employee: present(user), invitation: await sendInvite(user, token) };
}

async function edit(boss, id, input) {
  const user = await find(boss, id);
  // A person's own "no" to WhatsApp cannot be overridden by someone else.
  if (input.whatsappOptIn && user.whatsappOptedOut) {
    throw new HttpError(
      409,
      'This person turned WhatsApp off. Only they can turn it back on.',
    );
  }
  user.set(input);
  await user.save();
  return present(user);
}

/** Only for people who have not set a password yet: never a password reset. */
async function reinvite(boss, id) {
  await find(boss, id);
  const { token, invite } = newInvite();
  const user = await User.findOneAndUpdate(
    { _id: id, 'invite.tokenHash': { $ne: null } },
    { invite },
    { returnDocument: 'after' },
  );
  if (!user) throw new HttpError(409, 'This person already set their password');
  return sendInvite(user, token);
}

async function testMessage(boss, id) {
  const user = await find(boss, id);
  return deliver(user, 'Project Tracker test', 'Your messages are working.');
}

async function remove(boss, id) {
  const user = await find(boss, id);
  const used =
    (await Assignment.exists({ $or: [{ employeeId: id }, { bossId: id }] })) ||
    (await WorkMeeting.exists({
      $or: [{ attendeeIds: id }, { organiserId: id }],
    })) ||
    (await ProjectMember.exists({ userId: id }));
  if (!user.invite?.tokenHash || used) {
    throw new HttpError(
      409,
      'Only someone who never signed in and has no work can be removed',
    );
  }
  await user.deleteOne();
}

/** Uses an invite once, atomically, and sets the employee's own password. */
async function acceptInvite(token, password) {
  const user = await User.findOneAndUpdate(
    {
      'invite.tokenHash': hashToken(token),
      'invite.expiresAt': { $gt: clock.now() },
    },
    { passwordHash: await bcrypt.hash(password, 12), invite: null },
    { returnDocument: 'after' },
  );
  if (!user) {
    throw new HttpError(
      400,
      'This link was already used or has expired. Ask for a new one.',
    );
  }
  return user;
}

module.exports = {
  addSchema,
  editSchema,
  list,
  add,
  edit,
  reinvite,
  testMessage,
  remove,
  acceptInvite,
};
