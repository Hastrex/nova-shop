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
 *
 * Магазину: если заказ не оплачен картой в течение часа, приходит одно письмо с контактами.
 *
 * Просьба об отзыве: через N дней после отправки заказа (настройка review_request_days,
 * по умолчанию 14 — это примерно 10 дней после доставки) покупателю уходит одно письмо
 * со ссылками на товары. Ссылка подписана и сама заполняет номер заказа и e-mail в форме отзыва.
 */
const crypto = require('crypto');
const { db, settings, setSetting } = require('./db');
const { sendMail, mailEnabled, shopInbox } = require('./mailer');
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

/* ---------- Письмо магазину о неоплаченном заказе ---------- */

const NOTICE_AFTER_MIN = 60;

function dueUnpaidNotices() {
  return db.prepare(`SELECT o.* FROM orders o
    WHERE o.status = 'pending' AND o.payment_method = 'stripe' AND o.unpaid_notified_at IS NULL
      AND o.created_at <= datetime('now', ?) AND o.created_at >= datetime('now', ?)
      AND NOT EXISTS (SELECT 1 FROM orders p WHERE p.email = o.email AND p.id <> o.id
        AND p.status NOT IN ('pending', 'cancelled') AND p.created_at >= o.created_at)
    ORDER BY o.id`).all(`-${NOTICE_AFTER_MIN} minutes`, `-${REMIND_WINDOW_H} hours`);
}

async function sendUnpaidNotice(order, to) {
  const s = settings();
  const items = db.prepare('SELECT title, qty, price_cents FROM order_items WHERE order_id = ?').all(order.id);
  const created = new Date(`${order.created_at.replace(' ', 'T')}Z`).toLocaleString('ru-RU', { timeZone: 'Europe/Riga', dateStyle: 'short', timeStyle: 'short' });
  const reminder = order.reminded_at ? 'Покупателю уже отправлено напоминание со ссылкой на оплату.'
    : s.abandoned_enabled === '1' ? `Покупателю само уйдёт напоминание со ссылкой на оплату примерно через ${REMIND_AFTER_H} часа после заказа.`
      : 'Напоминание покупателю выключено в Настройках.';
  const text = [
    `Заказ ${order.number} оформлен ${created}, но не оплачен.`,
    '',
    ...items.map((i) => `• ${i.title} × ${i.qty} — ${money(i.price_cents * i.qty, 'ru')}`),
    `Итого: ${money(order.total_cents - (order.gift_cents || 0), 'ru')}`,
    '',
    `Покупатель: ${order.name}, ${order.email}${order.phone ? `, ${order.phone}` : ''}`,
    reminder,
    '',
    `Открыть в админке: ${base()}/admin/orders/${order.id}`,
  ].join('\n');
  await sendMail({ to, replyTo: order.email, subject: `${s.store_name}: заказ ${order.number} не оплачен — ${money(order.total_cents - (order.gift_cents || 0), 'ru')}`, text });
}

let noticeRunning = false;
async function runUnpaidNotices() {
  const to = shopInbox(settings());
  if (noticeRunning || settings().unpaid_notice_enabled !== '1' || !mailEnabled() || !to) return 0;
  noticeRunning = true;
  let n = 0;
  try {
    for (const o of dueUnpaidNotices()) {
      db.prepare("UPDATE orders SET unpaid_notified_at = datetime('now') WHERE id = ? AND unpaid_notified_at IS NULL").run(o.id);
      try { await sendUnpaidNotice(o, to); n++; } catch (e) { console.error('Письмо магазину о неоплаченном заказе', o.number, e.message); }
    }
    if (n) console.log(`✉️ Магазину: писем о неоплаченных заказах ${n}`);
  } finally { noticeRunning = false; }
  return n;
}

/* ---------- Просьба об отзыве ---------- */

