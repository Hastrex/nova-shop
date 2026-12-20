/**
 * Правило 30 дней для скидок (ст. 6a Директивы 98/6/ЕС в редакции Директивы Omnibus 2019/2161).
 * Зачёркнутая «прежняя цена» должна быть самой низкой ценой товара за 30 дней до снижения.
 * Поэтому compare_at_cents из админки работает только как флаг «показать скидку»:
 * на витрине вместо него показывается минимальная цена за 30 дней до последнего снижения.
 * Если такой цены нет (цена не снижалась) или она не выше текущей — скидка не показывается.
 */
const { db } = require('./db');

const lastChange = db.prepare('SELECT price_cents, changed_at FROM price_history WHERE product_id = ? ORDER BY changed_at DESC, id DESC LIMIT 1');
// Цены, действовавшие в окне [T-30 дней, T): изменения внутри окна + цена, действовавшая на его начало
const lowestBefore = db.prepare(`SELECT MIN(price_cents) AS m FROM (
  SELECT price_cents FROM price_history WHERE product_id = @id AND changed_at < @t AND changed_at >= datetime(@t, '-30 days')
  UNION ALL
  SELECT price_cents FROM (SELECT price_cents FROM price_history WHERE product_id = @id AND changed_at < datetime(@t, '-30 days') ORDER BY changed_at DESC, id DESC LIMIT 1)
)`);

// НДС, уже включённый в цену (в ЕС цена для потребителя всегда с НДС): total × r / (100 + r)
function vatIncluded(totalCents, rate) {
  const r = Number(rate) || 0;
  return r > 0 ? Math.round((totalCents * r) / (100 + r)) : 0;
}
const vatRateOf = (s) => (s.vat_enabled === '1' && Number(s.vat_rate) > 0 ? Number(s.vat_rate) : null);

function prior30(productId, priceCents) {
  const last = lastChange.get(productId);
  if (!last || last.price_cents !== priceCents) return null;
  const r = lowestBefore.get({ id: productId, t: last.changed_at });
  return r && r.m && r.m > priceCents ? r.m : null;
}

/** Подменяет compare_at_cents на законную «прежнюю цену» (или null) у строки товара или массива строк. */
function applyPriorPrice(rows) {
  const one = (p) => {
    if (!p) return p;
    p.compare_at_cents = p.compare_at_cents && p.compare_at_cents > p.price_cents ? prior30(p.id, p.price_cents) : null;
    return p;
  };
  return Array.isArray(rows) ? rows.map(one) : one(rows);
}

module.exports = { prior30, applyPriorPrice, vatIncluded, vatRateOf };
