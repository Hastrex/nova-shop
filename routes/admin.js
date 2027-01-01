const express = require('express');
const { db, settings, setSetting } = require('../src/db');
const { requireAdmin } = require('../src/auth');
const { uniqueSlug, toCents, parseCSV, isSafeUrl, STATUS_LABELS } = require('../src/util');
const { forwardOrder, notifyCustomer, markPaid, syncPrintful } = require('../src/dropship');
const printful = require('../src/printful');
const { orderProfit, unitProfit } = require('../src/profit');
const { stripe } = require('../src/payments');
const { mailEnabled } = require('../src/mailer');

const router = express.Router();
router.use(requireAdmin);
router.use((req, res, next) => {
  res.locals.flash = req.query.ok ? 'Сохранено' : /^\d+$/.test(req.query.draft || '') ? `Черновик №${req.query.draft} создан в Printful. Посмотрите его там и удалите.` : req.query.test ? 'Тестовое письмо отправлено — проверьте почту' : req.query.scheduled ? 'Рассылка запланирована, её видно в истории ниже' : req.query.cancelled ? 'Запланированная рассылка отменена' : req.query.started ? `Рассылка запущена: ${parseInt(req.query.started, 10) || 0} писем. Обновите страницу, чтобы увидеть прогресс.` : (req.query.err || null);
  res.locals.flashErr = !!req.query.err;
  res.locals.unreadMessages = db.prepare('SELECT COUNT(*) c FROM contact_messages WHERE is_read = 0').get().c;
  res.locals.newWithdrawals = db.prepare("SELECT COUNT(*) c FROM withdrawals WHERE status = 'new'").get().c;
  res.locals.pendingReviews = db.prepare("SELECT COUNT(*) c FROM reviews WHERE status = 'pending'").get().c;
  next();
});
const back = (res, url, err) => res.redirect(err ? `${url}${url.includes('?') ? '&' : '?'}err=${encodeURIComponent(err)}` : `${url}${url.includes('?') ? '&' : '?'}ok=1`);

/* ---------- Дашборд ---------- */
router.get('/', (req, res) => {
  const paidStatuses = "('paid','processing','shipped','delivered')";
  const stats = db.prepare(`SELECT
      COALESCE(SUM(total_cents),0) AS revenue,
      COUNT(*) AS orders
    FROM orders WHERE status IN ${paidStatuses}`).get();
  stats.profit = db.prepare(`SELECT * FROM orders WHERE status IN ${paidStatuses}`).all().reduce((a, o) => a + orderProfit(o).profit, 0);
  const month = db.prepare(`SELECT COALESCE(SUM(total_cents),0) AS revenue, COUNT(*) AS orders FROM orders WHERE status IN ${paidStatuses} AND created_at >= datetime('now','-30 days')`).get();
  const users = db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'customer'").get().c;
  const products = db.prepare('SELECT COUNT(*) c FROM products WHERE active = 1 AND parent_id IS NULL').get().c;
  const toForward = db.prepare("SELECT COUNT(*) c FROM supplier_orders WHERE status IN ('manual','failed','queued')").get().c;
  const daily = db.prepare(`SELECT date(created_at) d, SUM(total_cents) v FROM orders WHERE status IN ${paidStatuses} AND created_at >= datetime('now','-13 days') GROUP BY d`).all();
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    days.push({ d, v: (daily.find((x) => x.d === d) || {}).v || 0 });
  }
  const recent = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 8').all();
  const top = db.prepare(`SELECT oi.title, SUM(oi.qty) q, SUM(oi.qty*oi.price_cents) v FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status IN ${paidStatuses} GROUP BY oi.title ORDER BY q DESC LIMIT 5`).all();
  const lowStock = db.prepare('SELECT id, title, stock FROM products WHERE active = 1 AND stock < 10 ORDER BY stock LIMIT 5').all();
  res.render('admin/dashboard', {
    title: 'Обзор', stats, month, users, products, toForward, days, recent, top, lowStock,
    checks: launchChecks(req),
  });
});

