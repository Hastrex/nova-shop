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
const { db, settings, setSetting } = require('./db');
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
    const id = db.prepare("INSERT INTO suppliers(name, method, shipping_days, notes) VALUES('Printful', 'printful', '5–12', 'Печать по требованию. Заказы передаются через API Printful.')").run().lastInsertRowid;
    require('./db').fillPrintfulGpsr();
    s = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
  }
  return s;
}

// Проверка подключения. /store требует разрешения stores_list, которого у ключа может не быть,
// поэтому при отказе проверяем доступ к товарам магазина (разрешение sync_products).
async function storeInfo() {
  try {
    return await pf('GET', '/store');
  } catch (e) {
    if (!/scope/i.test(e.message) && e.status !== 403) throw e;
    await pf('GET', '/store/products?limit=1');
    return { name: 'магазин Printful', limitedScope: true };
  }
}

/** Импорт (синхронизация) товаров магазина Printful.
 *  Возвращает отчёт по каждому товару; последний отчёт сохраняется в настройках. */
async function importProducts({ markup, categoryName, onlyNew = false, source = 'manual' } = {}) {
  const supplier = ensureSupplier();
  const s = settings();
  // Запоминаем параметры, чтобы автоматическая синхронизация использовала те же
  if (markup) setSetting('printful_markup', markup);
  if (categoryName !== undefined && source === 'manual') setSetting('printful_category', categoryName || '');
  const k = parseFloat(markup || s.printful_markup || s.default_markup || '2') || 2;
  const catName = categoryName !== undefined ? categoryName : (s.printful_category || null);
  let catId = null;
  if (catName) {
    const c = db.prepare('SELECT id FROM categories WHERE name = ?').get(catName);
    catId = c ? c.id : db.prepare('INSERT INTO categories(name, slug) VALUES(?, ?)').run(catName, uniqueSlug(db, 'categories', catName)).lastInsertRowid;
  }

  // Все товары магазина, в любом статусе (synced, unsynced, out_of_stock…)
  const list = [];
  const seenIds = new Set();
  for (let offset = 0; offset < 5000; offset += 100) {
    const page = await pf('GET', `/store/products?status=all&offset=${offset}&limit=100`);
    if (!page || !page.length) break;
    for (const it of page) if (!seenIds.has(it.id)) { seenIds.add(it.id); list.push(it); }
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

  // Таблица размеров одна на товар каталога; при ошибке остаётся прежняя
  const sizeCache = new Map();
  async function sizeGuide(productId) {
    if (!productId) return null;
    if (!sizeCache.has(productId)) {
      let g = null;
      try { g = require('./sizes').parse(await pf('GET', `/products/${productId}/sizes?unit=cm`)); } catch (e) {
        if (e.status !== 404) console.warn(`Printful: таблица размеров ${productId}: ${e.message}`);
      }
      sizeCache.set(productId, g && JSON.stringify(g));
    }
    return sizeCache.get(productId);
  }

  const bySku = db.prepare('SELECT id FROM products WHERE supplier_id = ? AND supplier_sku = ?');
  let added = 0; let updated = 0; let skipped = 0; const errors = []; const report = [];
  const keepSkus = new Set();

  const DESC = 'Izgatavots speciāli jums pēc pasūtījuma. Augstas kvalitātes druka, ražošana 2–5 darba dienas.';
  const DESC_EN = 'Made just for you after you order. High-quality print, produced in 2–5 business days.';
  const variantLabel = (v, productName) => {
    const parts = [v.color, v.size].filter(Boolean);
    if (parts.length) return parts.join(' / ');
    const n = String(v.name || '');
    return n.startsWith(`${productName} / `) ? n.slice(productName.length + 3) : (n.split(' / ').slice(1).join(' / ') || n);
  };

  for (const item of list) {
    const entry = { name: item.name, id: item.id, variants: 0, status: 'ok', note: '' };
    report.push(entry);
    if (item.is_ignored) { skipped++; entry.status = 'skip'; entry.note = 'товар помечен в Printful как «Ignored»'; continue; }
    let detail;
    try {
      detail = await pf('GET', `/store/products/${item.id}`);
    } catch (e) {
      errors.push(`${item.name}: ${e.message}`); entry.status = 'error'; entry.note = e.message;
      // Ошибка сети — не скрываем уже загруженный товар
      const par = bySku.get(supplier.id, `p${item.id}`);
      keepSkus.add(`p${item.id}`);
      if (par) db.prepare('SELECT supplier_sku FROM products WHERE parent_id = ?').all(par.id).forEach((r) => keepSkus.add(String(r.supplier_sku)));
      continue;
    }
    const sp = detail.sync_product || {};
    const pname = sp.name || item.name;
    // Название в Printful вида «Latviešu nosaukums | English name» задаёт оба языка витрины
    const bar = pname.indexOf(' | ');
    const names = bar > 0 ? { lv: pname.slice(0, bar).trim(), en: pname.slice(bar + 3).trim() } : null;
    const all = detail.sync_variants || [];
    const reasons = { ignored: 0, discontinued: 0, unsynced: 0, noPrice: 0 };
    const variants = all.filter((v) => {
      if (v.is_ignored) { reasons.ignored++; return false; }
      if (v.availability_status === 'discontinued') { reasons.discontinued++; return false; }
      // Без связи с товаром каталога Printful не сможет выполнить заказ
      if (!(v.variant_id || v.product?.variant_id) || v.synced === false) { reasons.unsynced++; return false; }
      return true;
    });

    const rows = [];
    for (const v of variants) {
      const files = v.files || [];
      const preview = (files.find((f) => f.type === 'preview') || {}).preview_url;
      const image = preview || v.product?.image || sp.thumbnail_url || '';
      const cost = await catalogCost(v.variant_id || v.product?.variant_id);
      let price = Math.round(parseFloat(v.retail_price || '0') * 100);
      if (!price || (v.currency && v.currency !== s.currency)) price = cost ? Math.ceil((cost * k) / 100) * 100 - 10 : price;
      if (!price) { reasons.noPrice++; continue; }
      const label = variantLabel(v, pname);
      rows.push({
        sku: String(v.id), label, image, cost, price,
        title: names ? `${names.lv} / ${label}` : (v.name || pname),
        titleEn: names ? `${names.en} / ${label}` : (v.name || pname),
        stock: ['active', 'in_stock'].includes(v.availability_status) || !v.availability_status ? 999 : 0,
      });
    }
    entry.variants = rows.length;
    const why = [];
    if (reasons.ignored) why.push(`${reasons.ignored} вар. «Ignored»`);
    if (reasons.discontinued) why.push(`${reasons.discontinued} вар. сняты с производства`);
    if (reasons.unsynced) why.push(`${reasons.unsynced} вар. не синхронизированы (нет дизайна/товара каталога)`);
    if (reasons.noPrice) why.push(`${reasons.noPrice} вар. без цены`);
    if (!rows.length) {
      skipped++; entry.status = 'skip';
      entry.note = `нет вариантов для продажи${why.length ? ': ' + why.join(', ') : ''}`;
      continue;
    }
    if (why.length) entry.note = `пропущено: ${why.join(', ')}`;

    const parentSku = `p${sp.id || item.id}`;
    keepSkus.add(parentSku);
    rows.forEach((r) => keepSkus.add(r.sku));
    const minPrice = Math.min(...rows.map((r) => r.price));
    const minCost = Math.min(...rows.map((r) => r.cost || 0));
    // У товара, созданного через API, thumbnail_url бывает без имени файла: «https://files.cdn.printful.com/»
    const pImage = /^https?:\/\/[^/]+\/.+/.test(sp.thumbnail_url || '') ? sp.thumbnail_url : rows[0].image;
    const pGallery = [...new Set(rows.map((r) => r.image).filter(Boolean))].slice(0, 6).join('\n');
    const pStock = rows.some((r) => r.stock > 0) ? 999 : 0;
    let parent = bySku.get(supplier.id, parentSku);
    if (parent && !onlyNew) {
      db.prepare('UPDATE products SET price_cents=?, cost_cents=?, image=?, gallery=?, stock=?, active=CASE WHEN pf_hidden=1 THEN 1 ELSE active END, pf_hidden=0, category_id=COALESCE(?, category_id), title_en=COALESCE(title_en, ?) WHERE id=?')
        .run(minPrice, minCost, pImage, pGallery, pStock, catId, pname, parent.id);
      if (names) db.prepare('UPDATE products SET title=?, title_en=? WHERE id=?').run(names.lv, names.en, parent.id);
      updated++; entry.status = entry.note ? 'warn' : 'updated';
    } else if (!parent) {
      const id = db.prepare(`INSERT INTO products(title, title_en, slug, description, description_en, price_cents, cost_cents, image, gallery, category_id, supplier_id, supplier_sku, stock, active)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1)`).run(names ? names.lv : pname, names ? names.en : pname, uniqueSlug(db, 'products', names ? names.lv : pname), DESC, DESC_EN, minPrice, minCost, pImage, pGallery, catId, supplier.id, parentSku, pStock).lastInsertRowid;
      require('./product-presets').apply(id);
      parent = { id };
      added++; entry.status = entry.note ? 'warn' : 'added';
    } else { entry.status = 'kept'; }
    if (rows.length > 1) {
      const guide = await sizeGuide(variants[0].product?.product_id);
      if (guide) db.prepare('UPDATE products SET size_guide = ? WHERE id = ?').run(guide, parent.id);
    }

    for (const r of rows) {
      const ex = bySku.get(supplier.id, r.sku);
      if (ex) {
        if (onlyNew) continue;
        db.prepare('UPDATE products SET variant_label=?, parent_id=?, price_cents=?, cost_cents=?, image=?, stock=?, active=CASE WHEN pf_hidden=1 THEN 1 ELSE active END, pf_hidden=0, category_id=COALESCE(?, category_id), featured=0, title_en=COALESCE(title_en, ?) WHERE id=?')
          .run(r.label, parent.id, r.price, r.cost, r.image, r.stock, catId, r.titleEn, ex.id);
        if (names) db.prepare('UPDATE products SET title=?, title_en=? WHERE id=?').run(r.title, r.titleEn, ex.id);
      } else {
        db.prepare(`INSERT INTO products(title, title_en, slug, description, description_en, price_cents, cost_cents, image, category_id, supplier_id, supplier_sku, stock, active, parent_id, variant_label)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`)
          .run(r.title, r.titleEn, uniqueSlug(db, 'products', r.title), DESC, DESC_EN, r.price, r.cost, r.image, catId, supplier.id, r.sku, r.stock, parent.id, r.label);
      }
    }
  }

  // Товары, которых больше нет в Printful (удалены или все варианты недоступны), скрываем
  let hidden = 0;
  if (!onlyNew) {
    const ours = db.prepare('SELECT id, supplier_sku FROM products WHERE supplier_id = ? AND active = 1').all(supplier.id);
    const hide = db.prepare('UPDATE products SET active = 0, pf_hidden = 1 WHERE id = ?');
    for (const p of ours) if (!keepSkus.has(String(p.supplier_sku))) { hide.run(p.id); hidden++; }
  }

  const result = { at: new Date().toISOString(), source, products: list.length, added, updated, skipped, hidden, errors, report };
  setSetting('printful_last_sync', JSON.stringify(result));
  return result;
}

/** Синхронизация в фоне: не чаще одной одновременно, с отложенным запуском для webhook'ов */
let syncRunning = null;
let syncTimer = null;
function syncSoon(source = 'auto', delayMs = 20000) {
  if (!enabled()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { runSync(source); }, delayMs);
}
async function runSync(source = 'auto') {
  if (!enabled()) return null;
  if (syncRunning) return syncRunning;
  syncRunning = importProducts({ source })
    .then((r) => { console.log(`🔄 Printful (${source}): товаров ${r.products}, новых ${r.added}, обновлено ${r.updated}, скрыто ${r.hidden}, пропущено ${r.skipped}`); return r; })
    .catch((e) => { console.error('Printful sync:', e.message); return null; })
    .finally(() => { syncRunning = null; });
  return syncRunning;
}
function startAutoSync() {
  if (!enabled()) return;
  const hours = Math.max(1, parseFloat(process.env.PRINTFUL_SYNC_HOURS || '6') || 6);
  syncSoon('startup', 5000);
  setInterval(() => runSync('schedule'), hours * 3600 * 1000).unref();
}

/** Товар каталога Printful и место печати для варианта магазина */
async function catalogItem(sku) {
  const res = await pf('GET', `/store/variants/${encodeURIComponent(sku)}`);
  const v = (res && res.sync_variant) || res || {}; // API отдаёт вариант и сам по себе, и внутри sync_variant
  if (!v.variant_id) throw new Error('Printful не вернул товар каталога для этого варианта');
  const file = (v.files || []).find((f) => f.type !== 'preview');
  return { variant_id: Number(v.variant_id), type: (file && file.type) || 'default' };
}
function needHttps() {
  if (!/^https:/.test(String(process.env.BASE_URL || ''))) throw new Error('Для именных товаров нужен BASE_URL с https: Printful забирает файл для печати с сайта');
}

/** Позиция с именем: тот же товар каталога, но со своим файлом для печати вместо файла из магазина Printful */
async function personalItem(i) {
  const personal = require('./personal');
  needHttps();
  personal.printPng(i.personal_tpl, i.personal); // ошибка рисунка должна остановить заказ здесь, а не в Printful
  const { variant_id, type } = await catalogItem(i.supplier_sku);
  return { variant_id, name: i.title, files: personal.printFiles(i.personal_tpl, i.personal, type) };
}

/** Черновик на список имён (src/name-orders.js). Всегда черновик, даже если обычные заказы подтверждаются сами. */
async function createNameDraft({ external_id, sku, tpl, title, names, recipient }) {
  const personal = require('./personal');
  needHttps();
  personal.printPng(tpl, names[0].text); // проверяем, что файл для печати вообще рисуется
  const { variant_id, type } = await catalogItem(sku);
  return pf('POST', '/orders', { external_id, recipient, items: names.map((n) => ({ variant_id, quantity: n.qty, name: `${title}: ${n.text}`, files: personal.printFiles(tpl, n.text, type) })) });
}

/** Создание заказа в Printful для части заказа, относящейся к Printful */
async function createOrder(order, items, { draft = false } = {}) {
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
    items: await Promise.all(items.map(async (i) => ({
      ...(i.personal ? await personalItem(i) : { sync_variant_id: Number(i.supplier_sku) }),
      quantity: i.qty,
      retail_price: (i.price_cents / 100).toFixed(2),
    }))),
    retail_costs: { currency: order.currency, shipping: (order.shipping_cents / 100).toFixed(2) },
  };
  if (body.items.some((i) => !Number.isFinite(i.sync_variant_id ?? i.variant_id))) throw new Error('У товара нет ID варианта Printful (SKU)');
  const res = await pf('POST', `/orders${confirmOrders() && !draft ? '?confirm=1' : ''}`, body);
  return res;
}

