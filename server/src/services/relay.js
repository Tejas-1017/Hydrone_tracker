// Sends queued WhatsApp messages. Runs on the computer that has OpenWA, so
// nothing on that computer has to be reachable from the internet.
const OutboxMessage = require('../models/OutboxMessage');
const User = require('../models/User');
const whatsapp = require('./whatsapp');

const MAX_ATTEMPTS = 3;
const RETRY_MS = 60 * 1000;
const EXPIRES_MS = 6 * 3600 * 1000; // an old reminder is worse than none
const STUCK_MS = 5 * 60 * 1000;

const digits = (value) => String(value).replace(/\D/g, '');

const finish = (id, status) =>
  OutboxMessage.updateOne({ _id: id }, { status, message: null, finishedAt: new Date() });

/** Checked at sending time, so unticking WhatsApp stops waiting messages too. */
const hasAgreed = async (phone) =>
  Boolean(
    await User.exists({ phone, whatsappOptIn: true, whatsappOptedOut: { $ne: true } }),
  );

/** Handles one waiting message. Returns what happened, or null if none is due. */
async function processOne(deliver = whatsapp.deliver) {
  const now = new Date();
  await OutboxMessage.updateMany(
    { status: 'pending', createdAt: { $lt: new Date(now - EXPIRES_MS) } },
    { status: 'expired', message: null, finishedAt: now },
  );
  // A relay that stopped mid-send may or may not have sent it. Do not send
  // again: a duplicate is worse than a missing message.
  await OutboxMessage.updateMany(
    { status: 'sending', claimedAt: { $lt: new Date(now - STUCK_MS) } },
    { status: 'failed', message: null, finishedAt: now },
  );
  // One atomic claim, so two relays can never send the same message.
  const job = await OutboxMessage.findOneAndUpdate(
    { status: 'pending', nextTryAt: { $lte: now } },
    { status: 'sending', claimedAt: now, $inc: { attempts: 1 } },
    { sort: { createdAt: 1 }, returnDocument: 'after' },
  );
  if (!job) return null;
  const result = { to: `...${digits(job.to).slice(-4)}`, status: 'sent' };
  if (!(await hasAgreed(job.to))) {
    result.status = 'blocked';
    await finish(job._id, 'blocked');
    return result;
  }
  try {
    await deliver({ to: job.to, message: job.message });
    await finish(job._id, 'sent');
  } catch (err) {
    result.error = err.message;
    if (job.attempts >= MAX_ATTEMPTS) {
      result.status = 'failed';
      await finish(job._id, 'failed');
    } else {
      result.status = 'will retry';
      await OutboxMessage.updateOne(
        { _id: job._id },
        { status: 'pending', nextTryAt: new Date(Date.now() + RETRY_MS) },
      );
    }
  }
  return result;
}

module.exports = { processOne };