// Готовность к запуску: что ещё не настроено (показывается на «Обзоре»)
// Активные карточки (не варианты) без поставщика или без состава ткани — GPSR / Regula 1007/2011
function gpsrMissing() {
  return db.prepare("SELECT COUNT(*) n FROM products WHERE active = 1 AND parent_id IS NULL AND (supplier_id IS NULL OR COALESCE(composition, '') = '')").get().n;
}
function launchChecks(req) {
  const s = settings();
  const placeholder = (v) => !v || /example\.com|Jūsu uzņēmums|40000000000/.test(v);
  const me = db.prepare('SELECT totp_enabled FROM users WHERE id = ?').get(req.user.id) || {};
  const base = process.env.BASE_URL || '';
  return [
    [!placeholder(s.company_info) && !!s.company_name, 'Реквизиты компании', 'Название, рег. номер и адрес — в Настройках', '/admin/settings'],
    [!placeholder(s.support_email), 'Email поддержки', 'Сейчас заглушка — укажите настоящий в Настройках', '/admin/settings'],
    [!!s.return_address, 'Адрес для возврата', 'Покупатели увидят его на странице возврата', '/admin/settings'],
    [mailEnabled(), 'Почта (SMTP)', 'письма клиентам, поставщикам и вам'],
    [!!stripe, 'Оплата Stripe', 'STRIPE_SECRET_KEY — без него заказы оплачиваются вручную'],
    [!stripe || !!process.env.STRIPE_WEBHOOK_SECRET, 'Stripe webhook', 'STRIPE_WEBHOOK_SECRET — подтверждение оплаты'],
    [printful.enabled(), 'Printful', 'PRINTFUL_API_KEY — товары и заказы Printful'],
    [!!me.totp_enabled, 'Вход с кодом (2FA)', 'Включите в разделе Безопасность', '/admin/security'],
    [require('../src/backup').enabled(), 'Резервные копии', 'BACKUP_S3_* — копии базы раз в сутки', '/admin/security'],
    [!!process.env.SENTRY_DSN, 'Сбор ошибок (Sentry)', 'SENTRY_DSN'],
    [!!process.env.JWT_SECRET, 'Секретный ключ', 'JWT_SECRET'],
    [/^https:\/\//.test(base) && !/onrender\.com/.test(base), 'Свой домен', 'BASE_URL, например https://topbaltic.eu'],
    [!gpsrMissing(), 'Данные о безопасности товаров (GPSR)', gpsrMissing() ? `${gpsrMissing()} товар(ов) без поставщика или без состава ткани` : 'производитель, контакт в ЕС, состав', '/admin/products'],
  ].map(([ok, title, hint, href]) => ({ ok: !!ok, title, hint, href }));
}

/* ---------- Товары ---------- */
router.get('/products', (req, res) => {
  const q = String(req.query.q || '').trim();
  const products = db.prepare(`SELECT p.*, c.name cat_name, s.name sup_name, s.method sup_method,
      (SELECT COUNT(*) FROM products v WHERE v.parent_id = p.id) AS variant_count
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN suppliers s ON s.id = p.supplier_id
    WHERE (? = '' OR p.title LIKE ? OR p.supplier_sku LIKE ?)
    ORDER BY COALESCE(p.parent_id, p.id) DESC, p.parent_id IS NOT NULL, p.id`).all(q, `%${q}%`, `%${q}%`);
  res.render('admin/products', { title: 'Товары', products, q, unitProfit });
});

// Цена «от» и наличие карточки пересчитываются по её вариантам
function refreshParent(parentId) {
  if (!parentId) return;
  const agg = db.prepare('SELECT MIN(price_cents) mp, MIN(cost_cents) mc, MAX(stock) ms, COUNT(*) n FROM products WHERE parent_id = ? AND active = 1').get(parentId);
  if (agg && agg.n) db.prepare('UPDATE products SET price_cents = ?, cost_cents = ?, stock = ? WHERE id = ?').run(agg.mp, agg.mc || 0, agg.ms, parentId);
}

const formLists = (selfId) => ({
  TEMPLATES: require('../src/personal').TEMPLATES,
  parents: db.prepare('SELECT id, title FROM products WHERE parent_id IS NULL AND id IS NOT ? ORDER BY title').all(selfId || null),
  cats: db.prepare('SELECT * FROM categories ORDER BY sort, name').all(),
  sups: db.prepare('SELECT * FROM suppliers ORDER BY name').all(),
});

router.get('/products/new', (req, res) => {
  res.render('admin/product-form', { title: 'Новый товар', unit: null, p: { active: 1, stock: 100, parent_id: Number(req.query.parent) || null }, variants: [], ...formLists() });
});

router.get('/products/:id', (req, res, next) => {
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!p) return next();
  const variants = db.prepare('SELECT id, title, variant_label, price_cents, stock, active FROM products WHERE parent_id = ? ORDER BY id').all(p.id);
  let share = null;
  if (!p.parent_id) {
    const base = (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    const url = (src, lang) => `${base}/product/${p.slug}?${lang ? `lang=${lang}&` : ''}utm_source=${src}&utm_medium=social`;
    const text = p.title;
    const enc = encodeURIComponent;
    const img = p.image && /^https?:/.test(p.image) ? p.image : p.image ? base + p.image : '';
    share = {
      links: [
        ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${enc(url('facebook'))}`],
        ['WhatsApp', `https://wa.me/?text=${enc(`${text} ${url('whatsapp')}`)}`],
        ['Telegram', `https://t.me/share/url?url=${enc(url('telegram'))}&text=${enc(text)}`],
        ['X', `https://twitter.com/intent/tweet?url=${enc(url('x'))}&text=${enc(text)}`],
        ['Pinterest', `https://pinterest.com/pin/create/button/?url=${enc(url('pinterest'))}&media=${enc(img)}&description=${enc(text)}`],
        ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url('linkedin'))}`],
      ],
      copy: [['LV', url('instagram')], ['EN', url('instagram', 'en')], ['RU', url('instagram', 'ru')]],
    };
  }
  res.render('admin/product-form', { title: p.title, p, variants, share, unit: p.price_cents && p.cost_cents ? unitProfit(p, (db.prepare('SELECT method FROM suppliers WHERE id = ?').get(p.supplier_id) || {}).method) : null, ...formLists(p.id) });
});

// Русские поля карточки: пустое значение хранится как NULL, тогда витрина показывает латышский текст
function saveRu(b, id) {
  const fields = ['title_ru', 'description_ru', 'composition_ru', 'safety_info_ru', 'photos', 'personal'];
  if (!require('../src/personal').template(b.personal)) b.personal = '';
  b.photos = String(b.photos || '').split(/\s+/).filter((u) => /^\/img\/[\w./-]+$/.test(u) || (u && isSafeUrl(u))).join('\n');
  db.prepare(`UPDATE products SET ${fields.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`)
    .run(...fields.map((f) => String(b[f] || '').trim() || null), id);
}

router.post('/products/:id/save', (req, res) => {
  const id = req.params.id === 'new' ? null : Number(req.params.id);
  const b = req.body;
  const title = String(b.title || '').trim();
  if (!title) return back(res, `/admin/products/${id || 'new'}`, 'Название обязательно');
  const s = settings();
  const cost = toCents(b.cost);
  let price = toCents(b.price);
  if (!price && cost) price = Math.ceil((cost * parseFloat(s.default_markup || '2')) / 100) * 100 - 10; // цена «…,90»
  if (!price) return back(res, `/admin/products/${id || 'new'}`, 'Укажите цену или закупочную цену');
  const image = String(b.image || '').trim();
  if (!isSafeUrl(image) || !isSafeUrl(String(b.supplier_url || '').trim())) return back(res, `/admin/products/${id || 'new'}`, 'Ссылки должны начинаться с http(s)://');
  const vals = [
    title, String(b.description || ''), price, toCents(b.compare_at) || null, cost, image,
    String(b.gallery || '').split(/\s+/).filter(isSafeUrl).join('\n'),
    Number(b.category_id) || null, Number(b.supplier_id) || null, String(b.supplier_sku || '').trim(), String(b.supplier_url || '').trim(),
    parseInt(b.stock, 10) || 0, b.featured ? 1 : 0, b.active ? 1 : 0,
    (Number(b.parent_id) && Number(b.parent_id) !== id) ? Number(b.parent_id) : null, String(b.variant_label || '').trim() || null,
    String(b.title_en || '').trim() || null, String(b.description_en || '').trim() || null,
    ...['composition', 'composition_en', 'safety_info', 'safety_info_en'].map((k) => String(b[k] || '').trim().slice(0, 2000) || null),
  ];
  const oldParent = id ? (db.prepare('SELECT parent_id FROM products WHERE id = ?').get(id) || {}).parent_id : null;
  if (id) {
    const slug = uniqueSlug(db, 'products', b.slug || title, id);
    db.prepare(`UPDATE products SET title=?, description=?, price_cents=?, compare_at_cents=?, cost_cents=?, image=?, gallery=?, category_id=?, supplier_id=?, supplier_sku=?, supplier_url=?, stock=?, featured=?, active=?, parent_id=?, variant_label=?, title_en=?, description_en=?, composition=?, composition_en=?, safety_info=?, safety_info_en=?, slug=? WHERE id=?`).run(...vals, slug, id);
    saveRu(b, id);
    refreshParent(vals[14]); if (oldParent !== vals[14]) refreshParent(oldParent);
    return back(res, `/admin/products/${id}`);
  }
  const slug = uniqueSlug(db, 'products', title);
  const nid = db.prepare(`INSERT INTO products(title, description, price_cents, compare_at_cents, cost_cents, image, gallery, category_id, supplier_id, supplier_sku, supplier_url, stock, featured, active, parent_id, variant_label, title_en, description_en, composition, composition_en, safety_info, safety_info_en, slug) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...vals, slug).lastInsertRowid;
  saveRu(b, nid);
  refreshParent(vals[14]);
  back(res, `/admin/products/${nid}`);
});

router.post('/products/:id/delete', (req, res) => {
  const pr = db.prepare('SELECT parent_id FROM products WHERE id = ?').get(req.params.id);
  db.prepare('DELETE FROM products WHERE id = ? OR parent_id = ?').run(req.params.id, req.params.id);
  if (pr) refreshParent(pr.parent_id);
  back(res, '/admin/products');
});

// Бесплатный черновик в Printful: увидеть именной товар так, как его получит производство. Не подтверждается и не оплачивается.
router.post('/products/:id/personal-draft', async (req, res) => {
  const url = `/admin/products/${Number(req.params.id)}`;
  try {
    const p = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    const v = p && (db.prepare('SELECT * FROM products WHERE parent_id = ? AND active = 1 ORDER BY id LIMIT 1').get(p.id) || p);
    const tpl = String(req.body.tpl || (p && p.personal) || ''); // шаблон можно проверить до включения на сайте
    const r = require('../src/personal').check(tpl, req.body.text);
    if (r.error) return back(res, url, r.error);
    const s = settings();
    const o = await printful.createOrder(
      { number: `TEST-${Date.now()}`, name: `${s.store_name} TEST`, address: 'Ojāra Vācieša iela 6B', city: 'Rīga', zip: 'LV-1004', country_code: 'LV', email: s.support_email, currency: s.currency, shipping_cents: 0 },
      [{ ...v, qty: 1, personal: r.text, personal_tpl: tpl }], { draft: true });
    res.redirect(`${url}?draft=${o.id}`);
  } catch (e) { back(res, url, e.message); }
});

router.post('/products/bulk-markup', (req, res) => {
  const k = parseFloat(String(req.body.markup || '').replace(',', '.'));
  if (!(k > 1 && k < 20)) return back(res, '/admin/products', 'Коэффициент наценки должен быть от 1 до 20');
  db.prepare('UPDATE products SET price_cents = MAX(CAST(cost_cents * ? / 100.0 + 0.999 AS INTEGER) * 100 - 10, cost_cents) WHERE cost_cents > 0').run(k);
  setSetting('default_markup', k);
  for (const { parent_id: pid } of db.prepare('SELECT DISTINCT parent_id FROM products WHERE parent_id IS NOT NULL').all()) refreshParent(pid);
  back(res, '/admin/products');
});

/* ---------- Импорт CSV ---------- */
router.get('/import', (req, res) => res.render('admin/import', { title: 'Импорт товаров', result: null, ...formLists() }));

router.post('/import', (req, res) => {
  const rows = parseCSV(req.body.csv);
  const markup = parseFloat(String(req.body.markup || settings().default_markup).replace(',', '.')) || 2;
  const supplierId = Number(req.body.supplier_id) || null;
  let added = 0; let updated = 0; const errors = [];
  const catBySlug = db.prepare('SELECT id FROM categories WHERE slug = ? OR name = ?');
  const bySku = db.prepare('SELECT id FROM products WHERE supplier_sku = ? AND supplier_id IS ?');
  db.transaction(() => {
    rows.forEach((r, idx) => {
      const title = r.title || r.name || r['название'];
      const cost = toCents(r.cost || r['закупка'] || r.supplier_price);
      if (!title) { errors.push(`Строка ${idx + 2}: нет названия`); return; }
      let price = toCents(r.price || r['цена']);
      if (!price && cost) price = Math.max(Math.ceil((cost * markup) / 100) * 100 - 10, cost);
      if (!price) { errors.push(`Строка ${idx + 2}: нет цены`); return; }
      const catName = r.category || r['категория'];
      let catId = null;
      if (catName) {
        const c = catBySlug.get(catName, catName);
        catId = c ? c.id : db.prepare('INSERT INTO categories(name, slug) VALUES(?, ?)').run(catName, uniqueSlug(db, 'categories', catName)).lastInsertRowid;
      }
      const image = (r.image || r.image_url || r['фото'] || '').trim();
      const sku = r.sku || r.supplier_sku || r['артикул'] || '';
      const existing = sku ? bySku.get(sku, supplierId) : null;
      if (existing) {
        db.prepare('UPDATE products SET title=?, description=COALESCE(NULLIF(?, \'\'), description), price_cents=?, cost_cents=?, image=COALESCE(NULLIF(?, \'\'), image), stock=?, category_id=COALESCE(?, category_id) WHERE id=?')
          .run(title, r.description || '', price, cost, isSafeUrl(image) ? image : '', parseInt(r.stock, 10) || 100, catId, existing.id);
        updated++;
      } else {
        db.prepare('INSERT INTO products(title, slug, description, price_cents, compare_at_cents, cost_cents, image, category_id, supplier_id, supplier_sku, supplier_url, stock) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(title, uniqueSlug(db, 'products', title), r.description || '', price, toCents(r.compare_at) || null, cost, isSafeUrl(image) ? image : '', catId, supplierId, sku, isSafeUrl(r.url) ? (r.url || '') : '', parseInt(r.stock, 10) || 100);
        added++;
      }
    });
  })();
  res.render('admin/import', { title: 'Импорт товаров', result: { added, updated, errors, total: rows.length }, ...formLists() });
});

/* ---------- Категории ---------- */
router.get('/categories', (req, res) => {
  const cats = db.prepare('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) cnt FROM categories c ORDER BY sort, name').all();
  res.render('admin/categories', { title: 'Категории', cats });
});
router.post('/categories', (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return back(res, '/admin/categories', 'Введите название');
  db.prepare('INSERT INTO categories(name, name_en, name_ru, slug, sort) VALUES(?, ?, ?, ?, ?)').run(name, String(req.body.name_en || '').trim() || null, String(req.body.name_ru || '').trim() || null, uniqueSlug(db, 'categories', name), parseInt(req.body.sort, 10) || 0);
  back(res, '/admin/categories');
});
router.post('/categories/:id/update', (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return back(res, '/admin/categories', 'Введите название');
  db.prepare('UPDATE categories SET name = ?, name_en = ?, name_ru = ?, sort = ? WHERE id = ?').run(name, String(req.body.name_en || '').trim() || null, String(req.body.name_ru || '').trim() || null, parseInt(req.body.sort, 10) || 0, req.params.id);
  back(res, '/admin/categories');
});
router.post('/categories/:id/delete', (req, res) => {
  db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  back(res, '/admin/categories');
});

/* ---------- Заказы ---------- */
router.get('/orders', (req, res) => {
  const status = String(req.query.status || '');
  const q = String(req.query.q || '').trim();
  const orders = db.prepare(`SELECT * FROM orders WHERE (? = '' OR status = ?) AND (? = '' OR number LIKE ? OR email LIKE ? OR name LIKE ?) ORDER BY id DESC LIMIT 500`)
    .all(status, status, q, `%${q}%`, `%${q}%`, `%${q}%`);
  res.render('admin/orders', { title: 'Заказы', orders: orders.map((o) => ({ ...o, calc: orderProfit(o) })), status, q });
});

router.get('/orders/:id/invoice.pdf', (req, res, next) => {
  const inv = require('../src/invoice');
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(req.params.id));
  if (!order) return next();
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  res.type('application/pdf').set('Content-Disposition', `inline; filename="rekins-${order.number}.pdf"`).set('Cache-Control', 'private, no-store');
  inv.renderInvoice(order, items, order.lang === 'en' ? 'en' : 'lv', res);
});
router.get('/orders/:id', (req, res, next) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return next();
  const items = db.prepare('SELECT oi.*, s.name sup_name FROM order_items oi LEFT JOIN suppliers s ON s.id = oi.supplier_id WHERE order_id = ?').all(order.id);
  const sos = db.prepare('SELECT so.*, s.name sup_name, s.method FROM supplier_orders so LEFT JOIN suppliers s ON s.id = so.supplier_id WHERE order_id = ? ORDER BY so.id').all(order.id);
  const withdrawals = db.prepare('SELECT * FROM withdrawals WHERE order_id = ? ORDER BY id').all(order.id);
  res.render('admin/order', { title: `Заказ ${order.number}`, order, calc: orderProfit(order), items, sos, withdrawals });
});

router.post('/orders/:id/update', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    if (!order) return next();
    const status = STATUS_LABELS[req.body.status] ? req.body.status : order.status;
    const tracking = String(req.body.tracking_number || '').trim();
    const trackingUrl = String(req.body.tracking_url || '').trim();
    if (!isSafeUrl(trackingUrl)) return back(res, `/admin/orders/${id}`, 'Некорректная ссылка отслеживания');
    if (order.status === 'pending' && status === 'paid') {
      await markPaid(id, 'manual');
    }
    const finalStatus = order.status === 'pending' && status === 'paid' ? db.prepare('SELECT status FROM orders WHERE id = ?').get(id).status : status;
    db.prepare("UPDATE orders SET status=?, tracking_number=?, tracking_url=?, notes=?, updated_at=datetime('now') WHERE id=?")
      .run(finalStatus, tracking || null, trackingUrl || null, String(req.body.notes || ''), id);
    if (finalStatus !== order.status && req.body.notify && !(order.status === 'pending' && status === 'paid')) await notifyCustomer(id);
    back(res, `/admin/orders/${id}`);
  } catch (e) { next(e); }
});

