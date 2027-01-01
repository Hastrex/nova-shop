const express = require('express');
const { db, settings } = require('../src/db');
const { orderNumber } = require('../src/util');
const { stripe, createCheckout, createGiftCheckout } = require('../src/payments');
const rateLimit = require('express-rate-limit');
const { sendMail, shopInbox } = require('../src/mailer');
const promo = require('../src/promo');
const giftcards = require('../src/giftcards');
const { markPaid, notifyCustomer, notifyShop } = require('../src/dropship');
const { applyPriorPrice, vatIncluded, vatRateOf } = require('../src/pricing');
const aff = require('../src/affiliate');
const { heroProducts } = require('../src/season');
const { giftSets } = require('../src/sets');
const personal = require('../src/personal');
const dates = require('../src/dates');
const valentine = require('../src/valentine');
const namedays = require('../src/namedays');
const abroad = require('../src/abroad');
const stats = require('../src/stats');
const seo = require('../src/seo');
const articles = require('../src/articles');
const { COUNTRIES, NAME: COUNTRY_NAME, NEED_STATE, shippingRule } = require('../src/countries');

const router = express.Router();
const PER_PAGE = 12;

const categories = () => db.prepare('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.active = 1 AND p.parent_id IS NULL) AS cnt FROM categories c ORDER BY sort, name').all();

// Категории для меню — на всех страницах витрины (в т.ч. вход, кабинет)
router.use((req, res, next) => {
  if (!res.locals.categories) res.locals.categories = categories();
  if (res.locals.hasSets === undefined) res.locals.hasSets = giftSets().length > 0;
  if (res.locals.season === undefined) res.locals.season = valentine.season();
  res.locals.needsName = (p) => Boolean((personal.template(p.personal) || {}).required);
  res.locals.fmtDay = (d, until) => until && req.lang === 'lv' ? dates.format('lv', d).replace(/ī$/, 'im').replace(/ā$/, 'am') : dates.format(req.lang, d);
  next();
});

router.get('/', (req, res) => {
  const featured = db.prepare('SELECT p.*, (SELECT COUNT(*) FROM products v WHERE v.parent_id = p.id AND v.active = 1) AS variant_count, (SELECT v.id FROM products v WHERE v.parent_id = p.id AND v.active = 1 ORDER BY v.id LIMIT 1) AS first_variant_id FROM products p WHERE p.active = 1 AND p.featured = 1 AND p.parent_id IS NULL ORDER BY p.id DESC LIMIT 8').all();
  const fresh = db.prepare('SELECT p.*, (SELECT COUNT(*) FROM products v WHERE v.parent_id = p.id AND v.active = 1) AS variant_count, (SELECT v.id FROM products v WHERE v.parent_id = p.id AND v.active = 1 ORDER BY v.id LIMIT 1) AS first_variant_id FROM products p WHERE p.active = 1 AND p.parent_id IS NULL ORDER BY p.created_at DESC, p.id DESC LIMIT 8').all();
  // Если хитов ещё нет — показываем новинки, чтобы главная не была пустой
  applyPriorPrice(featured); applyPriorPrice(fresh);
  const highlight = featured.length ? featured : fresh;
  res.render('index', { title: '', sets: giftSets(), colorLabel, hero: heroProducts(highlight), featured: highlight, fresh, hasFeatured: featured.length > 0, jsonLd: seo.siteJsonLd(res.locals),
    fullTitle: res.locals.ts('seo_title') || '', metaDesc: res.locals.ts('seo_description') || '' });
});

router.get('/catalog', (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const cat = String(req.query.cat || '');
  const sort = String(req.query.sort || 'new');
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const where = ['p.active = 1', 'p.parent_id IS NULL'];
  const params = [];
  if (q) { where.push('(p.title LIKE ? OR p.description LIKE ? OR p.title_en LIKE ? OR p.description_en LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
  let category = null;
  if (cat) {
    category = db.prepare('SELECT * FROM categories WHERE slug = ?').get(cat);
    if (category) { where.push('p.category_id = ?'); params.push(category.id); }
  }
  const order = { price_asc: 'p.price_cents ASC', price_desc: 'p.price_cents DESC', popular: 'p.featured DESC, p.rating DESC', new: 'p.id DESC' }[sort] || 'p.id DESC';
  const total = db.prepare(`SELECT COUNT(*) c FROM products p WHERE ${where.join(' AND ')}`).get(...params).c;
  const products = db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM products v WHERE v.parent_id = p.id AND v.active = 1) AS variant_count, (SELECT v.id FROM products v WHERE v.parent_id = p.id AND v.active = 1 ORDER BY v.id LIMIT 1) AS first_variant_id FROM products p WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...params, PER_PAGE, (page - 1) * PER_PAGE);
  applyPriorPrice(products);
  // Заголовок и вступление под запросы покупателей: «Krūzes ar latvju zīmēm» вместо «Krūzes»
  const txt = q || (cat && !category) ? null : seo.catalog(category ? category.slug : '', req.lang);
  const name = category ? res.locals.tf(category, 'name') : (q ? `${req.t('Meklēšana')}: ${q}` : req.t('Katalogs'));
  res.render('catalog', {
    title: txt ? txt.title : name, intro: txt && page === 1 ? txt.intro : '', metaDesc: txt ? txt.desc : '',
    jsonLd: category ? seo.crumbsJsonLd(res.locals, req.lang, [[req.t('Sākums'), '/'], [req.t('Katalogs'), '/catalog'], [name, `/catalog?cat=${category.slug}`]]) : null,
    products, q, cat, sort, page, pages: Math.max(1, Math.ceil(total / PER_PAGE)), total, category,
  });
});