/* ---------- Новый товар по образцу и фото к нему ---------- */
const isHttps = (u) => /^https:\/\/[^\s"<>]+$/.test(String(u || ''));

/** Товар магазина Printful (наш SKU «p123») вместе с вариантами */
async function syncProduct(sku) {
  const m = /^p(\d+)$/.exec(String(sku || ''));
  if (!m) throw new Error('Образец должен быть товаром Printful');
  return pf('GET', `/store/products/${m[1]}`);
}

/** Создаёт в магазине Printful такой же товар с другим рисунком: те же размеры, при желании другой цвет и цена.
 *  Расположение рисунка обычное: по размеру области печати. */
async function copyProduct({ sku, name, file, price, color }) {
  if (!String(name || '').trim()) throw new Error('Укажите название');
  if (!isHttps(file)) throw new Error('Нужна ссылка https на файл для печати');
  const src = await syncProduct(sku);
  let variants = src.sync_variants || [];
  if (color) {
    const cat = await pf('GET', `/products/${variants[0].product.product_id}`);
    const inColor = cat.variants.filter((v) => String(v.color).toLowerCase() === String(color).trim().toLowerCase());
    const sizes = [...new Set(variants.map((v) => v.size || (cat.variants.find((c) => c.id === v.variant_id) || {}).size))];
    variants = sizes.map((size) => inColor.find((v) => v.size === size)).filter(Boolean)
      .map((v) => ({ ...variants[Math.max(0, sizes.indexOf(v.size))], variant_id: v.id }));
    if (!variants.length) throw new Error(`Нет цвета «${color}»`);
  }
  const type = (v) => ((v.files || []).find((f) => f.type !== 'preview') || {}).type || 'default';
  return pf('POST', '/store/products', {
    sync_product: { name: String(name).trim() },
    sync_variants: variants.map((v) => ({
      variant_id: v.variant_id,
      retail_price: price ? Number(price).toFixed(2) : v.retail_price,
      files: [{ type: type(v), url: file }],
    })),
  });
}

/** Меняет файл для печати у всех вариантов товара (размеры, цвета и цены остаются) */
async function replaceFile({ sku, file }) {
  if (!isHttps(file)) throw new Error('Нужна ссылка https на файл для печати');
  const { sync_variants: variants } = await syncProduct(sku);
  for (const v of variants) {
    const type = ((v.files || []).find((f) => f.type !== 'preview') || {}).type || 'default';
    await pf('PUT', `/store/variants/${v.id}`, { files: [{ type, url: file }] });
  }
  return { variants: variants.length };
}

/** Стили фото, которые Printful умеет делать для этого товара */
async function mockupOptions(sku) {
  const v = (await syncProduct(sku)).sync_variants[0];
  const info = await pf('GET', `/mockup-generator/printfiles/${v.product.product_id}`);
  const vp = info.variant_printfiles.find((x) => x.variant_id === v.variant_id) || info.variant_printfiles[0];
  const placement = vp.placements.front ? 'front' : Object.keys(vp.placements)[0];
  const area = info.printfiles.find((x) => x.printfile_id === vp.placements[placement]);
  return { product: v.product.product_id, variant: v.variant_id, placement, area, groups: info.option_groups, options: info.options };
}

/** Заказ фото: возвращает ключ задачи. width и height — размер файла печати, чтобы вписать его в область */
async function mockupTask({ sku, file, width, height, groups, options }) {
  if (!isHttps(file)) throw new Error('Нужна ссылка https на файл для печати');
  const o = await mockupOptions(sku);
  // Постеры: Printful описывает область лёжа, но печатает файл так, как он стоит
  const turn = o.area.can_rotate && (width > height) !== (o.area.width > o.area.height);
  const [W, H] = turn ? [o.area.height, o.area.width] : [o.area.width, o.area.height];
  const k = Math.min(W / width, H / height);
  const w = Math.round(width * k); const h = Math.round(height * k);
  return pf('POST', `/mockup-generator/create-task/${o.product}`, {
    variant_ids: [o.variant], format: 'jpg', width: 1200,
    ...(groups && groups.length ? { option_groups: groups } : {}), ...(options && options.length ? { options } : {}),
    files: [{ placement: o.placement, image_url: file, position: { area_width: W, area_height: H, width: w, height: h, top: Math.round((H - h) / 2), left: Math.round((W - w) / 2) } }],
  });
}
const mockupResult = (key) => pf('GET', `/mockup-generator/task?task_key=${encodeURIComponent(key)}`);

async function confirmOrder(printfulOrderId) {
  return pf('POST', `/orders/${encodeURIComponent(printfulOrderId)}/confirm`);
}

async function getOrder(idOrExternal) {
  return pf('GET', `/orders/${encodeURIComponent(idOrExternal)}`);
}

async function registerWebhook(baseUrl) {
  const url = `${baseUrl.replace(/\/$/, '')}/printful/webhook?token=${webhookToken()}`;
  const orderTypes = ['package_shipped', 'order_failed', 'order_canceled', 'order_put_hold', 'order_updated'];
  try {
    await pf('POST', '/webhooks', { url, types: [...orderTypes, 'product_synced', 'product_updated', 'product_deleted'] });
  } catch (e) {
    console.warn('Printful не принял события товаров, подключаю только заказы:', e.message);
    await pf('POST', '/webhooks', { url, types: orderTypes });
  }
  return url;
}

async function webhookInfo() {
  try { return await pf('GET', '/webhooks'); } catch { return null; }
}

module.exports = { copyProduct, replaceFile, syncProduct, mockupOptions, mockupTask, mockupResult, enabled, confirmOrders, pf, ensureSupplier, storeInfo, importProducts, runSync, syncSoon, startAutoSync, createOrder, createNameDraft, confirmOrder, getOrder, registerWebhook, webhookInfo, webhookToken };