router.post('/orders/:id/forward', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (req.body.retry_id) db.prepare("DELETE FROM supplier_orders WHERE id = ? AND order_id = ? AND status IN ('failed','manual','queued')").run(req.body.retry_id, id);
    await forwardOrder(id);
    back(res, `/admin/orders/${id}`);
  } catch (e) { next(e); }
});

router.post('/supplier-orders/:id', (req, res) => {
  const so = db.prepare('SELECT * FROM supplier_orders WHERE id = ?').get(req.params.id);
  if (!so) return res.redirect('/admin/orders');
  const st = ['queued', 'sent', 'failed', 'manual', 'shipped'].includes(req.body.status) ? req.body.status : so.status;
  db.prepare("UPDATE supplier_orders SET status=?, tracking_number=?, updated_at=datetime('now') WHERE id=?").run(st, String(req.body.tracking_number || '').trim() || null, so.id);
  back(res, `/admin/orders/${so.order_id}`);
});

/* ---------- Printful ---------- */
const baseUrlOf = (req) => process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;

router.get('/printful', async (req, res) => {
  const on = printful.enabled();
  let store = null; let hooks = null; let error = null;
  if (on) {
    try { store = await printful.storeInfo(); } catch (e) { error = e.message; }
    if (!error) hooks = await printful.webhookInfo();
  }
  const sup = on ? printful.ensureSupplier() : db.prepare("SELECT * FROM suppliers WHERE method = 'printful'").get();
  const count = sup ? db.prepare('SELECT COUNT(*) c FROM products WHERE supplier_id = ? AND parent_id IS NULL').get(sup.id).c : 0;
  const expectedHook = `${baseUrlOf(req)}/printful/webhook`;
  const hookOk = !!(hooks && hooks.url && hooks.url.startsWith(expectedHook));
  const cats = db.prepare('SELECT * FROM categories ORDER BY sort, name').all();
  res.render('admin/printful', {
    title: 'Printful', on, store, hooks, hookOk, error, count, cats,
    confirm: printful.confirmOrders(), justDone: !!req.query.done, syncHours: Math.max(1, parseFloat(process.env.PRINTFUL_SYNC_HOURS || '6') || 6),
    result: (() => { try { return JSON.parse(settings().printful_last_sync || 'null'); } catch { return null; } })(),
  });
});