// Разметка schema.org/Product для Google: цена, наличие, отзывы в выдаче
function productJsonLd(L, p, { gallery, variants, reviews, avg }) {
  const abs = (u) => (/^https?:\/\//.test(u) ? u : L.siteUrl + u);
  const currency = (L.s && L.s.currency) || 'EUR';
  const url = L.baseUrl + L.canonPath();
  const items = variants.length ? variants : [p];
  const inStock = items.some((v) => v.stock > 0);
  const prices = items.map((v) => v.price_cents).filter((c) => c > 0);
  const avail = inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock';
  const desc = String(L.tf(p, 'description') || '').slice(0, 5000);
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: L.tf(p, 'title'),
    ...(desc ? { description: desc } : {}),
    image: gallery.map(abs),
    sku: String(p.id),
    url,
    brand: { '@type': 'Brand', name: (L.s && L.s.store_name) || 'Topbaltic' },
    offers: prices.length > 1 && Math.min(...prices) !== Math.max(...prices)
      ? { '@type': 'AggregateOffer', priceCurrency: currency, lowPrice: (Math.min(...prices) / 100).toFixed(2), highPrice: (Math.max(...prices) / 100).toFixed(2), offerCount: prices.length, availability: avail, url }
      : { '@type': 'Offer', priceCurrency: currency, price: ((prices[0] || p.price_cents) / 100).toFixed(2), availability: avail, url, itemCondition: 'https://schema.org/NewCondition' },
  };
  if (reviews.length && avg) {
    data.aggregateRating = { '@type': 'AggregateRating', ratingValue: avg, reviewCount: reviews.length, bestRating: 5, worstRating: 1 };
    data.review = reviews.slice(0, 5).map((r) => ({
      '@type': 'Review',
      author: { '@type': 'Person', name: r.name || 'Pircējs' },
      datePublished: String(r.created_at || '').slice(0, 10),
      reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
      ...(r.body ? { reviewBody: r.body } : {}),
    }));
  }
  // «<» экранируется, чтобы текст отзыва не мог закрыть тег <script>
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

// Цвета вариантов Printful приходят по-английски и перезаписываются при синхронизации,
// поэтому переводим их при выводе. Мужской род — под «hūdijs», «džemperis».
const COLORS_LV = {
  'white': 'Balts', 'black': 'Melns', 'navy': 'Tumši zils', 'dark navy': 'Tumši zils', 'french navy': 'Tumši zils',
  'grey': 'Pelēks', 'gray': 'Pelēks', 'heather grey': 'Pelēks melanžs', 'sport grey': 'Pelēks melanžs', 'athletic heather': 'Pelēks melanžs',
  'dark heather': 'Tumši pelēks melanžs', 'charcoal': 'Grafīta', 'charcoal heather': 'Grafīta melanžs', 'red': 'Sarkans', 'maroon': 'Bordo', 'burgundy': 'Bordo',
  'blue': 'Zils', 'royal': 'Karaliski zils', 'royal blue': 'Karaliski zils', 'light blue': 'Gaiši zils', 'sky blue': 'Debeszils',
  'green': 'Zaļš', 'forest green': 'Tumši zaļš', 'military green': 'Haki', 'olive': 'Olīvu', 'khaki': 'Haki',
  'yellow': 'Dzeltens', 'gold': 'Zeltains', 'orange': 'Oranžs', 'pink': 'Rozā', 'light pink': 'Gaiši rozā', 'purple': 'Violets',
  'brown': 'Brūns', 'beige': 'Bēšs', 'sand': 'Smilšu', 'cream': 'Krēmkrāsas', 'soft cream': 'Krēmkrāsas', 'natural': 'Naturāls', 'oatmeal': 'Auzu', 'off white': 'Pienbalts',
  'dark green': 'Tumši zaļš', 'spruce': 'Tumši zaļš', 'solid white blend': 'Balts', 'oyster': 'Naturāls', 'one size': 'Viens izmērs', '11 oz': '330 ml',
};
const COLORS_RU = {
  'white': 'Белый', 'black': 'Чёрный', 'navy': 'Тёмно-синий', 'dark navy': 'Тёмно-синий', 'french navy': 'Тёмно-синий',
  'grey': 'Серый', 'gray': 'Серый', 'heather grey': 'Серый меланж', 'sport grey': 'Серый меланж', 'athletic heather': 'Серый меланж',
  'dark heather': 'Тёмно-серый меланж', 'charcoal': 'Графитовый', 'charcoal heather': 'Графитовый меланж', 'red': 'Красный', 'maroon': 'Бордовый', 'burgundy': 'Бордовый',
  'blue': 'Синий', 'royal': 'Ярко-синий', 'royal blue': 'Ярко-синий', 'light blue': 'Голубой', 'sky blue': 'Небесно-голубой',
  'green': 'Зелёный', 'forest green': 'Тёмно-зелёный', 'military green': 'Хаки', 'olive': 'Оливковый', 'khaki': 'Хаки',
  'yellow': 'Жёлтый', 'gold': 'Золотистый', 'orange': 'Оранжевый', 'pink': 'Розовый', 'light pink': 'Светло-розовый', 'purple': 'Фиолетовый',
  'brown': 'Коричневый', 'beige': 'Бежевый', 'sand': 'Песочный', 'cream': 'Кремовый', 'soft cream': 'Кремовый', 'natural': 'Натуральный', 'oatmeal': 'Овсяный', 'off white': 'Молочный',
  'dark green': 'Тёмно-зелёный', 'spruce': 'Тёмно-зелёный', 'solid white blend': 'Белый', 'oyster': 'Натуральный', 'one size': 'Один размер', '11 oz': '330 мл',
};
// Женский род — для «krūze», «soma», «кружка»…: «Balta», «Белая»
const FEMININE = {
  lv: [/(^|\s)(krūze|cepure|soma|kartīte|uzlīme)(\s|$)/i, (w) => (/(melanžs|izmērs)$/.test(w) ? w : w.replace(/[sš]$/, 'a'))],
  ru: [/(^|\s)(кружка|кепка|бейсболка|шапка|сумка|открытка|наклейка|футболка|майка)(\s|$)/i, (w) => w.replace(/(ый|ой)$/, 'ая').replace(/ий$/, 'яя')],
};
/** Цвет и размер на языке витрины. name — название товара, от него зависит род цвета. */
function colorLabel(label, lang, name) {
  const map = lang === 'lv' ? COLORS_LV : lang === 'ru' ? COLORS_RU : null;
  if (!map || !label) return label;
  const [noun, toFeminine] = FEMININE[lang];
  const fix = noun.test(String(name || '')) ? toFeminine : (w) => w;
  return String(label).split(' / ').map((part) => { const w = map[part.trim().toLowerCase()]; return w ? fix(w) : part; }).join(' / ');
}
/** «Krūze Mīlu tevi / White / 11 oz» → «Krūze Mīlu tevi / Balta / 330 ml». parentTitle — название основного товара на языке витрины. */
function variantTitle(title, lang, parentTitle) {
  const [base, ...rest] = String(title || '').split(' / ');
  if (lang === 'en' || !rest.length) return title;
  const name = parentTitle || base;
  return `${name} / ${colorLabel(rest.join(' / '), lang, name)}`;
}

router.get('/sets', (req, res) => {
  const sets = giftSets();
  if (!sets.length) return res.redirect(302, '/catalog');
  res.render('sets', { title: req.t('Dāvanu komplekti'), sets, colorLabel, ogImage: sets[0].items[0].image,
    metaDesc: req.t('Dāvanu komplekti ar latviešu dizainu: krūzes, krekli, somas un kartītes. Izgatavojam pēc pasūtījuma.') });
});

router.get('/valentindiena', (req, res) => {
  if (!res.locals.season) return res.redirect(302, giftSets().length ? '/sets' : '/catalog');
  const products = valentine.products();
  applyPriorPrice(products);
  res.render('valentine', { title: req.t('Dāvanas Valentīndienai'), products, sets: valentine.sets(), colorLabel, own: (p) => personal.template(p.personal), ogImage: '/img/products/kruze-milu-tevi-4.jpg',
    metaDesc: req.t('Latviskas dāvanas Valentīndienai: krūzes ar vārdu, krekli, somas un kartītes «Mīlu tevi». Izgatavojam pēc pasūtījuma.') });
});

router.get('/varda-diena', (req, res) => {
  const products = namedays.products();
  if (!products.length) return res.redirect(302, '/catalog');
  const family = namedays.family();
  applyPriorPrice(products); applyPriorPrice(family);
  const found = namedays.find(typeof req.query.vards === 'string' ? req.query.vards : '');
  res.render('nameday', { title: req.t('Dāvanas vārda dienā'), sets: giftSets().filter((g) => g.named), colorLabel, products, family, found, days: namedays.upcoming(), noindex: Boolean(found), own: (p) => personal.template(p.personal), ogImage: '/img/products/kruze-milu-tevi-4.jpg',
    metaDesc: req.t('Latviska dāvana vārda dienā: krūze ar vārdu un kartīte ar jūsu tekstu. Uzziniet, kad ir vārda diena un līdz kuram datumam pasūtīt.') });
});

router.get('/davanas-arzemes', (req, res) => {
  const products = abroad.products();
  if (!products.length) return res.redirect(302, '/catalog');
  applyPriorPrice(products);
  res.render('abroad', { title: req.t('Dāvanas latviešiem ārzemēs'), products, shipping: abroad.shipping(), own: (p) => personal.template(p.personal), ogImage: '/img/products/kruze-latvju-zimes-2.jpg',
    metaDesc: req.t('Latviskas dāvanas tuviniekiem ārzemēs: krūze ar vārdu, cepures, plakāti un kartītes ar latvju zīmēm. Piegāde uz Īriju, Vāciju, Norvēģiju, ASV un citām valstīm.') });
});

// Шаги покупателя для статистики: без cookies, в базе только суммы за день
router.post('/api/hit', rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: false, legacyHeaders: false }), (req, res) => {
  const s = Array.isArray(req.body.s) ? req.body.s.slice(0, 5).map(String) : [];
  stats.step(req, s.filter((x) => x !== 'order')); // заказ считает только сервер
  res.status(204).end();
});

