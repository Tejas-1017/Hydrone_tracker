const nodemailer = require('nodemailer');
const config = require('../config');

let transport;

/** Sends over SMTP when configured; otherwise only logs what would be sent. */
async function send({ to, subject, text }) {
  transport ??= config.SMTP_HOST
    ? nodemailer.createTransport({
        host: config.SMTP_HOST,
        port: config.SMTP_PORT,
        secure: config.SMTP_PORT === 465,
        auth: config.SMTP_USER
          ? { user: config.SMTP_USER, pass: config.SMTP_PASS }
          : undefined,
      })
    : nodemailer.createTransport({ jsonTransport: true });
  await transport.sendMail({
    from: config.MAIL_FROM || 'tracker@localhost',
    to,
    subject,
    text,
  });
  if (!config.SMTP_HOST && config.NODE_ENV !== 'test') {
    console.log(`[email not sent: no SMTP] to=${to} subject="${subject}"`);
  }
}

module.exports = { send };