router.post('/printful/import', async (req, res) => {
  try {
    await printful.importProducts({ markup: req.body.markup, categoryName: String(req.body.category || '').trim() || null, onlyNew: !!req.body.only_new, source: 'manual' });
    res.redirect('/admin/printful?done=1');
  } catch (e) { back(res, '/admin/printful', e.message); }
});

// Новый товар по образцу: ответ JSON, после создания товар приходит на сайт обычной синхронизацией
const parentSku = (id) => { const p = db.prepare("SELECT p.supplier_sku FROM products p JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = ? AND p.parent_id IS NULL AND s.method = 'printful'").get(Number(id)); return p && p.supplier_sku; };
const pfJson = (fn) => async (req, res) => {
  try { res.json({ ok: true, result: await fn(req) }); } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
};
const list = (x) => String(x || '').split(',').map((v) => v.trim()).filter(Boolean);
router.post('/printful/copy', pfJson((req) => printful.copyProduct({ sku: parentSku(req.body.source), name: req.body.name, file: req.body.file, price: parseFloat(req.body.price) || null, color: req.body.color })));
router.post('/printful/file/:id', pfJson((req) => printful.replaceFile({ sku: parentSku(req.params.id), file: req.body.file })));
router.get('/printful/product/:id', pfJson((req) => printful.syncProduct(parentSku(req.params.id))));
router.get('/printful/mockups/:id', pfJson((req) => printful.mockupOptions(parentSku(req.params.id))));
router.post('/printful/mockups/:id', pfJson((req) => printful.mockupTask({ sku: parentSku(req.params.id), file: req.body.file, width: Number(req.body.width), height: Number(req.body.height), groups: list(req.body.groups), options: list(req.body.options) })));
router.get('/printful/mockup-task', pfJson((req) => printful.mockupResult(String(req.query.key || ''))));

router.post('/printful/webhook', async (req, res) => {
  try {
    await printful.registerWebhook(baseUrlOf(req));
    back(res, '/admin/printful');
  } catch (e) { back(res, '/admin/printful', e.message); }
});

router.post('/supplier-orders/:id/printful-sync', async (req, res) => {
  const so = db.prepare('SELECT * FROM supplier_orders WHERE id = ?').get(req.params.id);
  if (!so) return res.redirect('/admin/orders');
  try { await syncPrintful(so.id); back(res, `/admin/orders/${so.order_id}`); } catch (e) { back(res, `/admin/orders/${so.order_id}`, e.message); }
});

router.post('/supplier-orders/:id/printful-confirm', async (req, res) => {
  const so = db.prepare('SELECT * FROM supplier_orders WHERE id = ?').get(req.params.id);
  if (!so || !so.external_id) return res.redirect('/admin/orders');
  try {
    await printful.confirmOrder(so.external_id);
    await syncPrintful(so.id);
    back(res, `/admin/orders/${so.order_id}`);
  } catch (e) { back(res, `/admin/orders/${so.order_id}`, e.message); }
});

/* ---------- Скидки (промокоды) ---------- */
const PAID = "('paid','processing','shipped','delivered')";
router.get('/gift-cards', (req, res) => {
  const list = db.prepare(`SELECT g.*, (SELECT GROUP_CONCAT(o.number, ', ') FROM orders o WHERE o.gift_card_code = g.code AND o.gift_cents > 0) AS orders
    FROM gift_cards g WHERE g.status != 'pending' OR g.created_at >= datetime('now', '-2 days') ORDER BY g.id DESC LIMIT 300`).all();
  res.render('admin/gift-cards', { title: 'Сертификаты', list });
});

router.post('/gift-cards/:id/void', (req, res) => {
  db.prepare("UPDATE gift_cards SET status = CASE status WHEN 'void' THEN 'active' ELSE 'void' END WHERE id = ? AND status IN ('active', 'void')").run(Number(req.params.id));
  res.redirect('/admin/gift-cards');
});