router.get('/product/:slug', (req, res, next) => {
  const p = db.prepare('SELECT p.*, c.name AS cat_name, c.name_en AS cat_name_en, c.name_ru AS cat_name_ru, c.slug AS cat_slug, s.shipping_days, s.id AS sup_id, s.method AS sup_method, s.gpsr_manufacturer, s.gpsr_producer, s.gpsr_eu_contact FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN suppliers s ON s.id = p.supplier_id WHERE p.slug = ? AND p.active = 1').get(req.params.slug);
  if (!p) return next();
  applyPriorPrice(p);
  if (p.parent_id) {
    const parent = db.prepare('SELECT slug FROM products WHERE id = ? AND active = 1').get(p.parent_id);
    if (parent) return res.redirect(301, `/product/${parent.slug}?v=${p.id}`);
  }
  const variants = db.prepare('SELECT id, title, title_en, variant_label, price_cents, compare_at_cents, image, stock FROM products WHERE parent_id = ? AND active = 1 ORDER BY id').all(p.id)
    .map((v) => applyPriorPrice({ ...v }))
    .map((v) => ({ ...v, title: variantTitle(res.locals.tf(v, 'title'), req.lang, res.locals.tf(p, 'title')), image: v.image || p.image, label: colorLabel(v.variant_label || v.title.split(' / ').slice(1).join(' / ') || v.title, req.lang, res.locals.tf(p, 'title')) }));
  const related = db.prepare('SELECT p.*, (SELECT COUNT(*) FROM products v WHERE v.parent_id = p.id AND v.active = 1) AS variant_count, (SELECT v.id FROM products v WHERE v.parent_id = p.id AND v.active = 1 ORDER BY v.id LIMIT 1) AS first_variant_id FROM products p WHERE p.active = 1 AND p.parent_id IS NULL AND p.id != ? AND (p.category_id IS ? OR p.featured = 1) ORDER BY RANDOM() LIMIT 4').all(p.id, p.category_id);
  applyPriorPrice(related);
  const guide = require('../src/sizes').view(p.size_guide, [...new Set(variants.map((v) => String(v.variant_label || '').split(' / ').pop().trim()))], req.lang);
  const gallery = [...new Set([p.image, ...String(p.photos || '').split(/\s+/), ...variants.map((v) => v.image), ...String(p.gallery || '').split(/\s+/)].filter(Boolean))].slice(0, 8);
  const selected = variants.find((v) => v.id === Number(req.query.v)) || variants.find((v) => v.stock > 0) || variants[0] || null;
  const reviews = db.prepare("SELECT id, name, rating, body, reply, created_at, EXISTS(SELECT 1 FROM review_photos ph WHERE ph.review_id = reviews.id) AS photo FROM reviews WHERE product_id = ? AND status = 'approved' ORDER BY id DESC LIMIT 50").all(p.id);
  const avg = reviews.length ? Math.round((reviews.reduce((a, r) => a + r.rating, 0) / reviews.length) * 10) / 10 : null;
  const jsonLd = productJsonLd(res.locals, p, { gallery, variants, reviews, avg });
  // Ссылка из письма «оставьте отзыв»: подписанный номер заказа заполняет форму
  let reviewPrefill = null;
  if (req.query.ro && require('../src/marketing').checkReviewToken(String(req.query.ro), req.query.rt)) {
    const o = db.prepare('SELECT number, email, name FROM orders WHERE number = ?').get(String(req.query.ro));
    if (o) reviewPrefill = { order_number: o.number, email: o.email, name: String(o.name || '').split(/\s+/)[0] };
  }
  res.render('product', { title: res.locals.tf(p, 'title'), p, related, gallery, variants, selected, guide, reviews, avg, reviewMsg: String(req.query.review || ''), reviewPrefill, sets: giftSets({ slug: p.slug }), colorLabel, own: personal.template(p.personal), ownMax: (personal.template(p.personal) || {}).max || personal.MAX,
    eta: p.sup_method === 'printful' ? dates.format(req.lang, ...dates.estimate(res.locals.s)) : null,
    jsonLd, ogType: 'product', ogImage: gallery[0] });
});

/* ---------- Имя на товаре (src/personal.js) ---------- */
const personalLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 400, standardHeaders: true, legacyHeaders: false, handler: (req, res) => res.status(429).json({ error: req.t('Pārāk daudz mēģinājumu. Pamēģiniet vēlāk.') }) });
router.get('/personal/:tpl.svg', personalLimiter, (req, res, next) => {
  if (!personal.template(req.params.tpl)) return next();
  const r = personal.check(req.params.tpl, req.query.text);
  if (r.error) return res.status(400).json({ error: req.t(r.error) });
  res.type('image/svg+xml').set('Cache-Control', 'private, max-age=3600').send(personal.overlaySvg(req.params.tpl, r.text));
});
// Файл для печати: ссылку с подписью получает только Printful
router.get('/print/:tpl/:enc([A-Za-z0-9_-]+)-:sig([a-f0-9]{24}).png', personalLimiter, (req, res, next) => {
  const png = personal.readPrintUrl(req.params.tpl, req.params.enc, req.params.sig);
  if (!png) return next();
  res.type('png').set({ 'Cache-Control': 'private, max-age=3600', 'X-Robots-Tag': 'noindex' }).send(png);
});

const cartRemind = () => { const sc = require('../src/saved-carts'); return sc.enabled() && settings().shop_paused !== '1'; };
router.get('/cart', (req, res) => res.render('cart', { title: req.t('Grozs'), cancelled: !!req.query.cancelled, remindOn: cartRemind() && !res.locals.cartSync }));

/* ---------- Напоминание о корзине по e-mail (src/saved-carts.js) ---------- */
const remindLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, handler: (req, res) => res.status(429).json({ ok: false, error: req.t('Pārāk daudz mēģinājumu. Pamēģiniet vēlāk.') }) });
const syncLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 200, standardHeaders: true, legacyHeaders: false, handler: (req, res) => res.status(429).json({ ok: false }) });
router.post('/api/cart/remind', remindLimiter, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
  if (!cartRemind()) return res.status(400).json({ ok: false });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ ok: false, error: req.t('Norādiet derīgu e-pasta adresi.') });
  const token = require('../src/saved-carts').request({ email, lang: req.lang, items: req.body.items });
  if (!token) return res.status(400).json({ ok: false, error: req.t('Grozs ir tukšs.') });
  res.json({ ok: true, token });
});
router.post('/api/cart/sync', syncLimiter, (req, res) => {
  res.json({ ok: true, ...require('../src/saved-carts').sync({ token: req.body.token, user: req.user, lang: req.lang, items: req.body.items }) });
});
// Содержимое корзины по ссылке из письма: только id и количество, без e-mail
router.get('/api/cart/saved/:token', syncLimiter, (req, res) => {
  const sc = require('../src/saved-carts');
  const row = sc.byToken(req.params.token);
  res.set('Cache-Control', 'no-store').json({ items: row ? sc.liveItems(row).map((i) => ({ id: i.id, qty: i.qty, ...(i.text ? { text: i.text } : {}) })) : [] });
});
router.get('/cart/stop', (req, res) => {
  const ok = require('../src/saved-carts').stop(req.query.e, req.query.t);
  res.status(ok ? 200 : 400).render('error', ok
    ? { mark: req.t('Paldies.'), title: req.t('Atgādinājumi izslēgti'), message: req.t('Atgādinājumus par grozu vairs nesūtīsim.') }
    : { title: req.t('Saite nav derīga'), message: req.t('Lūdzu, rakstiet mums, un mēs jūs atrakstīsim manuāli.') });
});

