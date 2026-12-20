/**
 * Промокоды: проверка и расчёт скидки. Всё считается только на сервере.
 */
const { db } = require('./db');

const today = () => new Date().toISOString().slice(0, 10);

function normalize(code) {
  return String(code || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 40);
}

/**
 * @returns {{ ok: boolean, promo?: object, discount: number, freeShipping: boolean, error?: string, params?: object }}
 * error — ключ перевода (латышская фраза) для витрины.
 */
function evaluate(rawCode, { subtotal, email } = {}) {
  const code = normalize(rawCode);
  const none = { ok: false, discount: 0, freeShipping: false };
  if (!code) return none;
  const p = db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code);
  if (!p || !p.active) return { ...none, error: 'Promokods nav atrasts.' };
  const d = today();
  if (p.starts_at && d < p.starts_at) return { ...none, error: 'Promokods vēl nav aktīvs.' };
  if (p.ends_at && d > p.ends_at) return { ...none, error: 'Promokoda derīguma termiņš ir beidzies.' };
  if (p.max_uses != null && p.used_count >= p.max_uses) return { ...none, error: 'Promokoda lietošanas limits ir sasniegts.' };
  if (p.min_order_cents && subtotal < p.min_order_cents) {
    return { ...none, promo: p, error: 'Šim promokodam minimālā pasūtījuma summa ir {sum}.', params: { sumCents: p.min_order_cents } };
  }
  if (p.once_per_customer && email) {
    const used = db.prepare("SELECT 1 FROM orders WHERE promo_code = ? AND email = ? AND status NOT IN ('pending','cancelled','refunded') LIMIT 1").get(p.code, String(email).toLowerCase());
    if (used) return { ...none, promo: p, error: 'Šo promokodu jūs jau esat izmantojis.' };
  }
  let discount = 0;
  if (p.type === 'percent') discount = Math.round((subtotal * Math.min(Math.max(p.value, 0), 100)) / 100);
  if (p.type === 'fixed') discount = Math.min(p.value, subtotal);
  return { ok: true, promo: p, discount, freeShipping: p.type === 'free_shipping' };
}

function markUsed(code) {
  if (!code) return;
  db.prepare('UPDATE promo_codes SET used_count = used_count + 1 WHERE code = ?').run(normalize(code));
}

/** Подпись для покупателя: «−15 %», «−5,00 €», «бесплатная доставка» */
function label(p, fmt, t) {
  if (!p) return '';
  if (p.type === 'percent') return `−${p.value}%`;
  if (p.type === 'fixed') return `−${fmt(p.value)}`;
  return t('Bezmaksas piegāde');
}

module.exports = { evaluate, markUsed, normalize, label };
