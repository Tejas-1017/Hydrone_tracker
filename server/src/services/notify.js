// Sends one message to a person by email and, if they opted in, WhatsApp.
const User = require('../models/User');
const ReminderLog = require('../models/ReminderLog');
const mailer = require('./mailer');
const whatsapp = require('./whatsapp');

function channelsFor(user, subject, text) {
  const channels = [['email', () => mailer.send({ to: user.email, subject, text })]];
  if (user.whatsappOptIn && user.phone) {
    channels.push([
      'whatsapp',
      () => whatsapp.send({ to: user.phone, message: `${subject}\n${text}` }),
    ]);
  }
  return channels;
}

/**
 * With `onceKey`, each channel sends at most once per key, even if a job runs
 * again. A failed channel is released so only it is retried. Never throws.
 */
async function notify(userId, subject, text, { onceKey } = {}) {
  let sent = 0;
  try {
    const user = await User.findById(userId);
    if (!user) return 0;
    for (const [channel, deliver] of channelsFor(user, subject, text)) {
      const key = onceKey && `${onceKey}:${userId}:${channel}`;
      if (key) {
        try {
          await ReminderLog.create({ key });
        } catch (err) {
          if (err.code === 11000) continue;
          throw err;
        }
      }
      try {
        await deliver();
        sent += 1;
      } catch (err) {
        if (key) await ReminderLog.deleteOne({ key });
        console.error(`${channel} message failed:`, err.message);
      }
    }
  } catch (err) {
    console.error('Notification failed:', err.message);
  }
  return sent;
}

module.exports = { notify };