// Пересчёт корзины на сервере (цены берутся только из БД)
function priceCart(rawItems, { code, email, country } = {}) {
  const s = settings();
  const items = [];
  const getP = db.prepare(`SELECT p.id, p.title, p.title_en, p.title_ru, par.title AS par_title, par.title_en AS par_title_en, par.title_ru AS par_title_ru, COALESCE(par.slug, p.slug) AS slug, p.price_cents, p.cost_cents, COALESCE(NULLIF(p.image, ''), par.image) AS image, p.stock, p.supplier_id, p.supplier_sku, COALESCE(par.personal, p.personal) AS personal_tpl
    FROM products p LEFT JOIN products par ON par.id = p.parent_id
    WHERE p.id = ? AND p.active = 1 AND NOT EXISTS (SELECT 1 FROM products c WHERE c.parent_id = p.id AND c.active = 1)`);
  for (const r of Array.isArray(rawItems) ? rawItems.slice(0, 50) : []) {
    const p = getP.get(Number(r.id));
    if (!p) continue;
    const qty = Math.min(Math.max(1, parseInt(r.qty, 10) || 1), 99, Math.max(p.stock, 0));
    if (qty < 1) continue;
    // Имя не проходит проверку — товар без имени молча не продаём
    const own = r.text || (personal.template(p.personal_tpl) || {}).required ? personal.check(p.personal_tpl, r.text) : null;
    if (own && own.error) continue;
    items.push({ ...p, personal: own ? own.text : null, qty, line_cents: p.price_cents * qty });
  }
  const subtotal = items.reduce((a, i) => a + i.line_cents, 0);
  // Поле «Promokods» принимает и код подарочного сертификата (TB-XXXX-XXXX)
  const gc = code && items.length ? giftcards.check(code) : null;
  const pr = gc ? { ok: false, discount: 0, freeShipping: false }
    : code && items.length ? promo.evaluate(code, { subtotal, email }) : { ok: false, discount: 0, freeShipping: false };
  const discount = pr.ok ? pr.discount : 0;
  const afterDiscount = subtotal - discount;
  const rule = shippingRule(country, s);
  const freeFrom = rule.freeFrom;
  const shipping = items.length && !pr.freeShipping && !(freeFrom && afterDiscount >= freeFrom) ? rule.cents : 0;
  // За пределами ЕС латвийский НДС не начисляется (экспорт), импортные сборы платит получатель
  const vatRate = rule.eu ? vatRateOf(s) : null;
  const total = afterDiscount + shipping;
  const gift = gc && gc.ok ? giftcards.applicable(gc.card.balance_cents, total) : 0;
  return { items, subtotal, discount, afterDiscount, shipping, total, gift, giftCard: gc, payable: total - gift, freeFrom, promo: pr, vatRate, eu: rule.eu };
}

const isCard = (i) => (personal.template(i.personal_tpl) || {}).kind === 'card';
const cartTitle = (req, res, i) => variantTitle(res.locals.tf(i, 'title'), req.lang, res.locals.tf(i, 'par_title'));
// Название в заказе: имя покупателя видно в письмах, счёте, Stripe и админке
const itemTitle = (req, res, i) => `${cartTitle(req, res, i)}${i.personal ? ` (${req.t(isCard(i) ? 'teksts' : 'vārds')}: ${i.personal.replace(/\n+/g, ' / ')})` : ''}`;

const promoMessage = (req, res, pr) => (pr && pr.error ? req.t(pr.error, pr.params && pr.params.sumCents ? { sum: res.locals.fmt(pr.params.sumCents) } : undefined) : null);

// Ответ для поля кода, когда введён подарочный сертификат
function giftJson(req, res, c) {
  const g = c.giftCard;
  if (!g.ok) return { ok: false, code: g.card.code, error: req.t(g.error) };
  const left = g.card.balance_cents - c.gift;
  return { ok: true, gift: true, code: g.card.code, rowLabel: req.t('Dāvanu karte'),
    label: `${req.t('Dāvanu karte')}${left > 0 ? ` (${req.t('atlikums')} ${res.locals.fmt(left)})` : ''}`,
    discount: c.gift ? `−${res.locals.fmt(c.gift)}` : null };
}

router.post('/api/cart', (req, res) => {
  const c = priceCart(req.body.items, { code: req.body.code, country: req.body.country });
  res.json({
    promo: req.body.code && c.giftCard ? giftJson(req, res, c) : req.body.code ? {
      ok: c.promo.ok, code: c.promo.ok ? c.promo.promo.code : promo.normalize(req.body.code),
      label: c.promo.ok ? promo.label(c.promo.promo, res.locals.fmt, req.t) : null,
      discount: c.discount ? `−${res.locals.fmt(c.discount)}` : null,
      error: promoMessage(req, res, c.promo),
    } : null,
    items: c.items.map((i) => ({ id: i.id, title: cartTitle(req, res, i), text: i.personal || undefined, textLabel: i.personal ? req.t(isCard(i) ? 'Teksts' : 'Vārds') : undefined, slug: i.slug, image: i.image, qty: i.qty, price: res.locals.fmt(i.price_cents), line: res.locals.fmt(i.line_cents), stock: i.stock })),
    subtotal: res.locals.fmt(c.subtotal),
    shipping: c.shipping ? res.locals.fmt(c.shipping) : req.t('Bez maksas'),
    total: res.locals.fmt(c.payable),
    vat: c.vatRate ? res.locals.fmt(vatIncluded(c.total, c.vatRate)) : null,
    outsideEu: !c.eu,
    personal: c.items.some((i) => i.personal),
    toFree: c.freeFrom && !c.promo.freeShipping && c.afterDiscount < c.freeFrom ? res.locals.fmt(c.freeFrom - c.afterDiscount) : null,
    freePct: c.freeFrom ? Math.min(100, Math.round((c.afterDiscount / c.freeFrom) * 100)) : 100,
  });
});

router.get('/checkout', (req, res) => {
  const form = { ...(req.user || {}) };
  if (!form.country_code && form.country) form.country_code = (COUNTRIES.find(([, n]) => n.toLowerCase() === String(form.country).toLowerCase()) || [])[0];
  const paused = settings().shop_paused === '1';
  res.render('checkout', { title: req.t('Pasūtījuma noformēšana'), form, error: paused ? res.locals.ts('pause_message') : null, stripeOn: !!stripe, COUNTRIES, NEED_STATE });
});