// Ссылка «Отследить заказ» из письма открывает заказ сразу. Без «&»: некоторые почтовые программы обрывают на нём ссылку.
const trackToken = (number) => crypto.createHmac('sha256', secret()).update(`track:${number}`).digest('hex').slice(0, 24);
const checkTrackToken = (number, t) => {
  const a = Buffer.from(trackToken(number)); const b = Buffer.from(String(t || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const trackUrl = (order) => `${base()}/track/${encodeURIComponent(order.number)}/${trackToken(order.number)}?lang=${langOf(order.lang)}`;
const reviewToken = (number) => crypto.createHmac('sha256', secret()).update(`review:${number}`).digest('hex').slice(0, 24);
const checkReviewToken = (number, t) => {
  const a = Buffer.from(reviewToken(number)); const b = Buffer.from(String(t || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const reviewUrl = (order, slug) => `${base()}/product/${encodeURIComponent(slug)}?ro=${encodeURIComponent(order.number)}&rt=${reviewToken(order.number)}&lang=${langOf(order.lang)}#reviews`;

function reviewDays() {
  const n = parseInt(settings().review_request_days, 10);
  return Number.isFinite(n) && n >= 3 && n <= 60 ? n : 14;
}

// Товары заказа (родительские карточки), о которых покупатель ещё не написал отзыв
function reviewableProducts(order) {
  return db.prepare(`SELECT DISTINCT COALESCE(par.id, p.id) AS id, COALESCE(par.slug, p.slug) AS slug,
      COALESCE(par.title, p.title) AS title, COALESCE(par.title_en, p.title_en) AS title_en, COALESCE(par.title_ru, p.title_ru) AS title_ru
    FROM order_items oi JOIN products p ON p.id = oi.product_id
    LEFT JOIN products par ON par.id = p.parent_id
    WHERE oi.order_id = ? AND COALESCE(par.active, p.active) = 1
      AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.order_id = oi.order_id AND r.product_id = COALESCE(par.id, p.id))
    ORDER BY oi.id`).all(order.id);
}

function dueReviewRequests() {
  const d = reviewDays();
  // Окно 30 дней: старые заказы (до включения функции) не трогаем
  return db.prepare(`SELECT * FROM orders
    WHERE status IN ('shipped', 'delivered') AND review_asked_at IS NULL AND shipped_at IS NOT NULL
      AND shipped_at <= datetime('now', ?) AND shipped_at >= datetime('now', ?)
    ORDER BY id`).all(`-${d} days`, `-${d + 30} days`);
}

async function sendReviewRequest(order, products) {
  const s = settings();
  const lang = langOf(order.lang);
  const t = i18n.translator(lang);
  const title = (p) => (lang === 'en' && p.title_en) || (lang === 'ru' && p.title_ru) || p.title;
  const text = [
    `${t('Labdien')}, ${order.name}!`,
    '',
    `${t('Ceram, ka jums patīk pasūtījums')} ${order.number}. ${t('Vai varat dalīties ar savām domām? Tas aizņem minūti un ļoti palīdz mazam veikalam.')} ${t('Ja vēlaties, pievienojiet foto: citiem pircējiem būs vieglāk izvēlēties.')}`,
    '',
    ...products.map((p) => `• ${title(p)}: ${reviewUrl(order, p.slug)}`),
    '',
    t('Ja kaut kas nav kārtībā, lūdzu, atbildiet uz šo e-pastu — mēs to atrisināsim.'),
    t('Šis ir vienīgais šāds e-pasts par šo pasūtījumu.'),
    '',
    `${t('Ar cieņu')},`,
    s.store_name,
  ].join('\n');
  await sendMail({ to: order.email, replyTo: s.support_email || undefined, subject: `${s.store_name}: ${t('kā jums patīk pirkums?')}`, text });
}

let reviewRunning = false;
async function runReviewRequests() {
  if (reviewRunning || settings().review_request_enabled !== '1' || !mailEnabled()) return 0;
  reviewRunning = true;
  let n = 0;
  try {
    for (const o of dueReviewRequests()) {
      db.prepare("UPDATE orders SET review_asked_at = datetime('now') WHERE id = ? AND review_asked_at IS NULL").run(o.id);
      const products = reviewableProducts(o);
      if (!products.length || !o.email) continue;
      try { await sendReviewRequest(o, products); n++; } catch (e) { console.error('Просьба об отзыве', o.number, e.message); }
    }
  } finally { reviewRunning = false; }
  return n;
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
    if (n) console.log(`✉️ Напоминаний об оплате отправлено: ${n}`);
  } finally { running = false; }
  return n;
}

function startReminders() {
  const tick = () => {
    runReminders().catch((e) => console.error('Напоминания:', e.message));
    runUnpaidNotices().catch((e) => console.error('Неоплаченные заказы:', e.message));
    require('./saved-carts').run().catch((e) => console.error('Напоминания о корзине:', e.message));
    runReviewRequests().catch((e) => console.error('Просьбы об отзыве:', e.message));
  };
  setTimeout(tick, 60 * 1000).unref();
  setInterval(tick, 30 * 60 * 1000).unref();
}

module.exports = { trackUrl, checkTrackToken, welcomePercent, issueWelcome, checkPayToken, payUrl, runReminders, startReminders, dueReminders, dueUnpaidNotices, runUnpaidNotices,
  checkReviewToken, reviewUrl, dueReviewRequests, runReviewRequests };
