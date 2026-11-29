const { Router } = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const config = require('../config');
const User = require('../models/User');
const ReminderLog = require('../models/ReminderLog');
const employees = require('../services/employees');
const {
  portalOf,
  cookieName,
  assertFitsPortal,
  requireAuth,
} = require('../middleware/auth');
const { HttpError, parse } = require('../services/http');

const router = Router();

// bcrypt only reads the first 72 bytes of a password.
const password = z.string().min(8).max(72);
const email = z.email().transform((v) => v.toLowerCase());
const registerSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email,
  password,
});
const loginSchema = z.strictObject({ email, password: z.string().min(1).max(72) });

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'strict',
  secure: config.NODE_ENV === 'production',
  path: '/',
});

function startSession(res, user, portal) {
  const token = jwt.sign(
    { sub: String(user._id), v: user.sessionVersion },
    config.JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: config.JWT_EXPIRES_IN,
    },
  );
  res.cookie(cookieName(portal), token, {
    ...cookieOptions(),
    maxAge: 7 * 24 * 3600 * 1000,
  });
}

/** One atomic claim, so two sign-ups at once cannot both become the boss. */
async function claimFirstBoss(user) {
  const oldest = await User.findOne().sort({ _id: 1 });
  if (String(oldest._id) !== String(user._id)) return false;
  try {
    await ReminderLog.create({ key: 'first-boss' });
    return true;
  } catch (err) {
    if (err.code === 11000) return false;
    throw err;
  }
}

/** What the sign-in pages may offer. */
async function signupOptions() {
  const needsBoss = process.env.FIRST_USER_IS_BOSS === '1' && !(await User.exists({}));
  return { signup: config.ALLOW_SIGNUP, needsBoss };
}

router.get('/options', async (req, res) => res.json(await signupOptions()));

router.post('/register', async (req, res) => {
  if (!config.ALLOW_SIGNUP) {
    throw new HttpError(403, 'Sign-up is closed. Ask your boss to add you.');
  }
  // Checked before creating anything, so a refused sign-up leaves no account.
  const portal = portalOf(req);
  if (portal) {
    const { needsBoss } = await signupOptions();
    if (portal === 'boss' && !needsBoss) {
      throw new HttpError(403, 'Boss access is given by an admin, not by signing up.');
    }
    if (portal === 'employee' && needsBoss) {
      throw new HttpError(403, 'Create the boss account first, in the Boss section.');
    }
  }
  const { name, email: address, password: plain } = parse(registerSchema, req.body);
  const passwordHash = await bcrypt.hash(plain, 12);
  let user;
  try {
    user = await User.create({ name, email: address, passwordHash });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'Email is already registered');
    throw err;
  }
  // Saved mode only (set by `npm run app`): the very first account is the boss.
  if (process.env.FIRST_USER_IS_BOSS === '1' && (await claimFirstBoss(user))) {
    user = await User.findByIdAndUpdate(
      user._id,
      { globalRole: 'admin', canAssignWork: true, canCreateProjects: true },
      { returnDocument: 'after' },
    );
  }
  startSession(res, user, portalOf(req));
  res.status(201).json({ user: user.toPublic() });
});

router.post('/login', async (req, res) => {
  const input = parse(loginSchema, req.body);
  const user = await User.findOne({ email: input.email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new HttpError(401, 'Wrong email or password');
  }
  assertFitsPortal(user, portalOf(req));
  startSession(res, user, portalOf(req));
  res.json({ user: user.toPublic() });
});

router.post('/logout', (req, res) => {
  res.clearCookie(cookieName(portalOf(req)), cookieOptions());
  res.status(204).end();
});

const changeSchema = z.strictObject({ current: z.string().min(1).max(72), password });

// Anyone may change their own password. The current one is always required.
router.post('/password', requireAuth, async (req, res) => {
  const input = parse(changeSchema, req.body);
  const { passwordHash } = await User.findById(req.user._id).select('+passwordHash');
  if (!(await bcrypt.compare(input.current, passwordHash))) {
    throw new HttpError(400, 'The current password is wrong');
  }
  if (input.password === input.current) {
    throw new HttpError(400, 'Choose a different password');
  }
  // Only if nobody changed it in between.
  const user = await User.findOneAndUpdate(
    { _id: req.user._id, passwordHash },
    {
      passwordHash: await bcrypt.hash(input.password, 12),
      mustChangePassword: false,
      $inc: { sessionVersion: 1 },
    },
    { returnDocument: 'after' },
  );
  if (!user) throw new HttpError(409, 'The password just changed. Sign in again.');
  startSession(res, user, portalOf(req));
  res.json({ user: user.toPublic() });
});

router.get('/me', requireAuth, (req, res) => res.json({ user: req.user.toPublic() }));

const contactSchema = z
  .strictObject({
    // International format, e.g. +919999999999
    phone: z.union([
      z.literal(''),
      z.string().regex(/^\+[1-9]\d{7,14}$/, 'Use the form +919999999999'),
    ]),
    whatsappOptIn: z.boolean(),
  })
  .refine((c) => !c.whatsappOptIn || c.phone, 'Add your number to get WhatsApp messages');

const contactOf = (u) => ({ phone: u.phone, whatsappOptIn: u.whatsappOptIn });

// People manage only their own number; others never see it.
router.get('/me/contact', requireAuth, (req, res) => {
  res.json({ contact: contactOf(req.user) });
});

router.put('/me/contact', requireAuth, async (req, res) => {
  const input = parse(contactSchema, req.body);
  // Remember a personal refusal; a personal yes clears it.
  if (input.whatsappOptIn) req.user.whatsappOptedOut = false;
  else if (req.user.whatsappOptIn) req.user.whatsappOptedOut = true;
  req.user.set(input);
  await req.user.save();
  res.json({ contact: contactOf(req.user) });
});

const inviteSchema = z.strictObject({ token: z.string().min(20).max(100), password });

router.post('/accept-invite', async (req, res) => {
  const input = parse(inviteSchema, req.body);
  const user = await employees.acceptInvite(input.token, input.password);
  startSession(res, user, portalOf(req));
  res.json({ user: user.toPublic() });
});

module.exports = router;
