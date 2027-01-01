/**
 * Заказ кружек по списку имён для фирмы: /admin/name-orders.
 * Весь список уходит в Printful одним черновиком. Черновик ничего не стоит: проверяет и оплачивает его человек в кабинете Printful.
 */
const crypto = require('crypto');
const { db, settings } = require('./db');
const personal = require('./personal');
const printful = require('./printful');
const { chargedCents } = require('./profit');
const { COUNTRIES, EU } = require('./countries');

const MAX_PIECES = 200;
const MAX_NAMES = 100;
const PREFIX = 'TB-IMENA-'; // по началу номера отчёт узнаёт такие заказы
const countries = COUNTRIES.filter(([c]) => EU.includes(c));
const clean = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Товары Printful с местом для имени; вариант товара — отдельная строка */
function products() {
  return db.prepare(`SELECT p.id, p.title, p.variant_label, p.supplier_sku, COALESCE(pp.personal, p.personal) AS tpl, pp.title AS ptitle
    FROM products p LEFT JOIN products pp ON pp.id = p.parent_id JOIN suppliers s ON s.id = COALESCE(p.supplier_id, pp.supplier_id)
    WHERE s.method = 'printful' AND p.active = 1 AND COALESCE(pp.active, 1) = 1 AND COALESCE(p.supplier_sku, '') != ''
      AND NOT EXISTS(SELECT 1 FROM products c WHERE c.parent_id = p.id AND c.active = 1)
    ORDER BY COALESCE(pp.personal, p.personal) = 'josta-mug' DESC, p.id`).all()
    .filter((p) => { const t = personal.template(p.tpl); return t && t.kind !== 'card' && /^\d+$/.test(p.supplier_sku); })
    .map((p) => ({ ...p, label: p.ptitle ? `${p.ptitle}${p.variant_label ? ` · ${p.variant_label}` : ''}` : p.title }));
}

/** Список: имя в строке или через запятую, «Anna x3» — три одинаковые. Одинаковые имена складываются. */
function parseNames(raw, tpl) {
  const map = new Map(); const errors = [];
  for (const part of String(raw || '').slice(0, 20000).split(/[\n\r\t,;]+/)) {
    let text = part.trim().replace(/^\d{1,3}[.)]\s*/, '');
    if (!text) continue;
    let qty = 1;
    const m = /\s+[xх×*]\s*(\d{1,3})$/i.exec(text);
    if (m) { qty = Number(m[1]); text = text.slice(0, m.index); }
    const r = personal.check(tpl, text);
    if (r.error || qty < 1) errors.push(text.slice(0, 40));
    else map.set(r.text, (map.get(r.text) || 0) + qty);
  }
  const names = [...map].map(([text, qty]) => ({ text, qty }));
  return { names, errors, pieces: names.reduce((a, n) => a + n.qty, 0) };
}

const hash = (product, names) => crypto.createHash('sha256').update(JSON.stringify([product.id, names])).digest('hex').slice(0, 32);

/** Форма → { f, error, product, names, pieces, seen }. seen — отпечаток списка, который человек увидел на картинках. */
function parse(body) {
  const f = { product: Number(body.product) || 0, names: String(body.names || '').slice(0, 20000) };
  for (const [k, n] of [['firm', 200], ['name', 100], ['address', 200], ['city', 100], ['zip', 20], ['email', 200], ['phone', 40]]) f[k] = clean(body[k], n);
  f.country = EU.includes(body.country) ? body.country : 'LV';
  const product = products().find((p) => p.id === f.product);
  if (!product) return { f, error: 'Выберите товар' };
  const { names, errors, pieces } = parseNames(f.names, product.tpl);
  const out = { f, product, names, pieces, seen: names.length ? hash(product, names) : '' };
  if (errors.length) out.error = `Эти имена не подходят: ${errors.slice(0, 5).join('; ')}. Нужно до ${personal.MAX} знаков, только буквы, цифры и простые знаки`;
  else if (!names.length) out.error = 'Впишите хотя бы одно имя';
  else if (names.length > MAX_NAMES || pieces > MAX_PIECES) out.error = `Слишком много для одного заказа: до ${MAX_NAMES} разных имён и до ${MAX_PIECES} штук. Разделите список`;
  return out;
}

function recipientError(f) {
  if (!f.firm) return 'Впишите название фирмы';
  if (!f.name) return 'Впишите, кто получит посылку';
  if (!f.address || !f.city || !f.zip) return 'Впишите полный адрес: улица, город, индекс';
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) return 'Проверьте e-mail получателя';
  return null;
}

/** Создаёт черновик. once — одноразовый ключ формы: двойное нажатие не сделает второй заказ. */
async function create({ f, product, names, pieces }, once) {
  if (db.prepare('SELECT 1 FROM name_orders WHERE once = ?').get(once)) return;
  const ext = PREFIX + once.slice(0, 16);
  const s = settings();
  const id = db.prepare('INSERT INTO name_orders(firm, data, once) VALUES(?, ?, ?)')
    .run(f.firm, JSON.stringify({ ...f, product: product.label, names, pieces }), once).lastInsertRowid;
  let o;
  try {
    o = await printful.createNameDraft({ external_id: ext, sku: product.supplier_sku, tpl: product.tpl, title: product.ptitle || product.title, names,
      recipient: { name: f.name, company: f.firm, address1: f.address, city: f.city, zip: f.zip, country_code: f.country, email: f.email || s.support_email, ...(f.phone ? { phone: f.phone } : {}) } });
  } catch (e) {
    // Ответ мог потеряться по дороге, а черновик уже есть: ищем его по своему номеру
    o = await printful.getOrder(`@${ext}`).catch(() => null);
    if (!o || !o.id) { db.prepare('DELETE FROM name_orders WHERE id = ?').run(id); throw e; }
  }
  save(id, o);
}

function save(id, o) {
  db.prepare('UPDATE name_orders SET printful_id = ?, status = ?, total_cents = COALESCE(?, total_cents) WHERE id = ?')
    .run(String(o.id), String(o.status || ''), chargedCents(o.costs, settings().currency), id);
}

async function refresh(id) {
  const r = db.prepare('SELECT * FROM name_orders WHERE id = ?').get(Number(id) || 0);
  if (!r) return;
  try {
    const o = await printful.getOrder(r.printful_id || `@${PREFIX}${r.once.slice(0, 16)}`);
    save(r.id, o);
  } catch (e) {
    if (e.status !== 404) throw e;
    db.prepare("UPDATE name_orders SET status = 'deleted' WHERE id = ?").run(r.id);
  }
}

const all = () => db.prepare('SELECT * FROM name_orders ORDER BY id DESC LIMIT 200').all().map((r) => ({ ...r, ...JSON.parse(r.data), id: r.id, status: r.status }));
const firmOf = (externalId) => {
  const e = String(externalId || '');
  if (!e.startsWith(PREFIX)) return null;
  const r = db.prepare('SELECT firm FROM name_orders WHERE substr(once, 1, 16) = ?').get(e.slice(PREFIX.length));
  return r ? r.firm : '';
};

module.exports = { products, parse, parseNames, recipientError, create, refresh, all, firmOf, countries };
