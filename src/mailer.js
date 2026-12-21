const nodemailer = require('nodemailer');

let transport = null;
if (process.env.SMTP_HOST) {
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE) === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
}

async function sendMail({ to, subject, text, html, replyTo, headers, attachments }) {
  if (!transport) {
    console.log(`📧 [SMTP не настроен] Письмо для ${to}: ${subject}`);
    return { skipped: true };
  }
  return transport.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text, html, ...(replyTo ? { replyTo } : {}), ...(headers ? { headers } : {}), ...(attachments ? { attachments } : {}) });
}

// Куда слать уведомления магазину (заказы, сообщения, отказы)
function shopInbox(s) {
  const ok = (e) => e && !/@example\.com$/i.test(e);
  return [process.env.CONTACT_EMAIL, s && s.notify_email, s && s.support_email, process.env.ADMIN_EMAIL].find(ok) || null;
}

module.exports = { sendMail, mailEnabled: () => !!transport, shopInbox };