router.post('/checkout', async (req, res, next) => {
  try {
    const s = settings();
    let raw = [];
    try { raw = JSON.parse(req.body.cart || '[]'); } catch { raw = []; }
    const email0 = String(req.body.email || '').trim().toLowerCase();
    const code = promo.normalize(req.body.promo);
    const c = priceCart(raw, { code, email: email0, country: String(req.body.country_code || '').trim().toUpperCase() });
    const f = {};
    for (const k of ['email', 'name', 'phone', 'address', 'city', 'zip', 'country_code', 'state']) f[k] = String(req.body[k] || '').trim().slice(0, 200);
    f.email = f.email.toLowerCase();
    f.country_code = f.country_code.toUpperCase();
    f.country = COUNTRY_NAME[f.country_code] || '';
    // Поле видно только для стран из NEED_STATE; автозаполнение браузера для остальных не сохраняем
    f.state = NEED_STATE.includes(f.country_code) ? f.state.toUpperCase() : '';
    const errors = [];
    if (s.shop_paused === '1') errors.push(res.locals.ts('pause_message'));
    if (!c.items.length) errors.push(req.t('Grozs ir tukšs.'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) errors.push(req.t('Norādiet derīgu e-pasta adresi.'));
    for (const [k, msg] of [['name', 'Norādiet vārdu.'], ['address', 'Norādiet adresi.'], ['city', 'Norādiet pilsētu.'], ['zip', 'Norādiet pasta indeksu.'], ['country', 'Norādiet valsti.']]) if (!f[k]) errors.push(req.t(msg));
    if (NEED_STATE.includes(f.country_code) && !/^[A-Z]{2,3}$/.test(f.state)) errors.push(req.t('Norādiet štata/provinces kodu (piemēram, CA vai NY).'));
    if (!req.body.agree) errors.push(req.t('Nepieciešama piekrišana pārdošanas noteikumiem.'));
    if (c.giftCard && !c.giftCard.ok) errors.push(req.t(c.giftCard.error));
    else if (code && !c.giftCard && !c.promo.ok) errors.push(promoMessage(req, res, c.promo) || req.t('Promokods nav atrasts.'));
    if (errors.length) return res.status(400).render('checkout', { title: req.t('Pasūtījuma noformēšana'), form: { ...f, promo: code }, error: errors.join(' '), stripeOn: !!stripe, COUNTRIES, NEED_STATE });

    const gift = c.gift || 0;
    const method = c.payable === 0 ? 'gift_card' : stripe ? 'stripe' : 'manual';
    const number = orderNumber();
    const cost = c.items.reduce((a, i) => a + i.cost_cents * i.qty, 0);
    const orderId = db.transaction(() => {
      const id = db.prepare(`INSERT INTO orders(number, user_id, email, name, phone, address, city, zip, country, country_code, state, subtotal_cents, shipping_cents, total_cents, cost_cents, currency, payment_method, lang, promo_code, discount_cents, vat_rate, gift_card_code, gift_cents)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(number, req.user ? req.user.id : null, f.email, f.name, f.phone, f.address, f.city, f.zip, f.country, f.country_code, f.state || null,
        c.subtotal, c.shipping, c.total, cost, s.currency, method, req.lang, c.promo.ok ? c.promo.promo.code : null, c.discount, c.vatRate, gift ? c.giftCard.card.code : null, gift).lastInsertRowid;
      const ins = db.prepare('INSERT INTO order_items(order_id, product_id, supplier_id, supplier_sku, title, image, qty, price_cents, cost_cents, personal, personal_tpl) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
      for (const i of c.items) ins.run(id, i.id, i.supplier_id, i.supplier_sku, itemTitle(req, res, i), i.image, i.qty, i.price_cents, i.cost_cents, i.personal, i.personal ? i.personal_tpl : null);
      return id;
    })();
    stats.step(req, ['order']);

    res.cookie('last_order', number, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 3600 * 1000 });
    if (method === 'gift_card') {
      // Весь заказ оплачен сертификатом — карта не нужна
      await markPaid(orderId, `gift:${c.giftCard.card.code}`);
      return res.redirect(303, `/checkout/success?order=${number}`);
    }
    if (stripe) {
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
      const session = await createCheckout({ order, items: c.items.map((i) => ({ ...i, title: itemTitle(req, res, i) })), baseUrl, lang: req.lang });
      return res.redirect(303, session.url);
    }
    // Ручной заказ: письмо покупателю и магазину (в фоне, чтобы не задерживать ответ)
    notifyCustomer(orderId).then(() => notifyShop(orderId)).catch((e) => console.error('Письма о заказе:', e.message));
    return res.redirect(303, `/checkout/success?order=${number}`);
  } catch (e) { next(e); }
});

router.get('/checkout/success', async (req, res, next) => {
  try {
    const number = String(req.query.order || '');
    const order = db.prepare('SELECT * FROM orders WHERE number = ?').get(number);
    const allowed = order && (req.cookies.last_order === number || (req.user && (req.user.id === order.user_id || req.user.role === 'admin')));
    if (!allowed) return res.redirect('/');
    if (stripe && req.query.session_id && order.status === 'pending') {
      const session = await stripe.checkout.sessions.retrieve(String(req.query.session_id));
      if (session.payment_status === 'paid' && session.metadata.order_id === String(order.id)) {
        await markPaid(order.id, session.payment_intent || session.id);
      }
    }
    const fresh = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
    const inv = require('../src/invoice');
    const invoiceLink = inv.hasInvoice(fresh) ? inv.invoiceUrl(fresh.number).replace(/^https?:\/\/[^/]+/, '') : null;
    res.render('success', { title: req.t('Paldies par pasūtījumu!'), order: fresh, items, invoiceLink });
  } catch (e) { next(e); }
});

// Подарочный сертификат: покупка (оплата Stripe), код приходит на e-pasts после оплаты
const giftForm = (req, res, extra = {}) => res.render('giftcard', {
  title: req.t('Dāvanu karte'), AMOUNTS: giftcards.AMOUNTS, VALID_MONTHS: giftcards.VALID_MONTHS, stripeOn: !!stripe,
  form: { amount: 3000, email: req.user ? req.user.email : '', name: req.user ? req.user.name : '' }, error: null,
  cancelled: !!req.query.cancelled, paused: settings().shop_paused === '1',
  metaDesc: req.t('Topbaltic dāvanu karte 20, 30 vai 50 € apmērā. Kods atnāk e-pastā uzreiz pēc apmaksas, derīga 12 mēnešus.'), ...extra });

router.get('/gift-card', (req, res) => giftForm(req, res));

router.post('/gift-card', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false }), async (req, res, next) => {
  try {
    const f = {};
    for (const k of ['email', 'name', 'recipient_email', 'recipient_name']) f[k] = String(req.body[k] || '').trim().slice(0, 200);
    f.email = f.email.toLowerCase(); f.recipient_email = f.recipient_email.toLowerCase();
    f.message = String(req.body.message || '').trim().slice(0, 300);
    f.amount = Number(req.body.amount);
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const errors = [];
    if (settings().shop_paused === '1') errors.push(res.locals.ts('pause_message'));
    if (!stripe) errors.push(req.t('Tiešsaistes apmaksa pašlaik nav pieejama.'));
    if (!giftcards.AMOUNTS.includes(f.amount)) errors.push(req.t('Izvēlieties summu.'));
    if (!re.test(f.email)) errors.push(req.t('Norādiet derīgu e-pasta adresi.'));
    if (f.recipient_email && !re.test(f.recipient_email)) errors.push(req.t('Saņēmēja e-pasta adrese nav derīga.'));
    if (!req.body.agree) errors.push(req.t('Nepieciešama piekrišana pārdošanas noteikumiem.'));
    if (errors.length) { res.status(400); return giftForm(req, res, { form: f, error: errors.join(' ') }); }
    const id = giftcards.create({ amount: f.amount, buyerName: f.name, buyerEmail: f.email, recipientName: f.recipient_name, recipientEmail: f.recipient_email, message: f.message, lang: req.lang });
    res.cookie('last_gift', String(id), { httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 3600 * 1000 });
    const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
    const session = await createGiftCheckout({ card: { id, amount_cents: f.amount, buyer_email: f.email }, baseUrl, lang: req.lang });
    return res.redirect(303, session.url);
  } catch (e) { next(e); }
});

router.get('/gift-card/success', async (req, res, next) => {
  try {
    const id = Number(req.query.gc);
    if (!id || req.cookies.last_gift !== String(id)) return res.redirect('/gift-card');
    let card = db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(id);
    if (!card) return res.redirect('/gift-card');
    if (stripe && req.query.session_id && card.status === 'pending') {
      const session = await stripe.checkout.sessions.retrieve(String(req.query.session_id));
      if (session.payment_status === 'paid' && session.metadata.gift_card_id === String(id)) card = await giftcards.activate(id, session.payment_intent || session.id);
    }
    res.render('giftcard-success', { title: req.t('Paldies par pirkumu!'), card, noindex: true });
  } catch (e) { next(e); }
});

// Счёт PDF по ссылке из письма или со страницы «Спасибо» (подписанный токен)
router.get('/invoice/:number.pdf', (req, res, next) => {
  const inv = require('../src/invoice');
  const order = db.prepare('SELECT * FROM orders WHERE number = ?').get(String(req.params.number));
  if (!order || !inv.hasInvoice(order) || !inv.checkInvoiceToken(order.number, req.query.t)) return next();
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  res.type('application/pdf').set('Content-Disposition', `inline; filename="rekins-${order.number}.pdf"`).set('Cache-Control', 'private, no-store');
  inv.renderInvoice(order, items, req.lang, res);
});

/* ---------- Отслеживание заказа без аккаунта ---------- */
const trackLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
const findOrder = (number, email) => db.prepare('SELECT * FROM orders WHERE number = ? AND lower(email) = ?')
  .get(String(number || '').trim().toUpperCase(), String(email || '').trim().toLowerCase());
router.get('/track', (req, res) => {
  res.render('track', { title: req.t('Pasūtījuma izsekošana'), form: { number: String(req.query.order || '').slice(0, 40) }, order: null, items: [], error: null });
});
router.post('/track', trackLimiter, (req, res) => {
  const form = { number: String(req.body.number || '').trim().slice(0, 40), email: String(req.body.email || '').trim().slice(0, 200) };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) return res.status(400).render('track', { title: req.t('Pasūtījuma izsekošana'), form, order: null, items: [], error: req.t('Norādiet derīgu e-pasta adresi.') });
  const order = findOrder(form.number, form.email);
  if (!order) return res.status(404).render('track', { title: req.t('Pasūtījuma izsekošana'), form, order: null, items: [], error: req.t('Pasūtījums ar šādu numuru un e-pastu nav atrasts.') });
  showTracked(req, res, order);
});
router.get('/track/:number/:token', trackLimiter, (req, res) => {
  const number = String(req.params.number).slice(0, 40);
  const order = require('../src/marketing').checkTrackToken(number, req.params.token) && db.prepare('SELECT * FROM orders WHERE number = ?').get(number);
  if (!order) return res.redirect(302, `/track?order=${encodeURIComponent(number)}`);
  res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' });
  showTracked(req, res, order);
});
function showTracked(req, res, order) {
  const items = db.prepare('SELECT title, qty, image, personal FROM order_items WHERE order_id = ?').all(order.id);
  const inv = require('../src/invoice');
  res.render('track', { title: req.t('Pasūtījuma izsekošana'), form: {}, order, items, error: null,
    invoiceLink: inv.hasInvoice(order) ? inv.invoiceUrl(order.number).replace(/^https?:\/\/[^/]+/, '') : null });
}

/* ---------- Отзывы: только покупатели, после проверки в админке ---------- */
const reviewLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
// Фото к отзыву: браузер присылает уменьшенный JPEG в base64 (public/js/app.js). Показываем только одобренные.
const PHOTO_MAX = 700 * 1024;
function reviewPhoto(v) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(v || ''));
  const b = m && Buffer.from(m[1], 'base64');
  return b && b.length > 100 && b.length <= PHOTO_MAX && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9 ? b : null;
}
router.get('/review-photo/:id.jpg', (req, res, next) => {
  const ph = db.prepare("SELECT ph.data FROM review_photos ph JOIN reviews r ON r.id = ph.review_id WHERE ph.review_id = ? AND r.status = 'approved'").get(Number(req.params.id) || 0);
  if (!ph) return next();
  res.set('Cache-Control', 'public, max-age=3600').type('image/jpeg').send(ph.data);
});
router.post('/product/:slug/review', reviewLimiter, async (req, res, next) => {
  try {
    const p = db.prepare('SELECT id, slug FROM products WHERE slug = ? AND active = 1').get(req.params.slug);
    if (!p) return next();
    const back = (key) => res.redirect(303, `/product/${p.slug}?review=${key}#reviews`);
    if (req.body.website) return back('sent');
    const rating = Math.round(Number(req.body.rating));
    const body = String(req.body.body || '').trim().slice(0, 2000);
    const name = String(req.body.name || '').trim().slice(0, 60);
    if (!(rating >= 1 && rating <= 5) || body.length < 10 || !name) return back('invalid');
    const order = findOrder(req.body.order_number, req.body.email);
    const bought = order && ['paid', 'processing', 'shipped', 'delivered'].includes(order.status)
      && db.prepare('SELECT 1 FROM order_items oi LEFT JOIN products v ON v.id = oi.product_id WHERE oi.order_id = ? AND (oi.product_id = ? OR v.parent_id = ?)').get(order.id, p.id, p.id);
    if (!bought) return back('notbought');
    const photo = reviewPhoto(req.body.photo);
    if (req.body.photo && !photo) return back('photo');
    try {
      const added = db.prepare('INSERT INTO reviews(product_id, order_id, name, email, rating, body, lang) VALUES(?,?,?,?,?,?,?)').run(p.id, order.id, name, order.email, rating, body, req.lang);
      if (photo) db.prepare('INSERT INTO review_photos(review_id, data) VALUES(?, ?)').run(added.lastInsertRowid, photo);
    } catch (e) { if (/UNIQUE/.test(e.message)) return back('dupe'); throw e; }
    const to = shopInbox(settings());
    if (to) sendMail({ to, subject: `${settings().store_name}: новый отзыв (${rating}★) — проверьте`, text: `${name}: ${body}${photo ? '\n\n(есть фото)' : ''}\n\nОдобрить: ${process.env.BASE_URL || ''}/admin/reviews` }).catch(() => {});
    back('sent');
  } catch (e) { next(e); }
});

// Условия и информация об отказе в PDF (то же, что прикладывается к письму о заказе)
router.get('/page/:slug(terms|returns).pdf', async (req, res, next) => {
  try {
    res.type('application/pdf').set('Content-Disposition', `inline; filename="${req.params.slug}.pdf"`);
    await require('../src/legal-pdf').renderLegalPdf({ lang: res.locals.lang }, res);
  } catch (e) { next(e); }
});

const PAGES = {
  terms: 'Pārdošanas noteikumi', privacy: 'Privātuma politika', returns: 'Atgriešana un maiņa', shipping: 'Piegāde un apmaksa', contacts: 'Kontakti', business: 'Dāvanas uzņēmumiem', zimes: 'Latvju zīmju nozīme', about: 'Par mums', // ключи перевода
};
router.get('/page/:slug', (req, res, next) => {
  if (!PAGES[req.params.slug]) return next();
  const form = ['contacts', 'business'].includes(req.params.slug) && req.user ? { name: req.user.name, email: req.user.email } : {};
  if (req.params.slug === 'business') form.subject = req.t('Sadarbība');
  const metaDesc = req.params.slug === 'zimes' ? req.t('Ko nozīmē latvju zīmes: Auseklis, Jumis, Māras zīme, Saule, Ūsiņš un citas. Kuras ir aizsardzības zīmes, kuras nes laimi un veiksmi, ar attēliem.')
    : req.params.slug === 'about' ? req.t('Kas ir Topbaltic: neliels Latvijas interneta veikals ar pašu zīmētiem dizainiem, kurus izgatavojam pēc pasūtījuma.') : '';
  const nameMug = req.params.slug === 'business' && namedays.products().some((p) => p.personal === 'josta-mug');
  res.render('page', { title: req.t(PAGES[req.params.slug]), slug: req.params.slug, nameMug, form, error: null, sent: !!req.query.sent, metaDesc,
    fullTitle: req.params.slug === 'zimes' ? req.t('Latvju zīmes un to nozīme: aizsardzības zīmes, Auseklis, Jumis, Māra') : '' });
});

/* ---------- Статьи ---------- */
router.get('/raksti', (req, res) => {
  const list = articles.list(req.lang);
  res.render('articles', { title: req.t('Raksti'), articles: list, ogImage: list[0].image, fullTitle: req.t('Raksti par latviskām dāvanām un tradīcijām'),
    metaDesc: req.t('Padomi, ko dāvināt, un stāsti par latvju zīmēm un tradīcijām.') });
});
router.get('/raksti/:slug', (req, res, next) => {
  const a = articles.get(req.params.slug, req.lang);
  if (!a) return next();
  res.render('article', { title: a.title, a, html: articles.html, fullTitle: a.seo, metaDesc: a.desc, ogImage: a.image, ogType: 'article', jsonLd: articles.jsonLd(res.locals, req.lang, a) });
});

/* ---------- Форма «Связаться с нами» ---------- */
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).render('page', { title: req.t('Kontakti'), slug: 'contacts', form: req.body || {}, sent: false,
    error: req.t('Pārāk daudz ziņojumu. Lūdzu, mēģiniet vēlreiz pēc stundas.') }),
});

router.post('/contact', contactLimiter, async (req, res, next) => {
  try {
    const f = {};
    for (const [k, max] of [['name', 120], ['email', 200], ['subject', 200], ['order_number', 40], ['message', 5000]]) f[k] = String(req.body[k] || '').trim().slice(0, max);
    f.email = f.email.toLowerCase();
    // Ловушка для ботов: скрытое поле должно остаться пустым
    if (req.body.website) return res.redirect(303, '/page/contacts?sent=1#contact');
    let error = null;
    if (!f.name) error = req.t('Norādiet vārdu.');
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) error = req.t('Norādiet derīgu e-pasta adresi.');
    else if (f.message.length < 10) error = req.t('Ziņojumam jābūt vismaz 10 rakstzīmes garam.');
    else if (!req.body.agree) error = req.t('Nepieciešama piekrišana privātuma politikai.');
    if (error) return res.status(400).render('page', { title: req.t('Kontakti'), slug: 'contacts', form: f, error, sent: false });

    db.prepare('INSERT INTO contact_messages(name, email, subject, order_number, message, lang, user_id) VALUES(?,?,?,?,?,?,?)')
      .run(f.name, f.email, f.subject || null, f.order_number || null, f.message, req.lang, req.user ? req.user.id : null);

    const s = settings();
    const to = shopInbox(s);
    if (to) {
      const text = `Новое сообщение с сайта ${s.store_name}\n\nИмя: ${f.name}\nEmail: ${f.email}\nТема: ${f.subject || '—'}\nЗаказ: ${f.order_number || '—'}\nЯзык: ${req.lang}\n\n${f.message}\n\nОтветьте на это письмо — ответ уйдёт покупателю.`;
      sendMail({ to, replyTo: f.email, subject: `${s.store_name}: ${f.subject || 'сообщение с сайта'} — ${f.name}`, text })
        .catch((e) => console.error('Ошибка отправки сообщения:', e.message));
    }
    res.redirect(303, '/page/contacts?sent=1#contact');
  } catch (e) { next(e); }
});