router.get('/discounts', (req, res) => {
  const codes = db.prepare(`SELECT pc.*,
      (SELECT COUNT(*) FROM orders o WHERE o.promo_code = pc.code AND o.status IN ${PAID}) AS orders_cnt,
      (SELECT COALESCE(SUM(o.total_cents), 0) FROM orders o WHERE o.promo_code = pc.code AND o.status IN ${PAID}) AS revenue,
      (SELECT COALESCE(SUM(o.discount_cents), 0) FROM orders o WHERE o.promo_code = pc.code AND o.status IN ${PAID}) AS given
    FROM promo_codes pc ORDER BY pc.id DESC`).all();
  res.render('admin/discounts', { title: 'Скидки', codes, today: new Date().toISOString().slice(0, 10) });
});
router.get('/discounts/:id', (req, res, next) => {
  const pc = req.params.id === 'new' ? { type: 'percent', value: 10, active: 1 } : db.prepare('SELECT * FROM promo_codes WHERE id = ?').get(req.params.id);
  if (!pc) return next();
  res.render('admin/discount-form', { title: pc.code || 'Новый промокод', pc });
});
router.post('/discounts/:id/save', (req, res) => {
  const b = req.body;
  const isNew = req.params.id === 'new';
  const url = `/admin/discounts/${req.params.id}`;
  let code = String(b.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
  if (!code) code = `TB${require('crypto').randomBytes(3).toString('hex').toUpperCase()}`;
  const type = ['percent', 'fixed', 'free_shipping'].includes(b.type) ? b.type : 'percent';
  let value = 0;
  if (type === 'percent') value = Math.round(parseFloat(String(b.value || '').replace(',', '.')) || 0);
  if (type === 'fixed') value = toCents(b.value);
  if (type === 'percent' && (value < 1 || value > 100)) return back(res, url, 'Процент скидки — от 1 до 100');
  if (type === 'fixed' && value < 1) return back(res, url, 'Укажите сумму скидки');
  const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? v : null);
  const starts = date(b.starts_at); const ends = date(b.ends_at);
  if (starts && ends && ends < starts) return back(res, url, 'Дата окончания раньше даты начала');
  const maxUses = b.max_uses === '' || b.max_uses == null ? null : Math.max(0, parseInt(b.max_uses, 10) || 0);
  const dupe = db.prepare('SELECT id FROM promo_codes WHERE code = ?').get(code);
  if (dupe && (isNew || dupe.id !== Number(req.params.id))) return back(res, url, `Промокод ${code} уже существует`);
  const vals = [code, type, value, toCents(b.min_order), starts, ends, maxUses, b.once_per_customer ? 1 : 0, b.active ? 1 : 0, String(b.note || '').slice(0, 300)];
  if (isNew) {
    const id = db.prepare('INSERT INTO promo_codes(code, type, value, min_order_cents, starts_at, ends_at, max_uses, once_per_customer, active, note) VALUES(?,?,?,?,?,?,?,?,?,?)').run(...vals).lastInsertRowid;
    return back(res, `/admin/discounts/${id}`);
  }
  db.prepare('UPDATE promo_codes SET code=?, type=?, value=?, min_order_cents=?, starts_at=?, ends_at=?, max_uses=?, once_per_customer=?, active=?, note=? WHERE id=?').run(...vals, req.params.id);
  back(res, url);
});
router.post('/discounts/:id/toggle', (req, res) => {
  db.prepare('UPDATE promo_codes SET active = 1 - active WHERE id = ?').run(req.params.id);
  back(res, '/admin/discounts');
});
router.post('/discounts/:id/delete', (req, res) => {
  db.prepare('DELETE FROM promo_codes WHERE id = ?').run(req.params.id);
  back(res, '/admin/discounts');
});

/* ---------- Рассылки ---------- */
const newsletter = require('../src/newsletter');
// Время в Риге ('YYYY-MM-DDTHH:MM') → UTC для SQLite ('YYYY-MM-DD HH:MM:SS'); null, если не разобрать
function rigaToUtc(local) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(local || ''));
  if (!m) return null;
  const guess = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
  const tz = 'Europe/Riga';
  const asRiga = (ms) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute);
  };
  const utc = guess - (asRiga(guess) - guess);
  return new Date(utc).toISOString().slice(0, 19).replace('T', ' ');
}
const utcToRiga = (sql) => new Date(String(sql).replace(' ', 'T') + 'Z').toLocaleString('ru-RU', { timeZone: 'Europe/Riga', dateStyle: 'short', timeStyle: 'short' });

const NL_AUD = ['all', 'lv', 'en', 'ru'];
router.get('/newsletter', (req, res) => {
  const counts = Object.fromEntries(NL_AUD.map((a) => [a, newsletter.audienceList(a).length]));
  const campaigns = db.prepare('SELECT * FROM campaigns ORDER BY id DESC LIMIT 50').all();
  const draft = (() => { try { return JSON.parse(settings().newsletter_draft || '{}'); } catch { return {}; } })();
  const promos = db.prepare("SELECT code, type, value FROM promo_codes WHERE active = 1 ORDER BY id DESC LIMIT 20").all();
  const products = db.prepare('SELECT id, title, price_cents FROM products WHERE active = 1 AND parent_id IS NULL ORDER BY title').all();
  res.render('admin/newsletter', { title: 'Рассылки', counts, campaigns, draft, promos, products, utcToRiga, smtp: newsletter.mailEnabled(), adminEmail: req.user.email });
});
router.post('/newsletter', async (req, res) => {
  const subject = String(req.body.subject || '').trim().slice(0, 200);
  const body = String(req.body.body || '').trim().slice(0, 20000);
  const audience = NL_AUD.includes(req.body.audience) ? req.body.audience : 'all';
  const picked = [].concat(req.body.product_ids || []).map((x) => parseInt(x, 10)).filter(Number.isFinite).slice(0, 6);
  const productIds = picked.join(',');
  const sendAtLocal = String(req.body.send_at || '').trim();
  setSetting('newsletter_draft', JSON.stringify({ subject, body, audience, product_ids: picked, send_at: sendAtLocal }));
  if (!subject || !body) return back(res, '/admin/newsletter', 'Заполните тему и текст письма');
  const baseUrl = res.locals.baseUrl;
  if (req.body.action === 'test') {
    try {
      await newsletter.sendTest({ to: req.user.email, subject, body, lang: ['en', 'ru'].includes(audience) ? audience : 'lv', baseUrl, productIds });
      return res.redirect(`/admin/newsletter?test=1`);
    } catch (e) { return back(res, '/admin/newsletter', `Тест не отправлен: ${e.message}`); }
  }
  if (req.body.action === 'schedule') {
    const sendAt = rigaToUtc(sendAtLocal);
    if (!sendAt) return back(res, '/admin/newsletter', 'Укажите дату и время отправки');
    if (new Date(sendAt.replace(' ', 'T') + 'Z') <= new Date()) return back(res, '/admin/newsletter', 'Время отправки уже прошло');
    newsletter.startCampaign({ subject, body, audience, baseUrl, productIds, sendAt });
    setSetting('newsletter_draft', '{}');
    return res.redirect('/admin/newsletter?scheduled=1');
  }
  if (!newsletter.mailEnabled()) return back(res, '/admin/newsletter', 'Почта (SMTP) не настроена — рассылку отправить нельзя');
  const n = newsletter.audienceList(audience).length;
  if (!n) return back(res, '/admin/newsletter', 'В выбранной аудитории нет подписчиков');
  newsletter.startCampaign({ subject, body, audience, baseUrl, productIds });
  setSetting('newsletter_draft', '{}');
  res.redirect(`/admin/newsletter?started=${n}`);
});
router.post('/newsletter/:id/cancel', (req, res) => {
  const ok = newsletter.cancelScheduled(parseInt(req.params.id, 10));
  if (!ok) return back(res, '/admin/newsletter', 'Эту рассылку уже нельзя отменить');
  res.redirect('/admin/newsletter?cancelled=1');
});

