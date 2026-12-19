/**
 * Интеграция с Printful (print-on-demand).
 * Документация: https://developers.printful.com/docs/
 *
 * Переменные окружения:
 *   PRINTFUL_API_KEY         — приватный токен (developers.printful.com/tokens)
 *   PRINTFUL_STORE_ID        — нужен только для токена уровня аккаунта
 *   PRINTFUL_CONFIRM_ORDERS  — true: заказ сразу уходит в производство (Printful списывает оплату);
 *                              false (по умолчанию): создаётся черновик, вы подтверждаете его вручную
 */
const crypto = require('crypto');
const { db, settings } = require('./db');
const { uniqueSlug } = require('./util');

const API = (process.env.PRINTFUL_API_URL || 'https://api.printful.com').replace(/\/$/, '');
const enabled = () => !!process.env.PRINTFUL_API_KEY;
const confirmOrders = () => String(process.env.PRINTFUL_CONFIRM_ORDERS || '').trim() === 'true';

// Секрет для адреса webhook: стабилен, пока не меняется JWT_SECRET
function webhookToken() {
  const base = process.env.PRINTFUL_WEBHOOK_TOKEN || process.env.JWT_SECRET || process.env.PRINTFUL_API_KEY || '';
  return crypto.createHmac('sha256', String(base)).update('printful-webhook').digest('hex').slice(0, 32);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pf(method, path, body, attempt = 0) {
  if (!enabled()) throw new Error('PRINTFUL_API_KEY не задан');
  const headers = { Authorization: `Bearer ${process.env.PRINTFUL_API_KEY.trim()}`, 'Content-Type': 'application/json' };
  if (process.env.PRINTFUL_STORE_ID) headers['X-PF-Store-Id'] = String(process.env.PRINTFUL_STORE_ID).trim();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30000);
  let r;
  try {
    r = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
  if (r.status === 429 && attempt < 3) {
    await sleep((parseInt(r.headers.get('retry-after'), 10) || 10) * 1000);
    return pf(method, path, body, attempt + 1);
  }
  let json = null;
  try { json = await r.json(); } catch { /* не JSON */ }
  if (!r.ok) {
    const msg = (json && (json.error?.message || json.result)) || `HTTP ${r.status}`;
    const err = new Error(`Printful: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
    err.status = r.status;
    throw err;
  }
  return json ? json.result : null;
}

/** Поставщик «Printful» (создаётся автоматически) */
function ensureSupplier() {
  let s = db.prepare("SELECT * FROM suppliers WHERE method = 'printful'").get();
  if (!s) {
    const id = db.prepare("INSERT INTO suppliers(name, method, shipping_days, notes) VALUES('Printful', 'printful', '5–10', 'Печать по требованию. Заказы передаются через API Printful.')").run().lastInsertRowid;
    s = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
  }
  return s;
}

async function storeInfo() {
  return pf('GET', '/store');
}

/** Импорт синхронизированных товаров магазина Printful */
async function importProducts({ markup, categoryName, onlyNew = false } = {}) {
  const supplier = ensureSupplier();
  const s = settings();
  const k = parseFloat(markup || s.default_markup || '2') || 2;
  let catId = null;
  if (categoryName) {
    const c = db.prepare('SELECT id FROM categories WHERE name = ?').get(categoryName);
    catId = c ? c.id : db.prepare('INSERT INTO categories(name, slug) VALUES(?, ?)').run(categoryName, uniqueSlug(db, 'categories', categoryName)).lastInsertRowid;
  }

  const list = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    const page = await pf('GET', `/store/products?offset=${offset}&limit=100`);
    if (!page || !page.length) break;
    list.push(...page);
    if (page.length < 100) break;
  }

  const costCache = new Map();
  async function catalogCost(variantId) {
    if (!variantId) return 0;
    if (costCache.has(variantId)) return costCache.get(variantId);
    let cents = 0;
    try {
      const v = await pf('GET', `/products/variant/${variantId}`);
      cents = Math.round(parseFloat(v?.variant?.price || '0') * 100);
    } catch { /* себестоимость необязательна */ }
    costCache.set(variantId, cents);
    return cents;
  }

  const bySku = db.prepare('SELECT id FROM products WHERE supplier_id = ? AND supplier_sku = ?');
  let added = 0; let updated = 0; let skipped = 0; const errors = [];

  for (const item of list) {
    if (item.is_ignored) { skipped++; continue; }
    let detail;
    try {
      detail = await pf('GET', `/store/products/${item.id}`);
    } catch (e) { errors.push(`${item.name}: ${e.message}`); continue; }
    const sp = detail.sync_product || {};
    const variants = (detail.sync_variants || []).filter((v) => !v.is_ignored && v.availability_status !== 'discontinued');
    for (const v of variants) {
      const sku = String(v.id);
      const files = v.files || [];
      const preview = (files.find((f) => f.type === 'preview') || {}).preview_url;
      const image = preview || v.product?.image || sp.thumbnail_url || '';
      const gallery = files.filter((f) => f.type !== 'preview' && f.preview_url).map((f) => f.preview_url).slice(0, 4).join('\n');
      const cost = await catalogCost(v.variant_id || v.product?.variant_id);
      let price = Math.round(parseFloat(v.retail_price || '0') * 100);
      // Если валюта Printful отличается от валюты магазина — считаем цену по наценке
      if (!price || (v.currency && v.currency !== s.currency)) price = cost ? Math.ceil((cost * k) / 100) * 100 - 10 : price;
      if (!price) { errors.push(`${v.name}: нет цены`); continue; }
      const title = v.name || sp.name;
      const ex = bySku.get(supplier.id, sku);
      const stock = v.availability_status === 'active' || !v.availability_status ? 999 : 0;
      if (ex) {
        if (onlyNew) { skipped++; continue; }
        db.prepare('UPDATE products SET title=?, price_cents=?, cost_cents=?, image=?, gallery=?, stock=?, category_id=COALESCE(?, category_id) WHERE id=?')
          .run(title, price, cost, image, gallery, stock, catId, ex.id);
        updated++;
      } else {
        db.prepare(`INSERT INTO products(title, slug, description, price_cents, cost_cents, image, gallery, category_id, supplier_id, supplier_sku, stock, active)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,1)`)
          .run(title, uniqueSlug(db, 'products', title), 'Изготавливается специально для вас после заказа. Печать высокого качества, производство 2–5 рабочих дней.',
            price, cost, image, gallery, catId, supplier.id, sku, stock);
        added++;
      }
    }
  }
  return { products: list.length, added, updated, skipped, errors };
}

/** Создание заказа в Printful для части заказа, относящейся к Printful */
async function createOrder(order, items) {
  const recipient = {
    name: order.name,
    address1: order.address,
    city: order.city,
    zip: order.zip,
    country_code: String(order.country_code || '').toUpperCase(),
    email: order.email,
  };
  if (order.phone) recipient.phone = order.phone;
  if (order.state) recipient.state_code = order.state;
  if (!/^[A-Z]{2}$/.test(recipient.country_code)) throw new Error('У заказа нет двухбуквенного кода страны');
  const body = {
    external_id: order.number.replace(/[^A-Za-z0-9_-]/g, ''),
    recipient,
    items: items.map((i) => ({
      sync_variant_id: Number(i.supplier_sku),
      quantity: i.qty,
      retail_price: (i.price_cents / 100).toFixed(2),
    })),
    retail_costs: { currency: order.currency, shipping: (order.shipping_cents / 100).toFixed(2) },
  };
  if (body.items.some((i) => !Number.isFinite(i.sync_variant_id))) throw new Error('У товара нет ID варианта Printful (SKU)');
  const res = await pf('POST', `/orders${confirmOrders() ? '?confirm=1' : ''}`, body);
  return res;
}

async function confirmOrder(printfulOrderId) {
  return pf('POST', `/orders/${encodeURIComponent(printfulOrderId)}/confirm`);
}

async function getOrder(idOrExternal) {
  return pf('GET', `/orders/${encodeURIComponent(idOrExternal)}`);
}

async function registerWebhook(baseUrl) {
  const url = `${baseUrl.replace(/\/$/, '')}/printful/webhook?token=${webhookToken()}`;
  await pf('POST', '/webhooks', { url, types: ['package_shipped', 'order_failed', 'order_canceled', 'order_put_hold', 'order_updated'] });
  return url;
}

async function webhookInfo() {
  try { return await pf('GET', '/webhooks'); } catch { return null; }
}

module.exports = { enabled, confirmOrders, pf, ensureSupplier, storeInfo, importProducts, createOrder, confirmOrder, getOrder, registerWebhook, webhookInfo, webhookToken };
