// The only file that knows the WhatsApp provider. Until the provider is chosen,
// it sends a generic request: POST WHATSAPP_API_URL with
//   Authorization: Bearer WHATSAPP_API_TOKEN
//   {"to": "+919999999999", "message": "..."}
// Change `request` below to match the provider's documentation.
const config = require('../config');

const isConfigured = () => Boolean(config.WHATSAPP_API_URL && config.WHATSAPP_API_TOKEN);

function request({ to, message }) {
  return {
    url: config.WHATSAPP_API_URL,
    options: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.WHATSAPP_API_TOKEN}`,
      },
      body: JSON.stringify({ to, message }),
      signal: AbortSignal.timeout(10_000),
    },
  };
}

/** Throws if the provider refuses, so reminders are retried. */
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
  if (!response.ok) throw new Error(`WhatsApp provider replied ${response.status}`);
}

module.exports = { send, isConfigured };
