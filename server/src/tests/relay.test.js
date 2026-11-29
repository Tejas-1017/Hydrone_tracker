const config = require('../config');
const OutboxMessage = require('../models/OutboxMessage');
const whatsapp = require('../services/whatsapp');
const { processOne } = require('../services/relay');
const { useDb } = require('./helpers');

useDb();
const original = { ...config };
afterEach(() => {
  jest.restoreAllMocks();
  Object.assign(config, original);
});

const allowed = new Set(['919999999999']);
const queue = (to = '+919999999999', message = 'Hello') => whatsapp.send({ to, message });

beforeEach(() => {
  config.WHATSAPP_MODE = 'relay';
});

describe('WhatsApp relay', () => {
  it('online, queues instead of calling the gateway', async () => {
    expect(whatsapp.isConfigured()).toBe(true);
    const direct = jest.spyOn(global, 'fetch');
    await queue();
    expect(direct).not.toHaveBeenCalled();
    expect(await OutboxMessage.countDocuments({ status: 'pending' })).toBe(1);
  });

  it('sends once, even with two relays, and then forgets the text', async () => {
    await queue();
    const deliver = jest.fn().mockResolvedValue();
    const results = await Promise.all([
      processOne(allowed, deliver),
      processOne(allowed, deliver),
    ]);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(results.filter(Boolean)).toEqual([{ to: '...9999', status: 'sent' }]);
    const saved = await OutboxMessage.findOne();
    expect(saved).toMatchObject({ status: 'sent', message: null });
  });

  it('never sends to a number this computer has not allowed', async () => {
    await queue('+911111111111');
    const deliver = jest.fn();
    expect((await processOne(allowed, deliver)).status).toBe('blocked');
    expect(deliver).not.toHaveBeenCalled();
  });

  it('retries later, then gives up after three tries', async () => {
    await queue();
    const deliver = jest.fn().mockRejectedValue(new Error('gateway down'));
    for (const expected of ['will retry', 'will retry', 'failed']) {
      expect((await processOne(allowed, deliver)).status).toBe(expected);
      expect(await processOne(allowed, deliver)).toBeNull(); // not due yet
      await OutboxMessage.updateMany({}, { nextTryAt: new Date(0) });
    }
    expect(deliver).toHaveBeenCalledTimes(3);
  });

  it('drops old messages and does not resend interrupted ones', async () => {
    await queue();
    await OutboxMessage.updateMany({}, { createdAt: new Date(Date.now() - 7 * 3600e3) });
    await queue();
    await OutboxMessage.updateOne(
      { createdAt: { $gt: new Date(Date.now() - 3600e3) } },
      { status: 'sending', claimedAt: new Date(Date.now() - 10 * 60e3) },
    );
    const deliver = jest.fn();
    expect(await processOne(allowed, deliver)).toBeNull();
    expect(deliver).not.toHaveBeenCalled();
    const states = (await OutboxMessage.find()).map((m) => m.status).sort();
    expect(states).toEqual(['expired', 'failed']);
  });
});
