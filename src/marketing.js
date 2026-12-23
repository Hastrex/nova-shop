/**
 * Маркетинг: скидка за подписку и напоминание о неоплаченном заказе.
 *
 * Скидка за подписку: после подтверждения e-mail (double opt-in) подписчик получает
 * личный одноразовый промокод на N % (настройка welcome_percent, 0 — выключено),
 * действует 30 дней, один раз.
 *
 * Брошенная корзина: заказ оформлен (есть e-mail), но не оплачен картой. Через 3 часа
 * покупателю уходит одно письмо со ссылкой «оплатить» (новая сессия Stripe для того же
 * заказа). Письмо одно на заказ и только если этот покупатель с тех пор ничего не оплатил.
 */
const crypto = require('crypto');
const { db, settings, setSetting } = require('./db');
const { sendMail, mailEnabled } = require('./mailer');
const i18n = require('./i18n');

const base = () => String(process.env.BASE_URL || '').replace(/\/$/, '');
const secret = () => String(process.env.JWT_SECRET || process.env.ADMIN_PASSWORD || 'marketing');
const langOf = (l) => (['en', 'ru'].includes(l) ? l : 'lv');
const money = (c, lang) => new Intl.NumberFormat(lang === 'en' ? 'en-IE' : lang === 'ru' ? 'ru-RU' : 'lv-LV', { style: 'currency', currency: 'EUR' }).format(c / 100);

/* ---------- Скидка за подписку ---------- */

const WELCOME_DAYS = 30;

function welcomePercent() {
  const n = parseInt(settings().welcome_percent, 10);
  return Number.isFinite(n) && n > 0 && n <= 50 ? n : 0;
}

function newCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (const b of crypto.randomBytes(6)) s += abc[b % abc.length];
  return `HELLO-${s}`;
}

/**
 * Выдаёт личный код подписчику (один раз на e-mail) и отправляет его письмом.
 * @returns {{code: string, percent: number, until: string} | null}
 */
function issueWelcome(email) {
  const percent = welcomePercent();
  if (!percent) return null;
  const sub = db.prepare('SELECT * FROM subscribers WHERE email = ? AND confirmed = 1').get(String(email).toLowerCase());
  if (!sub) return null;
  if (sub.welcome_code) {
    const p = db.prepare('SELECT code, value, ends_at FROM promo_codes WHERE code = ?').get(sub.welcome_code);
    return p ? { code: p.code, percent: p.value, until: p.ends_at, existing: true } : null;
  }
  const until = new Date(Date.now() + WELCOME_DAYS * 864e5).toISOString().slice(0, 10);
  let code;
  for (let i = 0; i < 5; i++) {
    code = newCode();
    try {
      db.prepare(`INSERT INTO promo_codes(code, type, value, ends_at, max_uses, once_per_customer, active, note)
        VALUES(?, 'percent', ?, ?, 1, 1, 1, ?)`).run(code, percent, until, `Подписка: ${sub.email}`);
      break;
    } catch (e) { if (i === 4) throw e; }
  }
  db.prepare('UPDATE subscribers SET welcome_code = ? WHERE id = ?').run(code, sub.id);
  sendWelcome({ email: sub.email, lang: langOf(sub.lang), code, percent, until }).catch((e) => console.error('Письмо со скидкой за подписку:', e.message));
  return { code, percent, until };
}

async function sendWelcome({ email, lang, code, percent, until }) {
  if (!mailEnabled()) return;
  const s = settings();
  const t = i18n.translator(lang);
  const text = [
    `${t('Labdien')}!`,
    '',
    `${t('Paldies, ka pierakstījāties.')} ${t('Jūsu atlaide pirmajam pasūtījumam')}: −${percent}%.`,
    '',
    `${t('Promokods')}: ${code}`,
    `${t('Derīgs līdz')} ${until}. ${t('Ievadiet to grozā laukā «Promokods».')}`,
    '',
    `${base()}/catalog?lang=${lang}`,
    '',
    `${t('Ar cieņu')},`,
    s.store_name,
  ].join('\n');
  await sendMail({ to: email, subject: `${s.store_name}: −${percent}% ${t('jūsu pirmajam pasūtījumam')}`, text });
}

