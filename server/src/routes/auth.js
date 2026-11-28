const { Router } = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const config = require('../config');
const User = require('../models/User');
const { COOKIE, requireAuth } = require('../middleware/auth');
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

function startSession(res, user) {
  const token = jwt.sign({ sub: String(user._id) }, config.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: config.JWT_EXPIRES_IN,
  });
  res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: 7 * 24 * 3600 * 1000 });
}

router.post('/register', async (req, res) => {
  const { name, email: address, password: plain } = parse(registerSchema, req.body);
  const passwordHash = await bcrypt.hash(plain, 12);
  let user;
  try {
    user = await User.create({ name, email: address, passwordHash });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'Email is already registered');
    throw err;
  }
  startSession(res, user);
  res.status(201).json({ user: user.toPublic() });
});

router.post('/login', async (req, res) => {
  const input = parse(loginSchema, req.body);
  const user = await User.findOne({ email: input.email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new HttpError(401, 'Wrong email or password');
  }
  startSession(res, user);
  res.json({ user: user.toPublic() });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE, cookieOptions());
  res.status(204).end();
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
  req.user.set(parse(contactSchema, req.body));
  await req.user.save();
  res.json({ contact: contactOf(req.user) });
});

module.exports = router;
