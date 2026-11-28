// The only file that knows the WhatsApp provider: OpenWA
// (https://github.com/rmyndharis/OpenWA), a self-hosted, UNOFFICIAL gateway.
// To use another provider, change `request`.
const config = require('../config');

const isConfigured = () =>
  Boolean(
    config.WHATSAPP_API_URL && config.WHATSAPP_API_TOKEN && config.WHATSAPP_SESSION_ID,
  );

function request({ to, message }) {
  const base = config.WHATSAPP_API_URL.replace(/\/+$/, '');
  const session = encodeURIComponent(config.WHATSAPP_SESSION_ID);
  return {
    url: `${base}/api/sessions/${session}/messages/send-text`,
    options: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': config.WHATSAPP_API_TOKEN,
      },
      body: JSON.stringify({
        // "+91 99..." becomes "9199...@c.us".
        chatId: `${to.replace(/\D/g, '')}@c.us`,
        text: message.slice(0, 4096),
      }),
      signal: AbortSignal.timeout(15_000),
    },
  };
}

/** Throws if the gateway refuses, so reminders are retried. */
async function send(message) {
  if (!isConfigured()) {
    if (config.NODE_ENV !== 'test') {
      const subject = message.message.split('\n')[0];
      console.log(`[WhatsApp not sent: not configured] "${subject}"`);
    }
    return;
  }
  const { url, options } = request(message);
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`WhatsApp gateway replied ${response.status}`);
}

module.exports = { send, isConfigured, request };
