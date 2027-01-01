/**
 * Реальная прибыль: цена покупателя минус всё, что уходит на заказ —
 * товар и доставка Printful вместе с НДС, комиссия за карту и наш НДС (если магазин его платит).
 * Если Printful уже назвал сумму заказа (supplier_orders.charged_cents), берём её; иначе это оценка по тарифам ниже.
 */
const { db, settings } = require('./db');
const { EU, shippingRule } = require('./countries');

// НДС, который Printful добавляет к товару и доставке в ЕС (проверено по заказу 261231-B25347: 10,29 € → 12,45 €)
const SUPPLIER_VAT = 21;
// Stripe: карты Европы 1,5 % + 0,25 €, остальные 3,25 % + 0,25 €
const CARD = { eu: 1.5, other: 3.25, fixed: 25 };
const EEA = [...EU, 'NO', 'IS', 'LI'];

// Тарифы Printful по Европе, центы без НДС: [первый товар, каждый следующий такого же вида].
// https://www.printful.com/shipping, январь 2027. Порядок важен: первое совпадение по названию.
const RATES = [
  ['card', /kartīt|greeting card|postcard|открытк/i, 469, 10],
  ['sticker', /uzlīm|sticker|наклейк/i, 369, 5],
  ['mug', /krūz|mug|кружк/i, 469, 175],
  ['poster', /plakāt|poster|постер/i, 499, 25],
  ['hoodie', /hūdij|hoodie|худи|džemper|sweatshirt|свитшот/i, 659, 200],
  ['bag', /som[au]|tote|сумк/i, 449, 125],
  ['hat', /cepur|beanie|\bhat\b|\bcap\b|шапк|кепк|бейсболк/i, 449, 125],
];
const SHIRT = ['shirt', null, 449, 125];
// Первый товар за пределы ЕС, центы
const FAR = { US: 469, AU: 679, NZ: 679, JP: 669, CA: 799, NO: 929, CH: 929, IS: 929 };
const FAR_WORLD = 1559;

const rateOf = (title) => RATES.find(([, re]) => re.test(title || '')) || SHIRT;

/** Доставка Printful без НДС. Разные виды товаров считаем отдельными посылками: оценка осторожная. */
function shippingCost(items, country) {
  const cc = String(country || 'LV').toUpperCase();
  const kinds = new Map();
  for (const i of items) {
    const r = rateOf(i.title);
    const k = kinds.get(r[0]) || { r, qty: 0 };
    k.qty += i.qty;
    kinds.set(r[0], k);
  }
  const far = EU.includes(cc) ? 0 : FAR[cc] || FAR_WORLD;
  let sum = 0;
  for (const { r, qty } of kinds.values()) sum += Math.max(r[2], far) + (qty - 1) * r[3];
  return sum;
}

/** Оценка счёта Printful. ownVat — магазин сам платит НДС и возвращает входящий, тогда он не расход. */
function printfulEstimate(items, country, ownVat) {
  const net = items.reduce((a, i) => a + i.cost_cents * i.qty, 0) + shippingCost(items, country);
  const vat = !ownVat && EU.includes(String(country || 'LV').toUpperCase()) ? SUPPLIER_VAT : 0;
  return Math.round(net * (1 + vat / 100));
}

function cardFee(cents, country) {
  if (cents <= 0) return 0;
  return Math.round((cents * (EEA.includes(String(country || 'LV').toUpperCase()) ? CARD.eu : CARD.other)) / 100) + CARD.fixed;
}

const vatIn = (cents, rate) => (rate > 0 ? Math.round((cents * rate) / (100 + rate)) : 0);

/** Сумма из ответа Printful в центах; null, если её нет или она в другой валюте */
function chargedCents(costs, currency) {
  const total = Math.round(parseFloat(costs && costs.total) * 100);
  if (!(total > 0) || (costs.currency && String(costs.currency).toUpperCase() !== String(currency).toUpperCase())) return null;
  const vat = Math.round(parseFloat(costs.vat) * 100) || 0;
  return settings().vat_enabled === '1' ? total - vat : total;
}

/** { profit, supplier, fee, vat, exact } для заказа; exact — счета поставщика известны точно */
function orderProfit(order) {
  const ownVat = order.vat_rate > 0;
  const items = db.prepare(`SELECT oi.qty, oi.cost_cents, oi.supplier_id, COALESCE(p.title, oi.title) AS title, s.method
    FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN suppliers s ON s.id = oi.supplier_id WHERE oi.order_id = ?`).all(order.id);
  const charged = new Map(db.prepare('SELECT supplier_id, charged_cents FROM supplier_orders WHERE order_id = ? AND charged_cents IS NOT NULL').all(order.id)
    .map((r) => [r.supplier_id || 0, r.charged_cents]));
  const groups = new Map();
  for (const i of items) {
    const k = i.supplier_id || 0;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  }
  let supplier = 0;
  let exact = true;
  for (const [id, list] of groups) {
    if (charged.has(id)) { supplier += charged.get(id); continue; }
    if (list[0].method === 'printful') {
      supplier += printfulEstimate(list, order.country_code, ownVat);
      exact = false;
    } else supplier += list.reduce((a, i) => a + i.cost_cents * i.qty, 0);
  }
  const fee = order.payment_method === 'stripe' ? cardFee(order.total_cents - (order.gift_cents || 0), order.country_code) : 0;
  const vat = vatIn(order.total_cents, order.vat_rate);
  return { profit: order.total_cents - vat - supplier - fee, supplier, fee, vat, exact };
}

/** Прибыль, если покупатель в ЕС закажет одну такую вещь и оплатит картой */
function unitProfit(p, method, s = settings()) {
  const ownVat = s.vat_enabled === '1' && Number(s.vat_rate) > 0;
  const rule = shippingRule('LV', s);
  const isPrintful = method === 'printful';
  // У других поставщиков цена доставки неизвестна: не считаем ни доход от неё, ни расход
  const shipping = !isPrintful || (rule.freeFrom && p.price_cents >= rule.freeFrom) ? 0 : rule.cents;
  const total = p.price_cents + shipping;
  const supplier = isPrintful ? printfulEstimate([{ title: p.title, qty: 1, cost_cents: p.cost_cents }], 'LV', ownVat) : p.cost_cents;
  return total - vatIn(total, ownVat ? Number(s.vat_rate) : 0) - supplier - cardFee(total, 'LV');
}

module.exports = { orderProfit, unitProfit, chargedCents, shippingCost, printfulEstimate, cardFee };
