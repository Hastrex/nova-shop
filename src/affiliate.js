/**
 * Партнёрские (affiliate) товары: витрина /mode, покупка — на сайте партнёра (например, ABOUT YOU).
 * Мы не продаём эти товары сами: корзины, оплаты и доставки нет, кнопка ведёт по партнёрской ссылке,
 * а комиссию платит партнёрская сеть.
 *
 * Переменные окружения (Tradedoubler, https://dev.tradedoubler.com/products/publisher):
 *   TRADEDOUBLER_TOKEN       — токен PRODUCTS (кабинет Tradedoubler → Account → Manage tokens)
 *   TRADEDOUBLER_FEED_ID     — номер фида программы (fid); можно несколько через запятую
 *   AFFILIATE_SYNC_HOURS     — как часто обновлять (по умолчанию 24; лимит сети — 3 загрузки в сутки)
 */
const { db, settings, setSetting } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS affiliate_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL DEFAULT 'manual',   -- manual | tradedoubler
  ext_id TEXT NOT NULL,
  title TEXT NOT NULL,
  brand TEXT,
  category TEXT,
  description TEXT,
  price_cents INTEGER NOT NULL DEFAULT 0,
  old_price_cents INTEGER,
  currency TEXT NOT NULL DEFAULT 'EUR',
  image TEXT,
  url TEXT NOT NULL,
  in_stock INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  clicks INTEGER NOT NULL DEFAULT 0,
  seen_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(source, ext_id)
);
CREATE INDEX IF NOT EXISTS idx_aff_active ON affiliate_products(active, in_stock);
`);

const TD_API = (process.env.TRADEDOUBLER_API_URL || 'https://api.tradedoubler.com/1.0').replace(/\/$/, '');
const feedIds = () => String(process.env.TRADEDOUBLER_FEED_ID || '').split(',').map((x) => x.trim()).filter((x) => /^\d+$/.test(x));
const tdEnabled = () => !!process.env.TRADEDOUBLER_TOKEN && feedIds().length > 0;

const isHttps = (u) => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
const httpsOrNull = (u) => (u && isHttps(String(u).replace(/^http:/, 'https:')) ? String(u).replace(/^http:/, 'https:') : null);
const cents = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0; };
const clip = (v, n) => String(v ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** Витрина включена в Настройках (раздел виден покупателям) */
const isOn = () => settings().aff_enabled === '1';
const count = () => db.prepare('SELECT COUNT(*) c FROM affiliate_products WHERE active = 1 AND in_stock = 1').get().c;

// Пока товаров мало, раздел открывается по прямой ссылке, но в меню и карту сайта не попадает
const MENU_MIN = 10;
const inMenu = () => isOn() && count() >= MENU_MIN;

/** Один товар фида Tradedoubler → строка таблицы (поля из документации Products API; лишнее игнорируем) */
function fromTradedoubler(p) {
  const offer = (p.offers || [])[0] || {};
  const hist = (offer.priceHistory || []).slice().sort((a, b) => (b.date || 0) - (a.date || 0));
  const fields = Object.fromEntries((p.fields || []).map((f) => [String(f.name || '').toLowerCase(), f.value]));
  const price = cents(hist[0]?.price?.value ?? p.price?.value ?? p.price);
  const old = cents(fields.previousprice || fields.oldprice || fields.originalprice || fields.old_price || fields.price_old);
  const url = httpsOrNull(offer.productUrl || p.productUrl);
  const extId = String(offer.sourceProductId || offer.id || p.identifiers?.sku || p.id || '').slice(0, 120);
  if (!url || !extId || !p.name || !price) return null;
  const avail = String(offer.availability || '').toLowerCase();
  return {
    ext_id: extId,
    title: clip(p.name, 200),
    brand: clip(p.brand || fields.brand, 80) || null,
    category: clip((p.categories || [])[0]?.name, 80) || null,
    description: clip(p.description, 1000) || null,
    price_cents: price,
    old_price_cents: old > price ? old : null,
    currency: String(hist[0]?.price?.currency || 'EUR').slice(0, 3).toUpperCase(),
    image: httpsOrNull(p.productImage?.url),
    url,
    in_stock: /out.?of|unavail|not.?avail|sold.?out|^0$/.test(avail) ? 0 : 1,
  };
}

const upsert = db.prepare(`INSERT INTO affiliate_products(source, ext_id, title, brand, category, description, price_cents, old_price_cents, currency, image, url, in_stock, seen_at, updated_at)
  VALUES(@source, @ext_id, @title, @brand, @category, @description, @price_cents, @old_price_cents, @currency, @image, @url, @in_stock, datetime('now'), datetime('now'))
  ON CONFLICT(source, ext_id) DO UPDATE SET title = excluded.title, brand = excluded.brand, category = excluded.category, description = excluded.description,
    price_cents = excluded.price_cents, old_price_cents = excluded.old_price_cents, currency = excluded.currency, image = excluded.image, url = excluded.url,
    in_stock = excluded.in_stock, seen_at = excluded.seen_at, updated_at = excluded.updated_at`);

async function fetchFeed(fid) {
  const url = `${TD_API}/productsUnlimited.json;fid=${fid}?token=${encodeURIComponent(process.env.TRADEDOUBLER_TOKEN.trim())}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 120000);
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
    if (r.status === 429) throw new Error('Tradedoubler: лимит загрузок фида (3 в сутки) исчерпан, попробуйте завтра');
    if (!r.ok) throw new Error(`Tradedoubler: HTTP ${r.status} для фида ${fid}`);
    const json = await r.json();
    return Array.isArray(json) ? json : (json.products || []);
  } finally { clearTimeout(t); }
}

