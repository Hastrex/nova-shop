/**
 * Отчёт бухгалтеру за месяц: /admin/report. Файл Excel на латышском.
 * Доходы берём из базы магазина, комиссии и возвраты — из Stripe, расходы — из списка заказов Printful.
 * Если Stripe недоступен, комиссии считаем по тарифу и помечаем «aptuveni»; если недоступен Printful, расходы остаются пустыми, а не нулевыми.
 */
const { db, settings } = require('./db');
const { NAME } = require('./countries');
const { cardFee } = require('./profit');
const printful = require('./printful');
const nameOrders = require('./name-orders');
const costs = require('./costs');

const ZONE = 'Europe/Riga';
const rigaDay = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: ZONE });
const day = (sql) => (sql ? rigaDay(`${String(sql).replace(' ', 'T')}Z`) : null);
const shift = (month, n) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const sum = (list, k) => list.reduce((a, x) => a + (x[k] || 0), 0);
const MONTHS = ['janvāris', 'februāris', 'marts', 'aprīlis', 'maijs', 'jūnijs', 'jūlijs', 'augusts', 'septembris', 'oktobris', 'novembris', 'decembris'];
const METHOD = { stripe: 'karte', manual: 'pārskaitījums', gift_card: 'dāvanu karte' };
const STATUS = { paid: 'apmaksāts', processing: 'tiek gatavots', shipped: 'nosūtīts', delivered: 'piegādāts', refunded: 'atmaksāts' };
const FIRM = { new: 'nav apmaksāts', paid: 'apmaksāts', cancelled: 'anulēts' };
const PF_STATUS = { inreview: 'tiek pārbaudīts', pending: 'pieņemts', failed: 'kļūda, nav ieskaitīts', inprocess: 'ražošanā', onhold: 'apturēts', partial: 'daļēji nosūtīts', fulfilled: 'nosūtīts', archived: 'arhivēts' };

const isMonth = (m) => /^20\d\d-(0[1-9]|1[0-2])$/.test(m);
/** Месяцы для выбора: от первого заказа до текущего, не больше двух лет */
function months() {
  const cur = rigaDay(Date.now()).slice(0, 7);
  const first = (day(db.prepare('SELECT MIN(created_at) d FROM orders').get().d) || cur).slice(0, 7);
  const out = [cur];
  while (out.length < 24 && out[out.length - 1] > first) out.push(shift(cur, -out.length));
  return out;
}

/** Комиссии и возвраты из Stripe: fees — по payment_intent, refunds — по дате возврата. null — данных нет. */
async function fromStripe(month) {
  const { stripe } = require('./payments');
  if (!stripe) return null;
  const from = Date.parse(`${month}-01T00:00:00Z`) / 1000 - 2 * 86400;
  const to = Date.parse(`${shift(month, 1)}-01T00:00:00Z`) / 1000 + 2 * 86400;
  const fees = new Map(); const refunds = [];
  for await (const b of stripe.balanceTransactions.list({ created: { gte: from, lt: to }, limit: 100, expand: ['data.source'] })) {
    const src = b.source && typeof b.source === 'object' ? b.source : {};
    const pi = src.payment_intent && typeof src.payment_intent === 'object' ? src.payment_intent.id : src.payment_intent;
    if (!pi) continue;
    if (b.type === 'charge' || b.type === 'payment') fees.set(pi, (fees.get(pi) || 0) + b.fee);
    if (['refund', 'payment_refund', 'refund_failure', 'payment_failure_refund'].includes(b.type) && rigaDay(b.created * 1000).startsWith(month)) refunds.push({ ref: pi, day: rigaDay(b.created * 1000), cents: -b.amount });
  }
  return { fees, refunds };
}

