// What the Boss section shows about WhatsApp delivery.
const RelayStatus = require('../models/RelayStatus');
const OutboxMessage = require('../models/OutboxMessage');
const config = require('../config');

const ID = 'whatsapp';
const OFFLINE_AFTER_MS = 60 * 1000;

/** Called by the relay on every round. */
const beat = (whatsappReady) =>
  RelayStatus.updateOne(
    { _id: ID },
    { seenAt: new Date(), whatsappReady },
    { upsert: true },
  );

/** `numbers`: only messages to these phones are counted and listed. */
async function summary(numbers) {
  if (config.WHATSAPP_MODE !== 'relay') return { relay: false };
  const [seen, waiting, recent] = await Promise.all([
    RelayStatus.findById(ID).lean(),
    OutboxMessage.countDocuments({
      to: { $in: numbers },
      status: { $in: ['pending', 'sending'] },
    }),
    OutboxMessage.find({ to: { $in: numbers } })
      .sort({ createdAt: -1 })
      .limit(10)
      .select('to status createdAt')
      .lean(),
  ]);
  const laptopOnline = Boolean(seen && Date.now() - seen.seenAt < OFFLINE_AFTER_MS);
  return {
    relay: true,
    laptopOnline,
    whatsappReady: laptopOnline && seen.whatsappReady,
    waiting,
    recent: recent.map((m) => ({
      id: String(m._id),
      to: m.to,
      status: m.status,
      createdAt: m.createdAt,
    })),
  };
}

module.exports = { beat, summary };