/** Загрузка всех фидов. Товары, которых больше нет в фиде, скрываются (не удаляются). */
async function syncTradedoubler(source = 'manual') {
  if (!tdEnabled()) throw new Error('Не заданы TRADEDOUBLER_TOKEN и TRADEDOUBLER_FEED_ID');
  const started = new Date().toISOString().replace('T', ' ').slice(0, 19);
  let added = 0; let updated = 0; let skipped = 0;
  for (const fid of feedIds()) {
    const products = await fetchFeed(fid);
    const exists = db.prepare("SELECT 1 FROM affiliate_products WHERE source = 'tradedoubler' AND ext_id = ?");
    db.transaction(() => {
      for (const p of products) {
        const row = fromTradedoubler(p);
        if (!row) { skipped++; continue; }
        if (exists.get(row.ext_id)) updated++; else added++;
        upsert.run({ source: 'tradedoubler', ...row });
      }
    })();
  }
  const hidden = db.prepare("UPDATE affiliate_products SET in_stock = 0 WHERE source = 'tradedoubler' AND (seen_at IS NULL OR seen_at < ?)").run(started).changes;
  const result = { at: new Date().toISOString(), source, added, updated, skipped, hidden };
  setSetting('aff_last_sync', JSON.stringify(result));
  return result;
}

/** Товар вручную (по партнёрской ссылке из кабинета сети) */
function saveManual(id, b) {
  const row = {
    title: clip(b.title, 200),
    brand: clip(b.brand, 80) || null,
    category: clip(b.category, 80) || null,
    description: clip(b.description, 1000) || null,
    price_cents: cents(b.price),
    old_price_cents: cents(b.old_price) || null,
    currency: 'EUR',
    image: httpsOrNull(String(b.image || '').trim()),
    url: httpsOrNull(String(b.url || '').trim()),
    in_stock: 1,
  };
  if (!row.title || !row.url || !row.price_cents) throw new Error('Нужны название, цена и партнёрская ссылка (https://…)');
  if (row.old_price_cents && row.old_price_cents <= row.price_cents) row.old_price_cents = null;
  if (id) {
    db.prepare(`UPDATE affiliate_products SET title=@title, brand=@brand, category=@category, description=@description, price_cents=@price_cents,
      old_price_cents=@old_price_cents, image=@image, url=@url, updated_at=datetime('now') WHERE id=@id`).run({ ...row, id });
    return id;
  }
  return upsert.run({ source: 'manual', ext_id: `m${Date.now().toString(36)}`, ...row }).lastInsertRowid;
}

let timer = null;
function startAutoSync() {
  if (!tdEnabled() || timer) return;
  const hours = Math.max(8, parseFloat(process.env.AFFILIATE_SYNC_HOURS || '24') || 24);
  const run = () => syncTradedoubler('schedule').catch((e) => console.warn('Affiliate sync:', e.message));
  // Первая загрузка — только если данных ещё нет или они старше интервала (бережём лимит 3 загрузки в сутки)
  let last = null; try { last = JSON.parse(settings().aff_last_sync || 'null'); } catch { /* нет */ }
  if (!last || Date.now() - Date.parse(last.at) > hours * 3600 * 1000) setTimeout(run, 15000).unref();
  timer = setInterval(run, hours * 3600 * 1000);
  timer.unref();
}

module.exports = { isOn, inMenu, MENU_MIN, count, tdEnabled, feedIds, syncTradedoubler, saveManual, startAutoSync, fromTradedoubler, isHttps };