const baseUrlOf = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

router.get('/robots.txt', (req, res) => res.type('text/plain')
  .send(`User-agent: *\nDisallow: /admin\nDisallow: /account\nDisallow: /checkout\nDisallow: /cart\nDisallow: /order\nDisallow: /print\n\nSitemap: ${baseUrlOf(req)}/sitemap.xml\n`));

// Карта сайта для поисковиков: страницы на латышском и английском
router.get('/sitemap.xml', (req, res) => {
  const base = baseUrlOf(req);
  const paths = ['/', '/catalog', '/gift-card', ...(giftSets().length ? ['/sets'] : []), ...(valentine.season() ? ['/valentindiena'] : []), ...(namedays.available() ? ['/varda-diena'] : []), ...(abroad.available() ? ['/davanas-arzemes'] : []), ...Object.keys(PAGES).map((p) => `/page/${p}`), ...articles.paths()];
  db.prepare('SELECT slug FROM categories').all().forEach((c) => paths.push(`/catalog?cat=${c.slug}`));
  db.prepare('SELECT slug FROM products WHERE active = 1 AND parent_id IS NULL').all().forEach((p) => paths.push(`/product/${p.slug}`));
  if (aff.inMenu()) paths.push('/mode');
  const esc = (u) => u.replace(/&/g, '&amp;');
  const url = (p, l) => esc(`${base}${p}${p.includes('?') ? '&' : '?'}lang=${l}`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${paths.map((p) => ['lv', 'en', 'ru'].map((l) => `  <url><loc>${url(p, l)}</loc>${['lv', 'en', 'ru'].map((a) => `<xhtml:link rel="alternate" hreflang="${a}" href="${url(p, a)}"/>`).join('')}</url>`).join('\n')).join('\n')}\n</urlset>`;
  res.type('application/xml').send(xml);
});

/* ---------- Отписка от рассылки ---------- */
const handleUnsub = (req, res) => {
  const email = String(req.query.e || req.body.e || '').trim().toLowerCase();
  const ok = require('../src/newsletter').unsubscribe(email, req.query.t || req.body.t);
  if (req.method === 'POST') return res.status(ok ? 200 : 400).send(ok ? 'ok' : 'invalid');
  res.status(ok ? 200 : 400).render('error', ok
    ? { mark: req.t('Paldies.'), title: req.t('Jūs esat atrakstījies'), message: req.t('Jūs vairs nesaņemsiet mūsu jaunumus. Paldies, ka bijāt ar mums!') }
    : { title: req.t('Saite nav derīga'), message: req.t('Lūdzu, rakstiet mums, un mēs jūs atrakstīsim manuāli.') });
};
// Фид товаров для Google Merchant Center (Google Shopping)
router.get('/feed/google.xml', (req, res) => {
  const s = settings();
  const base = baseUrlOf(req);
  const lang = ['en', 'ru'].includes(req.query.lang) ? req.query.lang : 'lv';
  const en = lang !== 'lv';
  const x = (v) => String(v ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
  const strip = (h) => String(h || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 4900);
  const rows = db.prepare(`SELECT p.*, par.slug AS pslug, COALESCE(p.photos, par.photos) AS photo_list, par.title AS ptitle, par.title_en AS ptitle_en, par.title_ru AS ptitle_ru, par.description AS pdesc, par.description_en AS pdesc_en, par.description_ru AS pdesc_ru, COALESCE(NULLIF(p.image, ''), par.image) AS img, c.name AS cat
    FROM products p LEFT JOIN products par ON par.id = p.parent_id LEFT JOIN categories c ON c.id = COALESCE(p.category_id, par.category_id)
    WHERE p.active = 1 AND (p.parent_id IS NULL OR par.active = 1) AND NOT EXISTS (SELECT 1 FROM products v WHERE v.parent_id = p.id AND v.active = 1)`).all();
  const price = (c) => `${(c / 100).toFixed(2)} ${s.currency}`;
  // Категория Google (google_product_category): по категории магазина, для «мелочей» — по названию товара.
  // Пусто, если подходящей категории нет (например, наклейки).
  const GPC = [
    [/apģērb|cloth|одежд|krekl|t-shirt|hūdij|hoodie|džemper|sweatshirt|topiņ|tank/i, 'Apparel & Accessories > Clothing > Shirts & Tops'],
    [/cepur|hat|beanie|cap|шапк/i, 'Apparel & Accessories > Clothing Accessories > Hats'],
    [/krūz|mug|круж/i, 'Home & Garden > Kitchen & Dining > Tableware > Drinkware > Mugs'],
    [/plakāt|poster|постер/i, 'Home & Garden > Decor > Artwork > Posters, Prints, & Visual Artwork'],
    [/som|bag|tote|сумк/i, 'Luggage & Bags > Shopping Totes'],
    [/kartīt|card|открытк/i, 'Arts & Entertainment > Party & Celebration > Gift Giving > Greeting & Note Cards'],
  ];
  const gpcOf = (p) => {
    const name = `${p.ptitle || p.title || ''}`;
    const hit = GPC.find(([re]) => re.test(name)) || GPC.slice(0, 5).find(([re]) => re.test(p.cat || ''));
    return hit ? hit[1] : '';
  };
  const items = rows.map((p) => {
    const parts = String(p.title || '').split(' / ');
    const variantPart = p.parent_id && parts.length > 1 ? parts.slice(1).join(' / ') : '';
    const baseTitle = (lang !== 'lv' && (p.parent_id ? p[`ptitle_${lang}`] : p[`title_${lang}`])) || (p.parent_id ? p.ptitle : p.title) || p.title;
    const title = variantPart ? `${baseTitle} / ${variantPart}` : baseTitle;
    // Наши описания живут в основной карточке; у вариантов — общий текст Printful
    const desc = strip((lang !== 'lv' && (p[`pdesc_${lang}`] || p[`description_${lang}`])) || p.pdesc || p.description || title);
    const vp = variantPart.split(' / ');
    const sizeRe = /^(\d?X{0,3}S|S|M|L|\d?X{1,3}L|One size|\d+(\.\d+)?\s*(oz|cm|″.*|in)|\d+″?×\d+″?( cm)?)$/i;
    const size = vp.length && sizeRe.test(vp[vp.length - 1]) ? vp[vp.length - 1] : '';
    const color = vp.length > (size ? 1 : 0) ? vp[0] : '';
    const link = `${base}/product/${p.pslug || p.slug}${p.parent_id ? `?v=${p.id}` : ''}${en ? `${p.parent_id ? '&' : '?'}lang=${lang}` : ''}`;
    applyPriorPrice(p);
    return `<item>
<g:id>${p.id}</g:id>${p.parent_id ? `<g:item_group_id>${p.parent_id}</g:item_group_id>` : ''}
<g:title>${x(title.slice(0, 150))}</g:title>
<g:description>${x(desc)}</g:description>
<g:link>${x(link)}</g:link>
${p.img && /^https?:/.test(p.img) ? `<g:image_link>${x(p.img)}</g:image_link>` : p.img ? `<g:image_link>${x(base + p.img)}</g:image_link>` : ''}${String(p.photo_list || '').split(/\s+/).filter(Boolean).slice(0, 10).map((u) => `<g:additional_image_link>${x(/^https?:/.test(u) ? u : base + u)}</g:additional_image_link>`).join('')}
<g:availability>${p.stock > 0 ? 'in_stock' : 'out_of_stock'}</g:availability>
${p.compare_at_cents ? `<g:price>${price(p.compare_at_cents)}</g:price><g:sale_price>${price(p.price_cents)}</g:sale_price>` : `<g:price>${price(p.price_cents)}</g:price>`}
<g:condition>new</g:condition><g:identifier_exists>no</g:identifier_exists><g:brand>${x(s.store_name)}</g:brand>
${p.cat ? `<g:product_type>${x(p.cat)}</g:product_type>` : ''}${gpcOf(p) ? `<g:google_product_category>${x(gpcOf(p))}</g:google_product_category>` : ''}${color ? `<g:color>${x(color)}</g:color>` : ''}${size ? `<g:size>${x(size)}</g:size>` : ''}
</item>`;
  });
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>
<title>${x(s.store_name)}</title><link>${x(base)}</link><description>${x(res.locals.ts ? res.locals.ts('store_tagline') : s.store_tagline || s.store_name)}</description>
${items.join('\n')}
</channel></rss>`);
});

