/**
 * Напоминание о товарах, оставленных в корзине (до оформления заказа).
 *
 * Корзина живёт в браузере, поэтому письмо возможно только тому, кто сам дал e-mail:
 *  - source 'request': покупатель нажал в корзине «Напомнить по e-mail» — одно письмо;
 *  - source 'account': покупатель вошёл в аккаунт и подтвердил подписку на новости —
 *    не чаще одного письма в 7 дней.
 * Письмо уходит через 4 часа после последнего изменения корзины. Если за это время
 * оформлен заказ (в т.ч. неоплаченный — о нём напоминает marketing.js), письма нет.
 */
const crypto = require('crypto');
const { db, settings } = require('./db');
const { sendMail, mailEnabled } = require('./mailer');
const newsletter = require('./newsletter');
const i18n = require('./i18n');

const REMIND_AFTER_H = 4;
const REMIND_WINDOW_H = 72;
const KEEP_DAYS = 30;

const base = () => String(process.env.BASE_URL || '').replace(/\/$/, '');
const langOf = (l) => (['en', 'ru'].includes(l) ? l : 'lv');
const secret = () => String(process.env.JWT_SECRET || process.env.ADMIN_PASSWORD || 'cart');
const stopToken = (email) => crypto.createHmac('sha256', secret()).update(`cartstop:${String(email).toLowerCase()}`).digest('hex').slice(0, 24);
const checkStop = (email, t) => {
  const a = Buffer.from(stopToken(email)); const b = Buffer.from(String(t || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const enabled = () => settings().cart_reminder_enabled === '1' && mailEnabled();

/** Только id, количество и имя на товаре: цены и названия всегда берём из каталога при отправке */
function cleanItems(raw) {
  const out = [];
  for (const r of Array.isArray(raw) ? raw.slice(0, 50) : []) {
    const id = Number(r && r.id); const qty = parseInt(r && r.qty, 10);
    if (Number.isInteger(id) && id > 0 && qty > 0) out.push({ id, qty: Math.min(qty, 99), ...(r.text ? { text: String(r.text).slice(0, 40) } : {}) });
  }
  return out;
}

const optedOut = (email) => !!db.prepare('SELECT 1 FROM cart_optouts WHERE email = ?').get(email);
const isSubscriber = (email) => !!db.prepare('SELECT 1 FROM subscribers WHERE email = ? AND confirmed = 1').get(email);

/** Покупатель, чья корзина сохраняется сама: вошёл в аккаунт и подтвердил подписку */
const autoSync = (user) => !!(user && user.role !== 'admin' && enabled() && isSubscriber(user.email) && !optedOut(user.email));

/** «Напомнить по e-mail» в корзине. Возвращает токен для обновления этой корзины */
function request({ email, lang, items }) {
  const list = cleanItems(items);
  if (!list.length) return null;
  const token = crypto.randomBytes(20).toString('hex');
  db.transaction(() => {
    db.prepare("DELETE FROM saved_carts WHERE email = ? AND source = 'request' AND sent_at IS NULL").run(email);
    db.prepare("INSERT INTO saved_carts(token, email, lang, items, source) VALUES(?, ?, ?, ?, 'request')").run(token, email, langOf(lang), JSON.stringify(list));
  })();
  return token;
}

/** Корзина изменилась в браузере. Пустая корзина удаляет сохранённую. */
function sync({ token, user, lang, items }) {
  const list = cleanItems(items);
  let row = token ? db.prepare("SELECT * FROM saved_carts WHERE token = ? AND source = 'request' AND sent_at IS NULL").get(String(token)) : null;
  const known = !!row;
  if (!row && autoSync(user)) {
    row = db.prepare("SELECT * FROM saved_carts WHERE email = ? AND source = 'account'").get(user.email);
    if (!row && list.length) {
      db.prepare("INSERT INTO saved_carts(token, email, lang, items, source) VALUES(?, ?, ?, ?, 'account')").run(crypto.randomBytes(20).toString('hex'), user.email, langOf(lang), JSON.stringify(list));
      return { known };
    }
  }
  if (!row) return { known };
  if (!list.length) { db.prepare('DELETE FROM saved_carts WHERE id = ?').run(row.id); return { known: false }; }
  const json = JSON.stringify(list);
  // Просмотр страницы без изменений не сдвигает время письма
  if (json !== row.items) {
    db.prepare("UPDATE saved_carts SET items = ?, lang = ?, updated_at = datetime('now'), sent_at = NULL WHERE id = ?").run(json, langOf(lang), row.id);
  }
  return { known };
}

const byToken = (token) => db.prepare('SELECT * FROM saved_carts WHERE token = ?').get(String(token || ''));

/** Товары сохранённой корзины, которые ещё можно купить */
function liveItems(row) {
  const get = db.prepare(`SELECT p.id, p.title, p.title_en, p.title_ru, p.price_cents, p.stock, COALESCE(par.slug, p.slug) AS slug, COALESCE(NULLIF(p.image, ''), par.image) AS image
    FROM products p LEFT JOIN products par ON par.id = p.parent_id
    WHERE p.id = ? AND p.active = 1 AND p.stock > 0 AND NOT EXISTS (SELECT 1 FROM products c WHERE c.parent_id = p.id AND c.active = 1)`);
  let items = [];
  try { items = cleanItems(JSON.parse(row.items)); } catch { /* повреждённая запись */ }
  return items.map((i) => { const p = get.get(i.id); return p ? { ...p, qty: Math.min(i.qty, p.stock), text: i.text } : null; }).filter(Boolean);
}

function due() {
  return db.prepare(`SELECT c.* FROM saved_carts c
    WHERE c.sent_at IS NULL AND c.updated_at <= datetime('now', ?) AND c.updated_at >= datetime('now', ?)
      AND NOT EXISTS (SELECT 1 FROM cart_optouts x WHERE x.email = c.email)
      AND (c.source = 'request' OR EXISTS (SELECT 1 FROM subscribers s WHERE s.email = c.email AND s.confirmed = 1))
      AND NOT EXISTS (SELECT 1 FROM cart_mails m WHERE m.email = c.email AND m.sent_at >= datetime('now', CASE c.source WHEN 'request' THEN '-1 days' ELSE '-7 days' END))
      AND NOT EXISTS (SELECT 1 FROM orders o WHERE lower(o.email) = c.email AND o.created_at >= datetime(c.updated_at, '-1 days'))
    ORDER BY c.id`).all(`-${REMIND_AFTER_H} hours`, `-${REMIND_WINDOW_H} hours`);
}

function buildMail(row, items) {
  const s = settings();
  const lang = langOf(row.lang);
  const t = i18n.translator(lang);
  const url = `${base()}/cart?restore=${row.token}&lang=${lang}&utm_source=cart&utm_medium=email&utm_campaign=cart_reminder`;
  const stopUrl = `${base()}/cart/stop?e=${encodeURIComponent(row.email)}&t=${stopToken(row.email)}&lang=${lang}`;
  const reason = row.source === 'request' ? t('Jūs saņemat šo e-pastu, jo grozā lūdzāt atgādinājumu.') : t('Jūs saņemat šo e-pastu, jo pierakstījāties jaunumiem.');
  const intro = [`${t('Labdien')}!`, t('Jūsu grozā palika preces. Mēs tās saglabājām, lai varat turpināt, kad ērti.')].join('\n\n');
  const outro = `${t('Preces grozā nav rezervētas, cena var mainīties.')} ${t('Jautājumi?')} ${s.support_email}`;
  const lines = items.map((i) => `• ${i18n.field(lang, i, 'title')}${i.text ? ` (${t('vārds')}: ${i.text})` : ''} × ${i.qty}: ${newsletter.price(i.price_cents * i.qty, s.currency, lang)}`);
  return {
    to: row.email,
    subject: `${s.store_name}: ${t('jūsu grozs jūs gaida')}`,
    text: `${intro}\n\n${lines.join('\n')}\n\n${t('Atvērt grozu')}: ${url}\n\n${outro}\n\n${t('Ar cieņu')},\n${s.store_name}\n\n—\n${reason}\n${t('Vairs nesūtīt atgādinājumus par grozu')}: ${stopUrl}`,
    html: newsletter.renderHtml(`${intro}\n\n${outro}`, { storeName: s.store_name, lang, baseUrl: base(), currency: s.currency || 'EUR', campaign: 'cart_reminder',
      products: items.slice(0, 6), unsubUrl: stopUrl, reason, unsubLabel: t('Vairs nesūtīt atgādinājumus par grozu'), cta: { url, label: t('Atvērt grozu') } }),
    headers: { 'List-Unsubscribe': `<${stopUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

let running = false;
async function run() {
  if (running || !enabled() || !base()) return 0;
  running = true;
  let n = 0;
  try {
    db.prepare(`DELETE FROM saved_carts WHERE updated_at < datetime('now', '-${KEEP_DAYS} days')`).run();
    db.prepare(`DELETE FROM cart_mails WHERE sent_at < datetime('now', '-${KEEP_DAYS} days')`).run();
    if (settings().shop_paused === '1') return 0;
    const mailed = new Set();
    for (const row of due()) {
      if (mailed.has(row.email)) continue;
      const items = liveItems(row);
      if (!items.length) { db.prepare('DELETE FROM saved_carts WHERE id = ?').run(row.id); continue; }
      // Сначала помечаем, чтобы при сбое почты не слать письмо повторно
      db.prepare("UPDATE saved_carts SET sent_at = datetime('now') WHERE id = ?").run(row.id);
      db.prepare('INSERT INTO cart_mails(email) VALUES(?)').run(row.email);
      mailed.add(row.email);
      try { await sendMail(buildMail(row, items)); n++; } catch (e) { console.error('Напоминание о корзине', row.id, e.message); }
    }
    if (n) console.log(`🛒 Напоминаний о корзине отправлено: ${n}`);
  } finally { running = false; }
  return n;
}

function stop(email, token) {
  const e = String(email || '').trim().toLowerCase();
  if (!e || !checkStop(e, token)) return false;
  db.prepare('INSERT INTO cart_optouts(email) VALUES(?) ON CONFLICT(email) DO NOTHING').run(e);
  db.prepare('DELETE FROM saved_carts WHERE email = ?').run(e);
  return true;
}

const stats = () => ({
  waiting: db.prepare('SELECT COUNT(*) c FROM saved_carts WHERE sent_at IS NULL').get().c,
  sent: db.prepare('SELECT COUNT(*) c FROM cart_mails').get().c,
});

module.exports = { buildMail, enabled, autoSync, request, sync, byToken, cleanItems, liveItems, due, run, stop, stopToken, stats };
