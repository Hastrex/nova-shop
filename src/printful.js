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

  const DESC = 'Izgatavots speciāli jums pēc pasūtījuma. Augstas kvalitātes druka, ražošana 2–5 darba dienas.';
  const DESC_EN = 'Made just for you after you order. High-quality print, produced in 2–5 business days.';
  const variantLabel = (v, productName) => {
    const parts = [v.color, v.size].filter(Boolean);
    if (parts.length) return parts.join(' / ');
    const n = String(v.name || '');
    return n.startsWith(`${productName} / `) ? n.slice(productName.length + 3) : (n.split(' / ').slice(1).join(' / ') || n);
  };

  for (const item of list) {
    if (item.is_ignored) { skipped++; continue; }
    let detail;
    try {
      detail = await pf('GET', `/store/products/${item.id}`);
    } catch (e) { errors.push(`${item.name}: ${e.message}`); continue; }
    const sp = detail.sync_product || {};
    const pname = sp.name || item.name;
    const variants = (detail.sync_variants || []).filter((v) => !v.is_ignored && v.availability_status !== 'discontinued');
    if (!variants.length) { skipped++; continue; }

    // Подготовка вариантов
    const rows = [];
    for (const v of variants) {
      const files = v.files || [];
      const preview = (files.find((f) => f.type === 'preview') || {}).preview_url;
      const image = preview || v.product?.image || sp.thumbnail_url || '';
      const cost = await catalogCost(v.variant_id || v.product?.variant_id);
      let price = Math.round(parseFloat(v.retail_price || '0') * 100);
      if (!price || (v.currency && v.currency !== s.currency)) price = cost ? Math.ceil((cost * k) / 100) * 100 - 10 : price;
      if (!price) { errors.push(`${v.name}: нет цены`); continue; }
      rows.push({
        sku: String(v.id), title: v.name || pname, label: variantLabel(v, pname), image, cost, price,
        stock: v.availability_status === 'active' || !v.availability_status ? 999 : 0,
      });
    }
    if (!rows.length) continue;

    // Карточка товара (родитель): цена «от», общая галерея
    const parentSku = `p${sp.id || item.id}`;
    const minPrice = Math.min(...rows.map((r) => r.price));
    const minCost = Math.min(...rows.map((r) => r.cost || 0));
    const pImage = sp.thumbnail_url || rows[0].image;
    const pGallery = [...new Set(rows.map((r) => r.image).filter(Boolean))].slice(0, 6).join('\n');
    const pStock = rows.some((r) => r.stock > 0) ? 999 : 0;
    let parent = bySku.get(supplier.id, parentSku);
    if (parent && !onlyNew) {
      db.prepare('UPDATE products SET price_cents=?, cost_cents=?, image=?, gallery=?, stock=?, category_id=COALESCE(?, category_id), title_en=COALESCE(title_en, ?) WHERE id=?')
        .run(minPrice, minCost, pImage, pGallery, pStock, catId, pname, parent.id);
      updated++;
    } else if (!parent) {
      const id = db.prepare(`INSERT INTO products(title, title_en, slug, description, description_en, price_cents, cost_cents, image, gallery, category_id, supplier_id, supplier_sku, stock, active)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1)`).run(pname, pname, uniqueSlug(db, 'products', pname), DESC, DESC_EN, minPrice, minCost, pImage, pGallery, catId, supplier.id, parentSku, pStock).lastInsertRowid;
      parent = { id };
      added++;
    }

    // Варианты (именно их покупают и передают в Printful)
    for (const r of rows) {
      const ex = bySku.get(supplier.id, r.sku);
      if (ex) {
        if (onlyNew) continue;
        db.prepare('UPDATE products SET variant_label=?, parent_id=?, price_cents=?, cost_cents=?, image=?, stock=?, category_id=COALESCE(?, category_id), featured=0, title_en=COALESCE(title_en, ?) WHERE id=?')
          .run(r.label, parent.id, r.price, r.cost, r.image, r.stock, catId, r.title, ex.id);
      } else {
        db.prepare(`INSERT INTO products(title, title_en, slug, description, description_en, price_cents, cost_cents, image, category_id, supplier_id, supplier_sku, stock, active, parent_id, variant_label)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`)
          .run(r.title, r.title, uniqueSlug(db, 'products', r.title), DESC, DESC_EN, r.price, r.cost, r.image, catId, supplier.id, r.sku, r.stock, parent.id, r.label);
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