router.get('/unsubscribe', handleUnsub);

/* ---------- Подписка на новости ---------- */
router.get('/subscribe/confirm', (req, res) => {
  const email = String(req.query.e || '').trim().toLowerCase();
  const ok = require('../src/newsletter').confirm(email, req.query.t);
  if (!ok) return res.status(400).render('error', { title: req.t('Saite nav derīga'), message: req.t('Lūdzu, pierakstieties vēlreiz.') });
  let w = null;
  try { w = require('../src/marketing').issueWelcome(email); } catch (e) { console.error('Код за подписку:', e.message); }
  const message = req.t('Tagad jūs saņemsiet mūsu jaunumus. Atrakstīties varat jebkurā laikā.')
    + (w ? ` ${req.t('Jūsu atlaide pirmajam pasūtījumam')}: −${w.percent}%, ${req.t('promokods')} ${w.code} (${req.t('derīgs līdz')} ${w.until}). ${req.t('Mēs to nosūtījām arī uz jūsu e-pastu.')}` : '');
  res.render('error', { mark: req.t('Paldies.'), title: req.t('Pierakstīšanās apstiprināta'), message });
});

// Ссылка из письма-напоминания: новая сессия Stripe для того же неоплаченного заказа
router.get('/order/:number/pay', async (req, res, next) => {
  try {
    const number = String(req.params.number || '');
    const mk = require('../src/marketing');
    const order = db.prepare('SELECT * FROM orders WHERE number = ?').get(number);
    if (!order || !mk.checkPayToken(number, req.query.t)) return res.status(404).render('error', { title: req.t('Saite nav derīga'), message: req.t('Lūdzu, pierakstieties vēlreiz.') });
    res.cookie('last_order', number, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 3600 * 1000 });
    if (order.status !== 'pending') return res.redirect(303, `/checkout/success?order=${encodeURIComponent(number)}`);
    if (!stripe || order.payment_method !== 'stripe' || settings().shop_paused === '1') return res.redirect(303, '/cart');
    const items = db.prepare('SELECT title, image, qty, price_cents FROM order_items WHERE order_id = ?').all(order.id);
    const session = await createCheckout({ order, items, baseUrl: baseUrlOf(req), lang: ['en', 'ru'].includes(order.lang) ? order.lang : 'lv' });
    res.redirect(303, session.url);
  } catch (e) { next(e); }
});

const subLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => (req.get('accept') || '').includes('json') ? res.status(429).json({ ok: false }) : res.redirect(303, '/') });
router.post('/subscribe', subLimiter, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (ok) {
    const r = db.prepare('INSERT INTO subscribers(email, lang, confirmed) VALUES(?, ?, 0) ON CONFLICT(email) DO NOTHING').run(email, req.lang);
    if (r.changes) require('../src/newsletter').sendConfirm({ email, lang: req.lang, baseUrl: baseUrlOf(req) }).catch((e) => console.error('Письмо подтверждения подписки:', e.message));
  }
  if ((req.get('accept') || '').includes('json')) return res.status(ok ? 200 : 400).json({ ok });
  const back = String(req.get('referer') || '/');
  res.redirect(303, back.startsWith(baseUrlOf(req)) || back.startsWith('/') ? back : '/');
});

module.exports = router;
