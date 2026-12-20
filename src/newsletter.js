/**
 * Рассылки подписчикам. Письма уходят по одному с паузой, в фоне;
 * в каждом письме — ссылка для отписки (и заголовок List-Unsubscribe).
 */
const crypto = require('crypto');
const { db, settings } = require('./db');
const { sendMail, mailEnabled } = require('./mailer');
const i18n = require('./i18n');

const secret = () => String(process.env.JWT_SECRET || process.env.ADMIN_PASSWORD || 'unsubscribe');
const unsubToken = (email) => crypto.createHmac('sha256', secret()).update(`unsub:${String(email).toLowerCase()}`).digest('hex').slice(0, 24);
const checkToken = (email, t) => {
  const a = Buffer.from(unsubToken(email)); const b = Buffer.from(String(t || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// Подтверждение подписки (double opt-in): доказательство согласия по GDPR
const confirmToken = (email) => crypto.createHmac('sha256', secret()).update(`confirm:${String(email).toLowerCase()}`).digest('hex').slice(0, 24);
const checkConfirm = (email, t) => {
  const a = Buffer.from(confirmToken(email)); const b = Buffer.from(String(t || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

async function sendConfirm({ email, lang, baseUrl }) {
  const s = settings();
  const t = i18n.translator(lang);
  const url = `${baseUrl}/subscribe/confirm?e=${encodeURIComponent(email)}&t=${confirmToken(email)}&lang=${lang}`;
  return sendMail({ to: email, subject: `${s.store_name}: ${t('apstipriniet pierakstīšanos')}`,
    text: `${t('Labdien')}!\n\n${t('Lai saņemtu mūsu jaunumus un atlaides, apstipriniet savu e-pastu:')}\n${url}\n\n${t('Ja jūs nepierakstījāties, vienkārši ignorējiet šo e-pastu.')}\n\n${t('Ar cieņu')},\n${s.store_name}` });
}

function confirm(email, token) {
  if (!email || !checkConfirm(email, token)) return false;
  const r = db.prepare("UPDATE subscribers SET confirmed = 1, confirmed_at = datetime('now') WHERE email = ?").run(String(email).toLowerCase());
  return r.changes > 0;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Простое оформление: абзацы, переносы строк, ссылки становятся кликабельными */
function renderHtml(body, { storeName, unsubUrl, lang, baseUrl }) {
  const t = i18n.translator(lang);
  const paras = String(body).trim().split(/\n{2,}/).map((p) => {
    const html = escapeHtml(p).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#8c6c3c">$1</a>').replace(/\n/g, '<br>');
    return `<p style="margin:0 0 16px;line-height:1.7">${html}</p>`;
  }).join('');
  return `<!doctype html><html lang="${lang}"><body style="margin:0;background:#f7f3ec;font-family:Helvetica,Arial,sans-serif;color:#3b3630">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#fffdf8;border:1px solid #e4dccd">
<tr><td style="background:#0d0c0a;padding:26px 36px;text-align:center"><a href="${baseUrl}/?lang=${lang}" style="color:#d4b98a;text-decoration:none;font-family:Georgia,serif;font-size:24px;letter-spacing:6px;text-transform:uppercase">${escapeHtml(storeName)}</a></td></tr>
<tr><td style="padding:36px 36px 20px;font-size:15px">${paras}</td></tr>
<tr><td style="padding:0 36px 30px"><a href="${baseUrl}/catalog?lang=${lang}" style="display:inline-block;background:#0d0c0a;color:#d4b98a;text-decoration:none;padding:14px 26px;font-size:12px;letter-spacing:3px;text-transform:uppercase">${escapeHtml(t('Skatīt katalogu'))}</a></td></tr>
<tr><td style="padding:18px 36px;border-top:1px solid #e4dccd;font-size:12px;color:#8a8174">${escapeHtml(t('Jūs saņemat šo e-pastu, jo pierakstījāties jaunumiem.'))} <a href="${unsubUrl}" style="color:#8a8174">${escapeHtml(t('Atrakstīties'))}</a></td></tr>
</table></td></tr></table></body></html>`;
}

function buildMessage({ email, lang, subject, body, baseUrl }) {
  const s = settings();
  const t = i18n.translator(lang);
  const unsubUrl = `${baseUrl}/unsubscribe?e=${encodeURIComponent(email)}&t=${unsubToken(email)}&lang=${lang}`;
  return {
    to: email,
    subject,
    text: `${body}\n\n—\n${t('Jūs saņemat šo e-pastu, jo pierakstījāties jaunumiem.')}\n${t('Atrakstīties')}: ${unsubUrl}`,
    html: renderHtml(body, { storeName: s.store_name, unsubUrl, lang, baseUrl }),
    headers: { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

function audienceList(audience) {
  if (audience === 'lv') return db.prepare("SELECT email, COALESCE(lang, 'lv') lang FROM subscribers WHERE confirmed = 1 AND COALESCE(lang, 'lv') = 'lv' ORDER BY id").all();
  if (audience === 'en') return db.prepare("SELECT email, lang FROM subscribers WHERE confirmed = 1 AND lang = 'en' ORDER BY id").all();
  return db.prepare("SELECT email, COALESCE(lang, 'lv') lang FROM subscribers WHERE confirmed = 1 ORDER BY id").all();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Запускает рассылку в фоне, возвращает id кампании */
function startCampaign({ subject, body, audience, baseUrl }) {
  const list = audienceList(audience);
  const id = db.prepare('INSERT INTO campaigns(subject, body, audience, status, total) VALUES(?,?,?,?,?)').run(subject, body, audience, 'sending', list.length).lastInsertRowid;
  (async () => {
    let sent = 0; let failed = 0; let lastErr = null;
    const upd = db.prepare('UPDATE campaigns SET sent = ?, failed = ?, error = ? WHERE id = ?');
    for (const r of list) {
      try {
        const res = await sendMail(buildMessage({ email: r.email, lang: r.lang === 'en' ? 'en' : 'lv', subject, body, baseUrl }));
        if (res && res.skipped) throw new Error('SMTP не настроен');
        sent++;
      } catch (e) { failed++; lastErr = e.message; }
      upd.run(sent, failed, lastErr, id);
      await sleep(Number(process.env.NEWSLETTER_DELAY_MS || 400));
    }
    db.prepare("UPDATE campaigns SET status = ?, finished_at = datetime('now') WHERE id = ?").run(sent ? 'sent' : 'failed', id);
  })().catch((e) => db.prepare("UPDATE campaigns SET status = 'failed', error = ? WHERE id = ?").run(e.message, id));
  return id;
}

async function sendTest({ to, subject, body, lang, baseUrl }) {
  const r = await sendMail(buildMessage({ email: to, lang, subject: `[TEST] ${subject}`, body, baseUrl }));
  if (r && r.skipped) throw new Error('SMTP не настроен — письмо не отправлено');
  return r;
}

function unsubscribe(email, token) {
  if (!email || !checkToken(email, token)) return false;
  db.prepare('DELETE FROM subscribers WHERE email = ?').run(String(email).toLowerCase());
  return true;
}

module.exports = { sendConfirm, confirm, startCampaign, sendTest, unsubscribe, audienceList, mailEnabled, buildMessage, unsubToken };