/** Все заказы магазина в Printful за месяц, кроме черновиков и отменённых */
async function fromPrintful(month) {
  const cur = String(settings().currency).toUpperCase();
  const c = (v) => Math.round(parseFloat(v) * 100) || 0;
  const list = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    const page = (await printful.pf('GET', `/orders?limit=100&offset=${offset}`)) || [];
    list.push(...page);
    if (page.length < 100) break;
  }
  const out = [];
  const shop = new Map(db.prepare('SELECT number FROM orders').all().map((o) => [o.number.replace(/[^A-Za-z0-9_-]/g, ''), o.number]));
  for (const row of list) {
    const d = rigaDay(Number(row.created) * 1000);
    if (!d.startsWith(month) || ['draft', 'canceled'].includes(row.status)) continue;
    // archived — это и удалённый черновик (денег не брали), и старый выполненный заказ: отличаем по отправке
    const o = row.costs && (row.status !== 'archived' || row.shipments) ? row : await printful.getOrder(row.id);
    if (o.status === 'archived' && !(o.shipments || []).length) continue;
    const k = o.costs || {};
    const same = !k.currency || String(k.currency).toUpperCase() === cur;
    const firm = nameOrders.firmOf(o.external_id);
    const r = { id: o.id, day: d, for: shop.get(String(o.external_id)) || (firm !== null ? `Uzņēmums: ${firm}` : 'Cits pasūtījums'), status: PF_STATUS[o.status] || o.status,
      goods: c(k.subtotal) - c(k.discount), shipping: c(k.shipping), vat: c(k.vat), total: c(k.total), counted: o.status !== 'failed' && same && c(k.total) > 0, note: same ? '' : `valūta ${k.currency}` };
    r.other = r.total - r.goods - r.shipping - r.vat;
    out.push(r);
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

async function report(month) {
  const warnings = [];
  const safe = async (what, fn) => { try { return await fn(month); } catch (e) { console.error(`Отчёт, ${what}:`, e.message); return null; } };
  const [st, pf] = await Promise.all([safe('Stripe', fromStripe), safe('Printful', fromPrintful)]);
  const inMonth = (d) => !!d && d.startsWith(month);

  let guessed = false; const unpaid = [];
  const fee = (ref, cents, country) => {
    if (cents <= 0) return { fee: 0, feeExact: true };
    if (st && st.fees.has(ref)) return { fee: st.fees.get(ref), feeExact: true };
    guessed = true;
    return { fee: cardFee(cents, country), feeExact: false };
  };
  const orders = db.prepare("SELECT * FROM orders WHERE status IN ('paid','processing','shipped','delivered','refunded') ORDER BY COALESCE(paid_at, created_at), id").all()
    .map((o) => ({ ...o, day: day(o.paid_at || o.created_at) })).filter((o) => inMonth(o.day))
    .map((o) => {
      const money = o.total_cents - (o.gift_cents || 0);
      return { ...o, money, vat: o.vat_rate > 0 ? Math.round((o.total_cents * o.vat_rate) / (100 + o.vat_rate)) : 0, ...fee(o.payment_ref, o.payment_method === 'stripe' ? money : 0, o.country_code) };
    });
  const gifts = db.prepare("SELECT id, amount_cents, payment_ref, activated_at FROM gift_cards WHERE activated_at IS NOT NULL AND payment_ref IS NOT NULL ORDER BY activated_at").all()
    .map((g) => ({ ...g, day: day(g.activated_at) })).filter((g) => inMonth(g.day))
    .filter((g) => { const real = !st || !/^pi_/.test(g.payment_ref) || st.fees.has(g.payment_ref); if (!real) unpaid.push(g.id); return real; }) // пробная оплата: в Stripe таких денег нет
    .map((g) => ({ ...g, ...fee(g.payment_ref, g.amount_cents, 'LV') }));
  const firms = db.prepare('SELECT * FROM firm_invoices ORDER BY id').all()
    .map((r) => ({ ...JSON.parse(r.data), number: r.number, status: r.status, paid: r.status === 'paid' ? day(r.paid_at || r.created_at) : null }))
    .filter((i) => inMonth(i.date) || inMonth(i.paid));

  // Возвраты: карта — по данным Stripe, остальное — по дате изменения заказа
  const byRef = (ref) => { const o = db.prepare('SELECT number FROM orders WHERE payment_ref = ?').get(ref); if (o) return o.number; const g = db.prepare('SELECT id FROM gift_cards WHERE payment_ref = ?').get(ref); return g ? `Dāvanu karte Nr. ${g.id}` : null; };
  const refunds = [];
  if (st) for (const r of st.refunds) { const number = byRef(r.ref); if (number) refunds.push({ number, day: r.day, cents: r.cents, exact: true }); }
  for (const o of db.prepare("SELECT * FROM orders WHERE status = 'refunded'").all()) {
    if (st && o.payment_method === 'stripe') continue;
    const money = o.total_cents - (o.gift_cents || 0);
    if (money > 0 && inMonth(day(o.updated_at))) refunds.push({ number: o.number, day: day(o.updated_at), cents: money, exact: false });
  }

  const t = { orders: sum(orders, 'money'), gifts: sum(gifts, 'amount_cents'), firms: sum(firms.filter((i) => inMonth(i.paid)), 'total_cents'),
    issued: sum(firms.filter((i) => inMonth(i.date) && i.status !== 'cancelled'), 'total_cents'),
    refunds: sum(refunds, 'cents'), printful: pf ? sum(pf.filter((p) => p.counted), 'total') : null, fees: sum(orders, 'fee') + sum(gifts, 'fee') };
  t.income = t.orders + t.gifts + t.firms - t.refunds;
  const other = costs.list(month);
  t.costs = sum(other, 'cents');
  t.left = t.printful === null ? null : t.income - t.printful - t.fees - t.costs;
  if (!pf) warnings.push('Printful сейчас не отвечает, поэтому расходы на печать пустые. Скачайте отчёт ещё раз позже.');
  if (pf && pf.some((p) => p.note)) warnings.push('Есть заказы Printful в другой валюте. Они видны в файле, но в сумму расходов не вошли.');
  if (unpaid.length) warnings.push(`Сертификат № ${unpaid.join(', ')} не посчитан: такой оплаты в Stripe нет. Скорее всего, это была проба.`);
  if (guessed) warnings.push('Часть комиссий за карты посчитана по тарифу, а не взята из Stripe. В файле они помечены словом «aptuveni».');
  if (!st) warnings.push('Stripe сейчас не отвечает: даты возвратов примерные, частичные возвраты не видны.');
  return { month, title: `${month.slice(0, 4)}. gada ${MONTHS[Number(month.slice(5)) - 1]}`, orders, gifts, firms, refunds, costs: other, breakEven: costs.breakEven(other), printful: pf, stripeOk: !!st, guessed, t, warnings, unfinished: month >= rigaDay(Date.now()).slice(0, 7) };
}

function xlsx(r) {
  const s = settings();
  const b = (v) => ({ v, b: true }); const c = (v) => ({ c: v }); const B = (v) => ({ c: v, b: true }); const d = (v) => (v ? { d: v } : '');
  const head = (...a) => a.map(b);
  const t = r.t;
  const approx = (ok) => (ok ? '' : 'aptuveni');
  const neg = (v) => (v === null ? null : v ? -v : 0);
  return require('./xlsx').build([
    { name: 'Kopsavilkums', widths: [58, 16, 52], rows: [
      [b(`${s.store_name || ''}: pārskats par periodu „${r.title}”`)],
      [`${s.company_name || ''}, reģ. Nr. ${s.company_reg_no || ''}`],
      [s.vat_enabled === '1' ? '' : 'Pārdevējs nav PVN maksātājs.'],
      [r.unfinished ? `Mēnesis vēl nav beidzies. Dati uz ${rigaDay(Date.now()).split('-').reverse().join('.')}` : ''],
      [],
      head('Ieņēmumi', `Summa, ${s.currency}`, 'Piezīme'),
      [`Interneta veikala pasūtījumi (${r.orders.length})`, c(t.orders), 'Bez summas, kas apmaksāta ar dāvanu kartēm'],
      [`Pārdotās dāvanu kartes (${r.gifts.length})`, c(t.gifts), ''],
      ['Uzņēmumu apmaksātie rēķini', c(t.firms), 'Pēc apmaksas atzīmes datuma'],
      [`Atmaksas pircējiem (${r.refunds.length})`, c(neg(t.refunds)), approx(r.refunds.every((x) => x.exact))],
      [b('Kopā saņemts'), B(t.income)],
      [],
      head('Izdevumi', `Summa, ${s.currency}`, 'Piezīme'),
      ['Printful: ražošana un piegāde, ar PVN', t.printful === null ? '' : c(t.printful), t.printful === null ? 'NAV DATU: Printful neatbildēja' : 'Attaisnojuma dokuments ir Printful rēķini'],
      ['Stripe komisija par karšu maksājumiem', c(t.fees), r.guessed ? 'Daļa aprēķināta pēc tarifa, aptuveni' : 'Pēc Stripe datiem'],
      ...(r.costs.length ? [[`Citi izdevumi (${r.costs.length})`, c(t.costs), 'Ievadīti ar roku, vajadzīgi attaisnojuma dokumenti']] : []),
      [b('Kopā izdevumi'), t.printful === null ? '' : B(t.printful + t.fees + t.costs)],
      [],
      [b('Starpība'), t.left === null ? '' : B(t.left), r.costs.length ? 'Nav nodokļu aprēķins' : 'Nav nodokļu aprēķins. Citi izdevumi (reklāma, mājaslapa u. c.) nav iekļauti'],
      [],
      ['Uzņēmumiem šajā mēnesī izrakstītie rēķini', c(t.issued), 'Ieskaitot vēl neapmaksātos, bez anulētajiem'],
    ] },
    { name: 'Pasūtījumi', widths: [18, 13, 16, 12, 12, 12, 12, 16, 14, 10, 16, 14, 12, 16], rows: [
      head('Pasūtījums', 'Apmaksāts', 'Valsts', 'Preces', 'Atlaide', 'Piegāde', 'Kopā', 'No dāvanu kartes', 'Saņemts naudā', 'PVN', 'Apmaksas veids', 'Komisija', 'Komisija ir', 'Statuss'),
      ...r.orders.map((o) => [o.number, d(o.day), NAME[o.country_code] || o.country || '', c(o.subtotal_cents), c(neg(o.discount_cents)), c(o.shipping_cents), c(o.total_cents), c(o.gift_cents || 0), c(o.money), c(o.vat), METHOD[o.payment_method] || o.payment_method, c(o.fee), approx(o.feeExact), STATUS[o.status]]),
      [b('Kopā'), '', '', B(sum(r.orders, 'subtotal_cents')), B(neg(sum(r.orders, 'discount_cents'))), B(sum(r.orders, 'shipping_cents')), B(sum(r.orders, 'total_cents')), B(sum(r.orders, 'gift_cents')), B(t.orders), B(sum(r.orders, 'vat')), '', B(sum(r.orders, 'fee'))],
    ] },
    { name: 'Rēķini uzņēmumiem', widths: [16, 13, 40, 18, 18, 14, 14, 13], rows: [
      head('Rēķins', 'Datums', 'Pircējs', 'Reģ. Nr.', 'PVN Nr.', 'Summa', 'Statuss', 'Apmaksāts'),
      ...r.firms.map((i) => [i.number, d(i.date), i.buyer, i.buyer_reg, i.buyer_vat || '', c(i.total_cents), FIRM[i.status], d(i.paid)]),
    ] },
    { name: 'Dāvanu kartes un atmaksas', widths: [30, 13, 14, 14, 14], rows: [
      head('Pārdotās dāvanu kartes', 'Datums', 'Summa', 'Komisija', 'Komisija ir'),
      ...r.gifts.map((g) => [`Dāvanu karte Nr. ${g.id}`, d(g.day), c(g.amount_cents), c(g.fee), approx(g.feeExact)]),
      [],
      head('Atmaksas', 'Datums', 'Summa', '', 'Dati ir'),
      ...r.refunds.map((x) => [x.number, d(x.day), c(x.cents), '', approx(x.exact)]),
    ] },
    { name: 'Printful', widths: [16, 13, 36, 12, 12, 12, 12, 12, 24, 14], rows: [
      head('Printful Nr.', 'Datums', 'Kam', 'Preces', 'Piegāde', 'Citas maksas', 'PVN', 'Kopā', 'Statuss', 'Piezīme'),
      ...(r.printful || []).map((p) => [String(p.id), d(p.day), p.for, c(p.goods), c(p.shipping), c(p.other), c(p.vat), c(p.total), p.status, p.note]),
      r.printful ? [b('Kopā ieskaitīts'), '', '', '', '', '', '', B(t.printful)] : ['NAV DATU: Printful neatbildēja'],
    ] },
    ...(r.costs.length ? [{ name: 'Citi izdevumi', widths: [44, 18, 14], rows: [
      head('Par ko', 'Veids', 'Summa'),
      ...r.costs.map((x) => [x.name, x.kind === 'once' ? 'vienreiz' : 'katru mēnesi', c(x.cents)]),
      [b('Kopā'), '', B(t.costs)],
    ] }] : []),
  ]);
}

module.exports = { months, isMonth, report, xlsx };