/* ---------- Сообщения с сайта ---------- */
router.get('/messages', (req, res) => {
  const filter = req.query.f === 'unread' ? 'WHERE is_read = 0' : '';
  const msgs = db.prepare(`SELECT * FROM contact_messages ${filter} ORDER BY id DESC LIMIT 500`).all();
  res.render('admin/messages', { title: 'Сообщения', msgs, f: req.query.f || '' });
});
router.get('/messages/:id', (req, res, next) => {
  const m = db.prepare('SELECT * FROM contact_messages WHERE id = ?').get(req.params.id);
  if (!m) return next();
  if (!m.is_read) { db.prepare('UPDATE contact_messages SET is_read = 1 WHERE id = ?').run(m.id); res.locals.unreadMessages = Math.max(0, res.locals.unreadMessages - 1); }
  const order = m.order_number ? db.prepare('SELECT id, number FROM orders WHERE number = ?').get(m.order_number.trim()) : null;
  const orders = db.prepare('SELECT id, number, status, total_cents, created_at FROM orders WHERE email = ? ORDER BY id DESC LIMIT 5').all(m.email);
  res.render('admin/message', { title: `Сообщение от ${m.name}`, m, order, orders });
});
router.post('/messages/:id/unread', (req, res) => {
  db.prepare('UPDATE contact_messages SET is_read = 0 WHERE id = ?').run(req.params.id);
  back(res, '/admin/messages');
});
router.post('/messages/:id/delete', (req, res) => {
  db.prepare('DELETE FROM contact_messages WHERE id = ?').run(req.params.id);
  back(res, '/admin/messages');
});

/* ---------- Безопасность: 2FA и выход со всех устройств ---------- */
const totp = require('../src/totp');
const QRCode = require('qrcode');
const bcrypt = require('bcryptjs');
const { revokeSessions, signIn } = require('../src/auth');
router.get('/security', async (req, res, next) => {
  try {
    const u = db.prepare('SELECT totp_secret, totp_enabled FROM users WHERE id = ?').get(req.user.id);
    let qr = null; let secret = null;
    if (!u.totp_enabled && u.totp_secret) {
      secret = u.totp_secret;
      qr = await QRCode.toString(totp.otpauthUrl(secret, req.user.email, settings().store_name || 'Shop'), { type: 'svg', margin: 1, width: 200 });
    }
    const admins = db.prepare("SELECT id, email, name, totp_enabled FROM users WHERE role = 'admin' ORDER BY id").all();
    const backup = require('../src/backup');
    const st = settings();
    res.render('admin/security', { title: 'Безопасность', enabled: !!u.totp_enabled, qr, secret, admins,
      backupOn: backup.enabled(), backupOk: st.backup_last_ok || '', backupErr: st.backup_last_error || '', sentryOn: !!process.env.SENTRY_DSN });
  } catch (e) { next(e); }
});
router.post('/security/start', (req, res) => {
  db.prepare('UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?').run(totp.newSecret(), req.user.id);
  res.redirect('/admin/security');
});
router.post('/security/enable', (req, res) => {
  const u = db.prepare('SELECT totp_secret FROM users WHERE id = ?').get(req.user.id);
  if (!u.totp_secret || !totp.verify(u.totp_secret, req.body.code)) return back(res, '/admin/security', 'Неверный код — проверьте время на телефоне и попробуйте снова');
  db.prepare('UPDATE users SET totp_enabled = 1 WHERE id = ?').run(req.user.id);
  revokeSessions(req.user.id);
  signIn(res, { id: req.user.id });
  back(res, '/admin/security');
});
router.post('/security/disable', (req, res) => {
  const u = db.prepare('SELECT password_hash, totp_secret FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(String(req.body.password || ''), u.password_hash) || !totp.verify(u.totp_secret, req.body.code)) return back(res, '/admin/security', 'Неверный пароль или код');
  db.prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').run(req.user.id);
  back(res, '/admin/security');
});
router.post('/security/backup', async (req, res) => {
  const backup = require('../src/backup');
  if (!backup.enabled()) return back(res, '/admin/security', 'Резервные копии не настроены (переменные BACKUP_S3_* в Render)');
  try { await backup.backupNow(); back(res, '/admin/security'); } catch (e) { back(res, '/admin/security', `Копия не сделана: ${e.message}`); }
});
router.post('/security/logout-all', (req, res) => {
  revokeSessions(req.user.id);
  signIn(res, { id: req.user.id });
  back(res, '/admin/security');
});

/* ---------- Отказы от договора ---------- */
/* ---------- Отзывы ---------- */
router.get('/reviews', (req, res) => {
  const f = ['pending', 'approved', 'rejected'].includes(req.query.f) ? req.query.f : null;
  const list = db.prepare(`SELECT r.*, p.title AS ptitle, p.slug AS pslug, o.number AS onumber, EXISTS(SELECT 1 FROM review_photos ph WHERE ph.review_id = r.id) AS photo FROM reviews r JOIN products p ON p.id = r.product_id LEFT JOIN orders o ON o.id = r.order_id ${f ? 'WHERE r.status = ?' : ''} ORDER BY (r.status = 'pending') DESC, r.id DESC LIMIT 500`).all(...(f ? [f] : []));
  res.render('admin/reviews', { title: 'Отзывы', list, f });
});
router.get('/reviews/:id/photo', (req, res, next) => {
  const ph = db.prepare('SELECT data FROM review_photos WHERE review_id = ?').get(Number(req.params.id) || 0);
  if (!ph) return next();
  res.set('Cache-Control', 'private, no-store').type('image/jpeg').send(ph.data);
});
router.post('/reviews/:id', (req, res) => {
  const id = Number(req.params.id);
  const a = String(req.body.action || '');
  if (a === 'delete') db.prepare('DELETE FROM reviews WHERE id = ?').run(id);
  else if (['approved', 'rejected', 'pending'].includes(a)) db.prepare('UPDATE reviews SET status = ? WHERE id = ?').run(a, id);
  else if (a === 'nophoto') db.prepare('DELETE FROM review_photos WHERE review_id = ?').run(id);
  else if (a === 'reply') db.prepare('UPDATE reviews SET reply = ? WHERE id = ?').run(String(req.body.reply || '').trim().slice(0, 1000) || null, id);
  back(res, `/admin/reviews${req.query.f ? `?f=${encodeURIComponent(req.query.f)}` : ''}`);
});

/* ---------- Счета фирмам до оплаты ---------- */
const firmInv = require('../src/firm-invoice');
function firmInvoicePage(req, res, f, error) {
  if (error) { res.locals.flash = error; res.locals.flashErr = true; res.status(400); }
  res.render('admin/firm-invoices', { title: 'Счета фирмам', f, rows: firmInv.ROWS, list: firmInv.all(), day: firmInv.fmtDate, once: require('crypto').randomBytes(12).toString('hex') });
}
function sendFirmInvoice(res, inv) {
  res.set('Cache-Control', 'private, no-store').type('application/pdf').set('Content-Disposition', `inline; filename="rekins-${inv.number || 'melnraksts'}.pdf"`);
  firmInv.render(inv, res);
}
router.get('/firm-invoices', (req, res) => {
  const s = settings();
  const old = req.query.from ? firmInv.get(req.query.from) : null;
  const blank = { buyer: '', buyer_reg: '', buyer_vat: '', buyer_address: '', days: 7, items: [{ title: 'Krūze ar vārdu un latvju zīmēm' }] };
  firmInvoicePage(req, res, { ...(old || blank), date: firmInv.today(), bank: s.invoice_bank || '', iban: s.invoice_iban || '' });
});
router.post('/firm-invoices', (req, res) => {
  const { error, f, inv } = firmInv.parse(req.body);
  if (error) return firmInvoicePage(req, res, f, error);
  if (req.body.action === 'draft') return sendFirmInvoice(res, inv);
  const once = String(req.body.once || '');
  if (!/^[0-9a-f]{24}$/.test(once)) return firmInvoicePage(req, res, f, 'Страница устарела. Нажмите «Создать счёт» ещё раз');
  firmInv.create(inv, once);
  setSetting('invoice_bank', inv.bank); setSetting('invoice_iban', inv.iban);
  back(res, '/admin/firm-invoices');
});
router.get('/firm-invoices/:id.pdf', (req, res, next) => {
  const inv = firmInv.get(req.params.id);
  if (!inv) return next();
  sendFirmInvoice(res, inv);
});
router.post('/firm-invoices/:id', (req, res) => {
  const cur = firmInv.get(req.params.id);
  // Отменённый счёт не возвращаем, оплаченный не отменяем: фирма могла уже получить PDF
  const ok = cur && cur.status !== 'cancelled' && !(cur.status === 'paid' && req.body.status === 'cancelled') && firmInv.setStatus(cur.id, String(req.body.status || ''));
  back(res, '/admin/firm-invoices', ok ? null : 'Не получилось изменить счёт. Обновите страницу');
});

/* ---------- Кружки по списку имён ---------- */
const nameOrders = require('../src/name-orders');
function nameOrderPage(req, res, { f, product, names, pieces, seen, once }, error) {
  if (error) { res.locals.flash = error; res.locals.flashErr = true; res.status(400); }
  const personal = require('../src/personal');
  const shown = seen && names.length <= 100 ? { seen, pieces, photo: personal.template(product.tpl).photo, names: names.map((n) => ({ ...n, svg: personal.overlaySvg(product.tpl, n.text) })) } : null;
  res.render('admin/name-orders', { title: 'Кружки по списку', f, shown, products: nameOrders.products(), countries: nameOrders.countries, list: nameOrders.all(),
    day: (d) => utcToRiga(d).split(',')[0], once: once || require('crypto').randomBytes(12).toString('hex') });
}
router.get('/name-orders', (req, res) => nameOrderPage(req, res, { f: { product: 0, names: '', firm: '', name: '', address: '', city: '', zip: '', country: 'LV', email: '', phone: '' } }));
router.post('/name-orders', async (req, res) => {
  const o = nameOrders.parse(req.body);
  const once = String(req.body.once || '');
  const ok = /^[0-9a-f]{24}$/.test(once);
  if (o.error) return nameOrderPage(req, res, { ...o, once: ok ? once : '' }, o.error);
  if (req.body.action !== 'create') return nameOrderPage(req, res, { ...o, once: ok ? once : '' });
  const err = !ok ? 'Страница устарела. Нажмите «Создать черновик» ещё раз'
    : o.seen !== req.body.seen ? 'Список изменился. Посмотрите кружки ещё раз и снова нажмите «Создать черновик»' : nameOrders.recipientError(o.f);
  if (err) return nameOrderPage(req, res, { ...o, once: ok ? once : '' }, err);
  try { await nameOrders.create(o, once); back(res, '/admin/name-orders'); } catch (e) { nameOrderPage(req, res, { ...o, once }, e.message); }
});
router.post('/name-orders/:id/refresh', async (req, res) => {
  try { await nameOrders.refresh(req.params.id); back(res, '/admin/name-orders'); } catch (e) { back(res, '/admin/name-orders', e.message); }
});

/* ---------- Отчёт бухгалтеру ---------- */
const accounting = require('../src/accounting');
const reportMonth = (req) => (accounting.isMonth(String(req.query.m || '')) ? req.query.m : accounting.months()[0]);
const monthName = (m) => { const s = new Date(`${m}-15T12:00:00Z`).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(' г.', ''); return s[0].toUpperCase() + s.slice(1); };
router.get('/report', async (req, res, next) => {
  try { res.render('admin/report', { title: 'Отчёт бухгалтеру', r: await accounting.report(reportMonth(req)), months: accounting.months(), monthName }); } catch (e) { next(e); }
});
router.get('/report.xlsx', async (req, res, next) => {
  try {
    const r = await accounting.report(reportMonth(req));
    res.set('Cache-Control', 'private, no-store').set('Content-Disposition', `attachment; filename="topbaltic-parskats-${r.month}.xlsx"`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(accounting.xlsx(r));
  } catch (e) { next(e); }
});

// Расходы вне заказов: список на странице отчёта
const costs = require('../src/costs');
const costsPage = (req) => `/admin/report?m=${accounting.isMonth(String(req.body.month || '')) ? req.body.month : accounting.months()[0]}`;
router.post('/costs', (req, res) => back(res, costsPage(req), costs.add(req.body)));
router.post('/costs/:id/stop', (req, res) => back(res, costsPage(req), costs.stop(Number(req.params.id), String(req.body.month || '')) ? null : 'Не получилось. Обновите страницу'));
router.post('/costs/:id/delete', (req, res) => back(res, costsPage(req), costs.remove(Number(req.params.id)) ? null : 'Этого расхода уже нет'));

/* ---------- Статистика ---------- */
router.get('/stats', (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.d)) ? Number(req.query.d) : 30;
  res.render('admin/stats', { title: 'Статистика', r: require('../src/stats').report(days), days });
});

