/**
 * Подарочные сертификаты (Dāvanu karte).
 * Это многоцелевой ваучер: при продаже НДС не начисляется, а заказ, оплаченный
 * сертификатом, облагается НДС на полную сумму. Поэтому сертификат — способ оплаты,
 * а не скидка: total_cents заказа не уменьшается, сумма сертификата хранится в gift_cents.
 */
const crypto = require('crypto');
const { db, settings } = require('./db');
const { sendMail, shopInbox } = require('./mailer');
const { money } = require('./util');
const i18n = require('./i18n');

const AMOUNTS = [2000, 3000, 5000];
const VALID_MONTHS = 12;
const STRIPE_MIN = 50; // Stripe не принимает платёж меньше 0,50 €

const today = () => new Date().toISOString().slice(0, 10);
const normalize = (code) => String(code || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 40);

function newCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // без 0/O, 1/I
  for (;;) {
    const b = crypto.randomBytes(8);
    const s = [...b].map((x) => abc[x % abc.length]).join('');
    const code = `TB-${s.slice(0, 4)}-${s.slice(4)}`;
    if (!db.prepare('SELECT 1 FROM gift_cards WHERE code = ?').get(code)) return code;
  }
}

/** Действующий сертификат по коду или null */
function find(code) {
  const c = normalize(code);
  if (!/^TB-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c)) return null;
  return db.prepare('SELECT * FROM gift_cards WHERE code = ?').get(c) || null;
}

/** Проверка для корзины: { ok, card, error } */
function check(code) {
  const g = find(code);
  if (!g) return null; // не похоже на сертификат — пусть проверяется как промокод
  if (g.status !== 'active') return { ok: false, card: g, error: 'Dāvanu karte nav derīga.' };
  if (g.expires_at && today() > g.expires_at) return { ok: false, card: g, error: 'Dāvanu kartes derīguma termiņš ir beidzies.' };
  if (g.balance_cents <= 0) return { ok: false, card: g, error: 'Dāvanu kartes atlikums ir izlietots.' };
  return { ok: true, card: g };
}

/** Сколько списать с сертификата при сумме заказа total, чтобы остаток к оплате картой был 0 или ≥ 0,50 € */
function applicable(balance, total) {
  let use = Math.min(balance, total);
  const rest = total - use;
  if (rest > 0 && rest < STRIPE_MIN) use = Math.max(0, total - STRIPE_MIN);
  return use;
}

function create({ amount, buyerName, buyerEmail, recipientName, recipientEmail, message, lang }) {
  return db.prepare(`INSERT INTO gift_cards(amount_cents, buyer_name, buyer_email, recipient_name, recipient_email, message, lang)
    VALUES(?,?,?,?,?,?,?)`).run(amount, buyerName || null, buyerEmail, recipientName || null, recipientEmail || null, message || null, ['en', 'ru'].includes(lang) ? lang : 'lv').lastInsertRowid;
}

/** После оплаты: выдать код и отправить письма. Повторный вызов ничего не делает. */
async function activate(id, paymentRef) {
  const g = db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(id);
  if (!g || g.status !== 'pending') return g;
  const code = newCode();
  const exp = new Date();
  exp.setMonth(exp.getMonth() + VALID_MONTHS);
  const r = db.prepare(`UPDATE gift_cards SET status = 'active', code = ?, balance_cents = amount_cents, payment_ref = ?,
    activated_at = datetime('now'), expires_at = ? WHERE id = ? AND status = 'pending'`).run(code, paymentRef || null, exp.toISOString().slice(0, 10), id);
  if (!r.changes) return db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(id);
  const card = db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(id);
  await sendEmails(card).catch((e) => console.error('Письма сертификата:', e.message));
  return card;
}

function cardText(card, t, s, lang) {
  const m = (c) => money(c, s.currency, lang === 'en' ? 'en-IE' : s.locale);
  const base = process.env.BASE_URL || '';
  return [
    `${t('Dāvanu karte')}: ${m(card.amount_cents)}`,
    `${t('Kods')}: ${card.code}`,
    `${t('Derīga līdz')}: ${card.expires_at}`,
    card.message ? `\n«${card.message}»${card.buyer_name ? `\n— ${card.buyer_name}` : ''}` : '',
    '',
    `${t('Kā izmantot: izvēlieties preces')} ${base}/catalog ${t('un noformēšanas laikā ievadiet kodu laukā «Promokods». Ja pirkums ir lētāks, atlikums paliek kartē nākamajai reizei.')}`,
  ].filter((x) => x !== null).join('\n');
}

async function sendEmails(card) {
  const s = settings();
  const lang = ['en', 'ru'].includes(card.lang) ? card.lang : 'lv';
  const t = i18n.translator(lang);
  const sign = `\n\n${t('Ar cieņu')},\n${s.store_name}`;
  const body = cardText(card, t, s, lang);
  if (card.recipient_email) {
    await sendMail({ to: card.recipient_email, subject: `${s.store_name}: ${t('jums ir dāvanu karte')}${card.buyer_name ? ` (${card.buyer_name})` : ''}`,
      text: `${t('Labdien')}${card.recipient_name ? `, ${card.recipient_name}` : ''}!\n\n${card.buyer_name || t('Kāds')} ${t('jums uzdāvināja Topbaltic dāvanu karti.')}\n\n${body}${sign}` });
    await sendMail({ to: card.buyer_email, subject: `${s.store_name}: ${t('dāvanu karte nosūtīta')}`,
      text: `${t('Paldies par pirkumu!')} ${t('Dāvanu karte nosūtīta uz')} ${card.recipient_email}.\n\n${body}${sign}` });
  } else {
    await sendMail({ to: card.buyer_email, subject: `${s.store_name}: ${t('jūsu dāvanu karte')}`,
      text: `${t('Paldies par pirkumu!')} ${t('Pārsūtiet šo e-pastu vai kodu tam, kam karte paredzēta.')}\n\n${body}${sign}` });
  }
  const to = shopInbox(s);
  if (to) await sendMail({ to, subject: `${s.store_name}: продан сертификат ${money(card.amount_cents, s.currency, s.locale)}`,
    text: `Сертификат ${card.code} на ${money(card.amount_cents, s.currency, s.locale)} оплачен.\nПокупатель: ${card.buyer_name || ''} ${card.buyer_email}\nПолучатель: ${card.recipient_email || 'сам покупатель'}\nДействует до ${card.expires_at}.\n\nЭто многоцелевой ваучер: НДС с этой суммы не начисляется, он будет в заказе, который оплатят сертификатом.` });
}

/** Списать сертификат при оплате заказа (вызывается из markPaid) */
function redeem(order) {
  if (!order.gift_card_code || !order.gift_cents) return;
  const r = db.prepare('UPDATE gift_cards SET balance_cents = balance_cents - ? WHERE code = ? AND balance_cents >= ?')
    .run(order.gift_cents, order.gift_card_code, order.gift_cents);
  if (!r.changes) {
    // остаток успели потратить другим заказом — списываем что есть и пишем в заметки заказа
    db.prepare('UPDATE gift_cards SET balance_cents = 0 WHERE code = ?').run(order.gift_card_code);
    db.prepare("UPDATE orders SET notes = TRIM(COALESCE(notes, '') || char(10) || ?) WHERE id = ?")
      .run(`Внимание: на сертификате ${order.gift_card_code} не хватило остатка на ${order.gift_cents / 100} € — проверьте оплату.`, order.id);
  }
}

module.exports = { AMOUNTS, VALID_MONTHS, normalize, find, check, applicable, create, activate, redeem };