/* ---------- Брошенная корзина ---------- */

const payToken = (number) => crypto.createHmac('sha256', secret()).update(`pay:${number}`).digest('hex').slice(0, 24);
const checkPayToken = (number, t) => {
  const a = Buffer.from(payToken(number)); const b = Buffer.from(String(t || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const payUrl = (order) => `${base()}/order/${encodeURIComponent(order.number)}/pay?t=${payToken(order.number)}&lang=${langOf(order.lang)}`;

const REMIND_AFTER_H = 3;
const REMIND_WINDOW_H = 48;

// Напоминаем только о заказах, оформленных после включения функции (старые тестовые не трогаем)
function since() {
  let v = settings().abandoned_since;
  if (!v) { v = new Date().toISOString().replace('T', ' ').slice(0, 19); setSetting('abandoned_since', v); }
  return v;
}

function dueReminders() {
  return db.prepare(`SELECT o.* FROM orders o
    WHERE o.status = 'pending' AND o.payment_method = 'stripe' AND o.reminded_at IS NULL
      AND o.created_at <= datetime('now', ?) AND o.created_at >= datetime('now', ?) AND o.created_at >= ?
      AND NOT EXISTS (SELECT 1 FROM orders p WHERE p.email = o.email AND p.id <> o.id
        AND p.status NOT IN ('pending', 'cancelled') AND p.created_at >= o.created_at)
    ORDER BY o.id`).all(`-${REMIND_AFTER_H} hours`, `-${REMIND_WINDOW_H} hours`, since());
}

async function sendReminder(order) {
  const s = settings();
  const lang = langOf(order.lang);
  const t = i18n.translator(lang);
  const items = db.prepare('SELECT title, qty, price_cents FROM order_items WHERE order_id = ?').all(order.id);
  const lines = items.map((i) => `• ${i.title} × ${i.qty} — ${money(i.price_cents * i.qty, lang)}`);
  const text = [
    `${t('Labdien')}, ${order.name}!`,
    '',
    `${t('Jūs sākāt pasūtījumu')} ${order.number}, ${t('bet apmaksa netika pabeigta.')}`,
    '',
    ...lines,
    `${t('Kopā')}: ${money(order.total_cents - (order.gift_cents || 0), lang)}`,
    '',
    `${t('Pabeigt apmaksu')}: ${payUrl(order)}`,
    '',
    t('Ja pārdomājāt, vienkārši ignorējiet šo e-pastu — citu atgādinājumu nesūtīsim.'),
    `${t('Jautājumi?')} ${s.support_email}`,
    '',
    `${t('Ar cieņu')},`,
    s.store_name,
  ].join('\n');
  await sendMail({ to: order.email, subject: `${s.store_name}: ${t('jūsu pasūtījums gaida apmaksu')}`, text });
}

let running = false;
async function runReminders() {
  if (running || settings().abandoned_enabled !== '1' || !mailEnabled()) return 0;
  running = true;
  let n = 0;
  try {
    for (const o of dueReminders()) {
      // Сначала помечаем — чтобы при сбое почты не слать письмо повторно
      db.prepare("UPDATE orders SET reminded_at = datetime('now') WHERE id = ? AND reminded_at IS NULL").run(o.id);
      try { await sendReminder(o); n++; } catch (e) { console.error('Напоминание о заказе', o.number, e.message); }
    }
  } finally { running = false; }
  return n;
}

function startReminders() {
  setTimeout(() => runReminders().catch(() => {}), 60 * 1000).unref();
  setInterval(() => runReminders().catch((e) => console.error('Напоминания:', e.message)), 30 * 60 * 1000).unref();
}

module.exports = { welcomePercent, issueWelcome, checkPayToken, payUrl, runReminders, startReminders, dueReminders };