router.get('/withdrawals', (req, res) => {
  const list = db.prepare('SELECT w.*, o.id AS oid, o.status AS ostatus FROM withdrawals w LEFT JOIN orders o ON o.id = w.order_id ORDER BY w.id DESC LIMIT 500').all();
  res.render('admin/withdrawals', { title: 'Отказы', list });
});
router.post('/withdrawals/:id/toggle', (req, res) => {
  db.prepare("UPDATE withdrawals SET status = CASE status WHEN 'done' THEN 'new' ELSE 'done' END WHERE id = ?").run(req.params.id);
  back(res, '/admin/withdrawals');
});

/* ---------- Поставщики ---------- */
router.get('/suppliers', (req, res) => {
  const sups = db.prepare('SELECT s.*, (SELECT COUNT(*) FROM products p WHERE p.supplier_id = s.id) cnt FROM suppliers s ORDER BY name').all();
  res.render('admin/suppliers', { title: 'Поставщики', sups });
});
router.get('/suppliers/:id', (req, res, next) => {
  const sp = req.params.id === 'new' ? { method: 'manual' } : db.prepare('SELECT * FROM suppliers WHERE id = ?').get(req.params.id);
  if (!sp) return next();
  res.render('admin/supplier-form', { title: sp.name || 'Новый поставщик', sp });
});
router.post('/suppliers/:id/save', (req, res) => {
  const b = req.body;
  const name = String(b.name || '').trim();
  const isNew = req.params.id === 'new';
  if (!name) return back(res, `/admin/suppliers/${req.params.id}`, 'Введите название');
  const method = ['manual', 'email', 'webhook', 'printful'].includes(b.method) ? b.method : 'manual';
  const url = String(b.webhook_url || '').trim();
  if (url && !/^https?:\/\//.test(url)) return back(res, `/admin/suppliers/${req.params.id}`, 'Webhook должен начинаться с https://');
  const g = (k) => String(b[k] || '').trim().slice(0, 500) || null;
  const vals = [name, method, String(b.email || '').trim(), url, String(b.api_key || '').trim(), String(b.shipping_days || '').trim(), String(b.notes || ''), g('gpsr_manufacturer'), g('gpsr_producer'), g('gpsr_eu_contact')];
  if (isNew) {
    const id = db.prepare('INSERT INTO suppliers(name, method, email, webhook_url, api_key, shipping_days, notes, gpsr_manufacturer, gpsr_producer, gpsr_eu_contact) VALUES(?,?,?,?,?,?,?,?,?,?)').run(...vals).lastInsertRowid;
    return back(res, `/admin/suppliers/${id}`);
  }
  db.prepare('UPDATE suppliers SET name=?, method=?, email=?, webhook_url=?, api_key=?, shipping_days=?, notes=?, gpsr_manufacturer=?, gpsr_producer=?, gpsr_eu_contact=? WHERE id=?').run(...vals, req.params.id);
  back(res, `/admin/suppliers/${req.params.id}`);
});
router.post('/suppliers/:id/delete', (req, res) => {
  db.prepare('DELETE FROM suppliers WHERE id = ?').run(req.params.id);
  back(res, '/admin/suppliers');
});

/* ---------- Пользователи ---------- */
router.get('/users', (req, res) => {
  const users = db.prepare('SELECT u.*, (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) orders, (SELECT COALESCE(SUM(total_cents),0) FROM orders o WHERE o.user_id = u.id AND o.status IN (\'paid\',\'processing\',\'shipped\',\'delivered\')) spent FROM users u ORDER BY u.id DESC').all();
  const subs = db.prepare('SELECT * FROM subscribers ORDER BY id DESC').all();
  res.render('admin/users', { title: 'Покупатели', users, subs });
});
router.post('/users/:id/role', (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return back(res, '/admin/users', 'Нельзя изменить собственную роль');
  const role = req.body.role === 'admin' ? 'admin' : 'customer';
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
  back(res, '/admin/users');
});

router.get('/subscribers.csv', (req, res) => {
  const rows = db.prepare('SELECT email, lang, created_at, confirmed, confirmed_at FROM subscribers ORDER BY id').all();
  const csv = ['email,lang,subscribed_at,confirmed,confirmed_at', ...rows.map((r) => [r.email, r.lang || '', r.created_at, r.confirmed ? 'yes' : 'no', r.confirmed_at || ''].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n');
  res.set('Content-Disposition', 'attachment; filename="subscribers.csv"').type('text/csv').send('\uFEFF' + csv);
});
router.post('/subscribers/:id/delete', (req, res) => {
  db.prepare('DELETE FROM subscribers WHERE id = ?').run(req.params.id);
  back(res, '/admin/users#subs');
});

/* ---------- Настройки ---------- */
const SETTING_KEYS = ['policy_version', 'hero_schedule', 'gift_sets', 'store_name', 'store_tagline', 'store_tagline_en', 'announcement', 'announcement_en', 'currency', 'locale', 'support_email', 'company_info', 'default_markup',
  'company_name', 'company_reg_no', 'company_vat', 'company_address', 'company_phone', 'return_address', 'notify_email', 'processing_days', 'delivery_days', 'pause_message', 'pause_message_en', 'google_verification', 'pinterest_verification',
  'seo_title', 'seo_title_en', 'seo_description', 'seo_description_en',
  'store_tagline_ru', 'announcement_ru', 'pause_message_ru', 'seo_title_ru', 'seo_description_ru', 'social_facebook', 'social_instagram', 'social_tiktok', 'social_pinterest', 'social_youtube'];
/* ---------- Партнёрские товары (ABOUT YOU и др.) ---------- */
const aff = require('../src/affiliate');
router.get('/affiliate', (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const where = q ? 'WHERE title LIKE ? OR brand LIKE ?' : '';
  const items = db.prepare(`SELECT * FROM affiliate_products ${where} ORDER BY clicks DESC, id DESC LIMIT 200`).all(...(q ? [`%${q}%`, `%${q}%`] : []));
  const totals = db.prepare('SELECT COUNT(*) n, COALESCE(SUM(active = 1 AND in_stock = 1), 0) live, COALESCE(SUM(clicks), 0) clicks FROM affiliate_products').get();
  const edit = req.query.edit ? db.prepare('SELECT * FROM affiliate_products WHERE id = ?').get(parseInt(req.query.edit, 10) || 0) : null;
  let last = null; try { last = JSON.parse(settings().aff_last_sync || 'null'); } catch { /* нет */ }
  res.render('admin/affiliate', { title: 'Партнёрские товары', done: /^[\d.]+$/.test(String(req.query.done || '')) ? String(req.query.done).split('.') : null, items, totals, q, edit, last, td: aff.tdEnabled(), feeds: aff.feedIds(), on: aff.isOn(), menuMin: aff.MENU_MIN });
});
router.post('/affiliate/settings', (req, res) => {
  setSetting('aff_enabled', req.body.aff_enabled ? '1' : '0');
  back(res, '/admin/affiliate');
});
router.post('/affiliate/sync', async (req, res) => {
  try {
    const r = await aff.syncTradedoubler('manual');
    res.redirect(`/admin/affiliate?done=${r.added}.${r.updated}.${r.skipped}.${r.hidden}`);
  } catch (e) { back(res, '/admin/affiliate', e.message); }
});
router.post('/affiliate/save', (req, res) => {
  try { aff.saveManual(parseInt(req.body.id, 10) || 0, req.body); back(res, '/admin/affiliate'); } catch (e) { back(res, '/admin/affiliate', e.message); }
});
router.post('/affiliate/:id/toggle', (req, res) => {
  db.prepare('UPDATE affiliate_products SET active = 1 - active WHERE id = ?').run(parseInt(req.params.id, 10) || 0);
  back(res, '/admin/affiliate');
});
router.post('/affiliate/:id/delete', (req, res) => {
  db.prepare('DELETE FROM affiliate_products WHERE id = ?').run(parseInt(req.params.id, 10) || 0);
  back(res, '/admin/affiliate');
});

router.get('/settings', (req, res) => res.render('admin/settings', { title: 'Настройки', cartStats: require('../src/saved-carts').stats(), baseUrl: (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '') }));
router.post('/settings', (req, res) => {
  for (const k of ['support_email', 'notify_email']) {
    const v = String(req.body[k] || '').trim();
    if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return back(res, '/admin/settings', `Неверный email: ${v}`);
  }
  for (const k of ['social_facebook', 'social_instagram', 'social_tiktok', 'social_pinterest', 'social_youtube']) {
    const v = String(req.body[k] || '').trim();
    if (v && !/^https:\/\/[^\s"'<>]+$/i.test(v)) return back(res, '/admin/settings', `Ссылка должна начинаться с https://: ${v}`);
  }
  for (const k of SETTING_KEYS) if (req.body[k] !== undefined) setSetting(k, String(req.body[k]).trim().slice(0, k === 'gift_sets' || k === 'hero_schedule' ? 5000 : 500));
  setSetting('currency', /^[A-Z]{3}$/.test(String(req.body.currency || '').toUpperCase()) ? String(req.body.currency).toUpperCase() : 'EUR');
  setSetting('free_shipping_from', toCents(req.body.free_shipping_from));
  setSetting('shipping_price', toCents(req.body.shipping_price));
  setSetting('shop_paused', req.body.shop_paused ? '1' : '0');
  setSetting('theme_xmas', req.body.theme_xmas ? '1' : '0');
  setSetting('vat_enabled', req.body.vat_enabled ? '1' : '0');
  setSetting('abandoned_enabled', req.body.abandoned_enabled ? '1' : '0');
  setSetting('unpaid_notice_enabled', req.body.unpaid_notice_enabled ? '1' : '0');
  setSetting('cart_reminder_enabled', req.body.cart_reminder_enabled ? '1' : '0');
  setSetting('review_request_enabled', req.body.review_request_enabled ? '1' : '0');
  { const d = parseInt(req.body.review_request_days, 10); setSetting('review_request_days', String(Number.isFinite(d) ? Math.min(Math.max(d, 3), 60) : 14)); }
  { const w = parseInt(req.body.welcome_percent, 10); setSetting('welcome_percent', String(Number.isFinite(w) ? Math.min(Math.max(w, 0), 50) : 0)); }
  { const r = parseFloat(String(req.body.vat_rate ?? '').replace(',', '.')); if (r >= 0 && r < 100) setSetting('vat_rate', String(r)); }
  back(res, '/admin/settings');
});

module.exports = router;
