const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'store.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer',
  phone TEXT, address TEXT, city TEXT, zip TEXT, country TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'manual',  -- manual | email | webhook
  email TEXT,
  webhook_url TEXT,
  api_key TEXT,
  shipping_days TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  description TEXT,
  price_cents INTEGER NOT NULL,
  compare_at_cents INTEGER,
  cost_cents INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  gallery TEXT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  supplier_sku TEXT,
  supplier_url TEXT,
  stock INTEGER NOT NULL DEFAULT 100,
  featured INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  rating REAL NOT NULL DEFAULT 4.8,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT UNIQUE NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  zip TEXT NOT NULL,
  country TEXT NOT NULL,
  subtotal_cents INTEGER NOT NULL,
  shipping_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL,
  cost_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | paid | processing | shipped | delivered | cancelled | refunded
  payment_method TEXT NOT NULL DEFAULT 'stripe',
  payment_ref TEXT,
  tracking_number TEXT,
  tracking_url TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  supplier_id INTEGER,
  supplier_sku TEXT,
  title TEXT NOT NULL,
  image TEXT,
  qty INTEGER NOT NULL,
  price_cents INTEGER NOT NULL,
  cost_cents INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS supplier_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'queued', -- queued | sent | failed | manual | shipped
  response TEXT,
  tracking_number TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT,
  order_number TEXT,
  message TEXT NOT NULL,
  lang TEXT,
  user_id INTEGER,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  lang TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS promo_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL COLLATE NOCASE,
  type TEXT NOT NULL DEFAULT 'percent',      -- percent | fixed | free_shipping
  value INTEGER NOT NULL DEFAULT 0,          -- проценты или центы
  min_order_cents INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT,                            -- YYYY-MM-DD
  ends_at TEXT,                              -- YYYY-MM-DD (включительно)
  max_uses INTEGER,                          -- NULL = без ограничений
  used_count INTEGER NOT NULL DEFAULT 0,
  once_per_customer INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'all',      -- all | lv | en
  status TEXT NOT NULL DEFAULT 'sending',    -- sending | sent | failed
  total INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);

-- Заявления об отказе от договора (Директива ЕС 2023/2673, «кнопка отказа»)
CREATE TABLE IF NOT EXISTS withdrawals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number TEXT NOT NULL,
  order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  items TEXT,                                -- какие товары (пусто = весь заказ)
  lang TEXT,
  user_id INTEGER,
  status TEXT NOT NULL DEFAULT 'new',        -- new | done
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT NOT NULL,
  lang TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  reply TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_once ON reviews(product_id, order_id);
-- Статистика без cookies: только суммы по дням, без IP и идентификаторов
CREATE TABLE IF NOT EXISTS stats_views (
  day TEXT NOT NULL, path TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path)
);
CREATE TABLE IF NOT EXISTS stats_refs (
  day TEXT NOT NULL, source TEXT NOT NULL, visits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, source)
);
CREATE TABLE IF NOT EXISTS stats_days (
  day TEXT PRIMARY KEY, visitors INTEGER NOT NULL DEFAULT 0, views INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE INDEX IF NOT EXISTS idx_products_cat ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
`);

// Миграции для существующих баз
function addColumn(table, col, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
addColumn('orders', 'country_code', 'TEXT');
addColumn('orders', 'state', 'TEXT');
addColumn('orders', 'paid_at', 'TEXT');
addColumn('orders', 'vat_rate', 'REAL'); // ставка НДС (%), включённого в цену; NULL — без НДС
addColumn('users', 'country_code', 'TEXT');
addColumn('supplier_orders', 'external_id', 'TEXT');
addColumn('supplier_orders', 'tracking_url', 'TEXT');
addColumn('supplier_orders', 'charged_cents', 'INTEGER'); // сколько поставщик взял за заказ: товар, доставка, НДС (src/profit.js)
addColumn('products', 'parent_id', 'INTEGER');
// 1 — товар скрыла синхронизация Printful (его там не было); вернётся сам, когда снова появится.
// Товар, выключенный вручную в админке, синхронизация не включает.
addColumn('products', 'pf_hidden', 'INTEGER NOT NULL DEFAULT 0');
addColumn('products', 'variant_label', 'TEXT');
addColumn('products', 'title_en', 'TEXT');
addColumn('products', 'size_guide', 'TEXT'); // замеры из каталога Printful (src/sizes.js)
addColumn('products', 'personal', 'TEXT');   // шаблон печати с именем покупателя (src/personal.js)
addColumn('order_items', 'personal', 'TEXT');     // текст покупателя
addColumn('order_items', 'personal_tpl', 'TEXT'); // шаблон на момент заказа
addColumn('products', 'photos', 'TEXT');     // свои фото, первыми в галерее; синхронизация их не трогает
addColumn('products', 'description_en', 'TEXT');
// GPSR (Regula 2023/988) и состав ткани (Regula 1007/2011)
addColumn('products', 'composition', 'TEXT');
addColumn('products', 'composition_en', 'TEXT');
addColumn('products', 'safety_info', 'TEXT');
addColumn('products', 'safety_info_en', 'TEXT');
addColumn('suppliers', 'gpsr_manufacturer', 'TEXT'); // пусто = производитель — наша компания (товар под нашей маркой)
addColumn('suppliers', 'gpsr_producer', 'TEXT');     // где фактически изготовлено
addColumn('suppliers', 'gpsr_eu_contact', 'TEXT');   // контакт по безопасности в ЕС
const PRINTFUL_GPSR = {
  producer: 'Printful Latvia AS, Ojāra Vācieša iela 6B, Rīga, LV-1004, Latvija',
  eu_contact: 'SINDEN VENTURES LIMITED (Printful), Markou Evgenikou 11, Mesa Geitonia, 4002 Limassol, Cyprus, gpsr@sindenventures.com',
};
function fillPrintfulGpsr() {
  db.prepare(`UPDATE suppliers SET gpsr_producer = ?, gpsr_eu_contact = ?
    WHERE (method = 'printful' OR lower(name) LIKE '%printful%') AND gpsr_producer IS NULL AND gpsr_eu_contact IS NULL`)
    .run(PRINTFUL_GPSR.producer, PRINTFUL_GPSR.eu_contact);
}
fillPrintfulGpsr();
addColumn('categories', 'name_en', 'TEXT');
addColumn('categories', 'name_ru', 'TEXT');
addColumn('products', 'title_ru', 'TEXT');       // русская витрина; пусто — латышское название
addColumn('products', 'description_ru', 'TEXT');
addColumn('products', 'composition_ru', 'TEXT');
addColumn('products', 'safety_info_ru', 'TEXT');
db.transaction(() => {
  for (const [col, texts] of Object.entries(require('./composition-ru'))) {
    const fill = db.prepare(`UPDATE products SET ${col}_ru = ? WHERE ${col} = ? AND ${col}_ru IS NULL`);
    for (const [lv, ru] of Object.entries(texts)) fill.run(ru, lv);
  }
})();
addColumn('orders', 'lang', "TEXT DEFAULT 'lv'");
addColumn('orders', 'promo_code', 'TEXT');
addColumn('orders', 'discount_cents', 'INTEGER NOT NULL DEFAULT 0');
// Подарочные сертификаты (многоцелевой ваучер: НДС не при продаже, а при оплате им заказа)
db.exec(`
CREATE TABLE IF NOT EXISTS gift_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE COLLATE NOCASE,              -- выдаётся после оплаты
  amount_cents INTEGER NOT NULL,
  balance_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',       -- pending | active | void
  buyer_name TEXT, buyer_email TEXT NOT NULL,
  recipient_name TEXT, recipient_email TEXT, message TEXT,
  lang TEXT DEFAULT 'lv',
  payment_ref TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  activated_at TEXT,
  expires_at TEXT                               -- YYYY-MM-DD включительно
);
`);
// Корзины для напоминания по e-mail (src/saved-carts.js); cart_mails — журнал отправок на 30 дней
db.exec(`
CREATE TABLE IF NOT EXISTS saved_carts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT UNIQUE NOT NULL,
  email TEXT NOT NULL,
  lang TEXT,
  items TEXT NOT NULL,                         -- JSON [{id, qty}]
  source TEXT NOT NULL,                        -- request | account
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_saved_carts_email ON saved_carts(email);
CREATE TABLE IF NOT EXISTS cart_mails (email TEXT NOT NULL, sent_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS cart_optouts (email TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')));
`);
// Счета фирмам до оплаты (src/firm-invoice.js) и фото к отзывам (уменьшенный JPEG)
db.exec(`
CREATE TABLE IF NOT EXISTS firm_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT UNIQUE NOT NULL,
  data TEXT NOT NULL,                          -- JSON: покупатель, товары, реквизиты на момент счёта
  status TEXT NOT NULL DEFAULT 'new',          -- new | paid | cancelled
  once TEXT UNIQUE NOT NULL,                   -- одноразовый ключ формы
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS review_photos (
  review_id INTEGER PRIMARY KEY REFERENCES reviews(id) ON DELETE CASCADE,
  data BLOB NOT NULL
);
`);
addColumn('firm_invoices', 'paid_at', 'TEXT'); // когда отметили оплату: по этой дате счёт попадает в отчёт бухгалтеру
// Заказы кружек по списку имён (src/name-orders.js)
db.exec(`
CREATE TABLE IF NOT EXISTS name_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  firm TEXT NOT NULL,
  data TEXT NOT NULL,                          -- JSON: имена, товар, получатель
  printful_id TEXT,
  status TEXT NOT NULL DEFAULT '',             -- статус заказа в Printful; deleted — черновик удалили
  total_cents INTEGER,                         -- сколько просит Printful
  once TEXT UNIQUE NOT NULL,                   -- одноразовый ключ формы
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);
// Путь покупателя: сколько людей за день дошли до шага (src/stats.js), и расходы вне заказов (src/costs.js)
db.exec(`
CREATE TABLE IF NOT EXISTS stats_steps (
  day TEXT NOT NULL, step TEXT NOT NULL, people INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, step)
);
CREATE TABLE IF NOT EXISTS fixed_costs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  cents INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'month',          -- month — каждый месяц, once — один раз
  from_month TEXT NOT NULL,                    -- YYYY-MM
  to_month TEXT                                -- последний месяц оплаты; NULL — платим до сих пор
);
`);
addColumn('orders', 'gift_card_code', 'TEXT');
addColumn('orders', 'gift_cents', 'INTEGER NOT NULL DEFAULT 0'); // оплачено сертификатом (входит в total_cents)
addColumn('users', 'token_version', 'INTEGER NOT NULL DEFAULT 0');   // +1 = выход со всех устройств
addColumn('users', 'totp_secret', 'TEXT');                           // 2FA (код из приложения)
addColumn('users', 'totp_enabled', 'INTEGER NOT NULL DEFAULT 0');
addColumn('subscribers', 'confirmed', 'INTEGER NOT NULL DEFAULT 1'); // старые подписчики считаются подтверждёнными
addColumn('subscribers', 'confirmed_at', 'TEXT');
addColumn('subscribers', 'welcome_code', 'TEXT');
addColumn('campaigns', 'send_at', 'TEXT');          // запланированная отправка (UTC, 'YYYY-MM-DD HH:MM:SS'); статус 'scheduled'
addColumn('campaigns', 'product_ids', 'TEXT');      // товары в письме: '12,31,66' // личный промокод за подписку
addColumn('orders', 'reminded_at', 'TEXT'); // когда отправлено напоминание о неоплаченном заказе
addColumn('orders', 'unpaid_notified_at', 'TEXT'); // когда магазину сообщили о неоплаченном заказе
addColumn('orders', 'shipped_at', 'TEXT');      // когда заказ впервые получил статус «отправлен»/«доставлен»
addColumn('orders', 'review_asked_at', 'TEXT'); // когда отправлена просьба оставить отзыв
// Дату отправки ставит триггер — статус меняют и вебхук Printful, и админка
db.exec(`CREATE TRIGGER IF NOT EXISTS trg_order_shipped AFTER UPDATE OF status ON orders
  WHEN NEW.status IN ('shipped', 'delivered') AND NEW.shipped_at IS NULL BEGIN
  UPDATE orders SET shipped_at = datetime('now') WHERE id = NEW.id;
END`);
db.exec('CREATE INDEX IF NOT EXISTS idx_products_parent ON products(parent_id)');

// История цен для правила 30 дней (ст. 6a Директивы 98/6/ЕС, «Omnibus»).
// Триггеры записывают каждое изменение цены, откуда бы оно ни пришло (админка, импорт, Printful).
db.exec(`
CREATE TABLE IF NOT EXISTS price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  price_cents INTEGER NOT NULL,
  changed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_price_hist ON price_history(product_id, changed_at);
CREATE TRIGGER IF NOT EXISTS trg_price_ins AFTER INSERT ON products BEGIN
  INSERT INTO price_history(product_id, price_cents) VALUES (NEW.id, NEW.price_cents);
END;
CREATE TRIGGER IF NOT EXISTS trg_price_upd AFTER UPDATE OF price_cents ON products WHEN NEW.price_cents != OLD.price_cents BEGIN
  INSERT INTO price_history(product_id, price_cents) VALUES (NEW.id, NEW.price_cents);
END;
`);
// Товары, у которых ещё нет истории: текущая цена считается действующей с этого момента
db.exec('INSERT INTO price_history(product_id, price_cents) SELECT id, price_cents FROM products p WHERE NOT EXISTS (SELECT 1 FROM price_history h WHERE h.product_id = p.id)');

const DEFAULT_SETTINGS = {
  store_name: 'Topbaltic',
  store_tagline: 'Latvju zīmes un vārdi uz ikdienas lietām',
  currency: 'EUR',
  locale: 'lv-LV',
  default_markup: '2.2',
  free_shipping_from: '4900',
  shipping_price: '490',
  support_email: 'support@example.com',
  company_info: 'SIA «Jūsu uzņēmums», reģ. Nr. 40000000000, adrese: ...',
  allow_cod: '0',
  announcement: 'Bezmaksas piegāde no 49 € · Atgriešana 14 dienu laikā',
  store_tagline_en: 'Latvian signs and words on everyday things',
  policy_version: '2026-12-20',
  announcement_en: 'Free shipping over €49 · 14-day returns',
  // Реквизиты по полям (если заполнено название — строка company_info собирается из них)
  company_name: '', company_reg_no: '', company_vat: '', company_address: '', company_phone: '',
  return_address: '',
  notify_email: '',
  processing_days: '2–5',
  delivery_days: '3–7',
  google_verification: '',
  pinterest_verification: '',
  welcome_percent: '10', abandoned_enabled: '1', cart_reminder_enabled: '1', unpaid_notice_enabled: '1', review_request_enabled: '1', review_request_days: '14',
  social_facebook: '', social_instagram: '', social_tiktok: '', social_pinterest: '', social_youtube: '',
  // Заголовок и описание главной для поисковиков (пусто — берётся слоган)
  seo_title: 'Topbaltic — krekli, cepures, krūzes un dāvanas ar latvju zīmēm',
  seo_title_en: 'Topbaltic — t-shirts, hats, mugs and gifts with Latvian folk signs',
  seo_description: 'Pašu zīmēti dizaini ar latvju zīmēm un vārdiem: krekli, hūdiji, cepures, krūzes, plakāti un somas. Izgatavojam pēc pasūtījuma, piegāde uz Latviju un visu ES.',
  seo_description_en: 'Our own designs with Latvian folk signs and words: t-shirts, hoodies, hats, mugs, posters and tote bags. Made to order, delivery across Latvia and the EU.',
  vat_enabled: '1',
  vat_rate: '21',
  shop_paused: '0',
  // Товары первого экрана по сезону, формат — в src/season.js
  hero_schedule: [
    '01-01..02-14 kruze-milu-tevi t-krekls-milu-tevi',
    '05-20..06-24 kruze-ligo-jani t-krekls-latvju-zimes',
    '10-20..11-18 kruze-18-xi-sveika-latvija t-krekls-tevzemei-un-brivibai',
    '11-19..12-31 cepure-ar-bumbuli-latvju-zimes:низ hudijs-auseklis',
  ].join('\n'),
  // Подарочные наборы, формат — в src/sets.js
  gift_sets: [
    'kruze-milu-tevi + apsveikuma-kartite-milu-tevi | Krūze un kartīte «Mīlu tevi» | “Mīlu tevi” mug and card | Кружка и открытка «Mīlu tevi»',
    '2*kruze-milu-tevi + apsveikuma-kartite-milu-tevi | Divas krūzes un kartīte diviem | Two mugs and a card for a couple | Две кружки и открытка для пары',
    't-krekls-milu-tevi + kruze-milu-tevi + apsveikuma-kartite-milu-tevi | Lielā dāvana «Mīlu tevi» | The big “Mīlu tevi” gift | Большой подарок «Mīlu tevi»',
    't-krekls-milu-tevi + auduma-soma-milu-tevi | T-krekls un auduma soma | T-shirt and tote bag | Футболка и сумка',
  ].join('\n'),
  theme_xmas: '0',
  pause_message: 'Veikals uz īsu brīdi ir slēgts. Pasūtījumus pieņemsim drīz.',
  pause_message_en: 'The shop is closed for a short while. We will be taking orders again soon.',
  // Русская версия витрины
  store_tagline_ru: 'Вещи с латышскими мотивами, сделанные под заказ',
  announcement_ru: 'Бесплатная доставка от 49 € · Возврат 14 дней',
  pause_message_ru: 'Магазин ненадолго закрыт. Скоро снова будем принимать заказы.',
  seo_title_ru: 'Topbaltic — одежда, кружки и подарки с латышскими знаками',
  seo_description_ru: 'Собственные дизайны с латышскими знаками и словами: футболки, худи, шапки, кружки, постеры и подарочные сертификаты. Изготовим под заказ, доставка по Латвии и ЕС.',
};

const getSetting = db.prepare('SELECT value FROM settings WHERE key = ?');
const setSettingStmt = db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');

for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
  if (!getSetting.get(k)) setSettingStmt.run(k, v);
}
// Переход витрины на латышский: заменяем прежние русские значения по умолчанию
const OLD_RU = {
  store_name: 'NOVA',
  locale: 'ru-RU',
  store_tagline: 'Вещи, которые делают жизнь проще',
  company_info: 'ООО «Ваша компания», рег. № 0000000000, адрес: ...',
  announcement: 'Бесплатная доставка от 49 € · Возврат 14 дней',
};
for (const [k, old] of Object.entries(OLD_RU)) {
  const row = getSetting.get(k);
  if (row && row.value === old) setSettingStmt.run(k, DEFAULT_SETTINGS[k]);
}

// Новая витрина (латышские дизайны): заменяем прежние значения по умолчанию, если их не меняли вручную
const OLD_DEFAULTS = {
  store_tagline: 'Lietas, kas padara dzīvi vieglāku',
  store_tagline_en: 'Things that make life easier',
  processing_days: '1–3',
  delivery_days: '5–12',
  seo_title: 'Topbaltic — hūdiji, džemperi un cepures ar izšuvumu un apdruku',
  seo_title_en: 'Topbaltic — embroidered and printed hoodies, sweatshirts and beanies',
  seo_description: 'Unisex hūdiji, džemperi un izšūtas cepures, izgatavoti tieši jums pēc pasūtījuma. Droša apmaksa, piegāde uz Latviju un visu ES.',
  seo_description_en: 'Unisex hoodies, sweatshirts and embroidered beanies, made to order just for you. Secure checkout, delivery across Latvia and the EU.',
};
for (const [k, old] of Object.entries(OLD_DEFAULTS)) {
  const row = getSetting.get(k);
  if (row && row.value === old) setSettingStmt.run(k, DEFAULT_SETTINGS[k]);
}
// Срок Printful на странице товара = изготовление 2–5 + доставка по ЕС 3–7 рабочих дней
db.prepare("UPDATE suppliers SET shipping_days = '5–12' WHERE method = 'printful' AND shipping_days = '5–10'").run();

// Латышские названия товаров Printful для витрины LV (английские уходят в title_en).
// Срабатывает, только пока название не меняли вручную; адреса (slug) не трогаем.
const LV_TITLES = { 'Embroidered Beanie': 'Izšūta cepure', 'Unisex Hoodie': 'Unisex hūdijs', 'Unisex Sweatshirt': 'Unisex džemperis' };
db.transaction(() => {
  for (const [en, lv] of Object.entries(LV_TITLES)) {
    for (const p of db.prepare('SELECT id, title FROM products WHERE parent_id IS NULL AND title = ?').all(en)) {
      db.prepare("UPDATE products SET title_en = COALESCE(NULLIF(title_en, ''), title), title = ? WHERE id = ?").run(lv, p.id);
      for (const v of db.prepare('SELECT id, title FROM products WHERE parent_id = ? AND (title = ? OR title LIKE ?)').all(p.id, en, `${en} %`)) {
        db.prepare("UPDATE products SET title_en = COALESCE(NULLIF(title_en, ''), title), title = ? WHERE id = ?").run(lv + v.title.slice(en.length), v.id);
      }
    }
  }
})();

// Снимки товаров: записываем один раз, чтобы не возвращать то, что убрали в админке
if (!getSetting.get('photos_filled')) {
  const known = db.prepare('SELECT COUNT(*) n FROM products WHERE supplier_sku IS NOT NULL').get().n;
  const fill = db.prepare('UPDATE products SET photos = ? WHERE slug = ? AND photos IS NULL');
  if (known) db.transaction(() => {
    for (const [slug, n] of Object.entries(require('./product-photos'))) fill.run(Array.from({ length: n }, (_, i) => `/img/products/${slug}-${i + 1}.jpg`).join('\n'), slug);
    setSettingStmt.run('photos_filled', '1');
  })();
}

// Имя на кружке «Mīlu tevi»: включаем один раз, дальше — в карточке товара в админке
if (!getSetting.get('personal_filled') && db.prepare("UPDATE products SET personal = 'milu-tevi-mug' WHERE slug = 'kruze-milu-tevi' AND parent_id IS NULL").run().changes) setSettingStmt.run('personal_filled', '1');

// Набор к именинам: добавляем один раз, дальше — в настройках магазина
if (!getSetting.get('name_set_added')) {
  const sets = (getSetting.get('gift_sets') || {}).value || '';
  if (!sets.includes('kruze-ar-vardu-un-latvju-zimem')) setSettingStmt.run('gift_sets', `${sets.trim()}\nkruze-ar-vardu-un-latvju-zimem + apsveikuma-kartite-labdien | Krūze ar vārdu un kartīte | Name mug and card | Кружка с именем и открытка`.trim());
  setSettingStmt.run('name_set_added', '1');
}

function settings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value;
  if (s.company_name) {
    s.company_info = [
      s.company_name,
      s.company_reg_no && `reģ. Nr. ${s.company_reg_no}`,
      s.company_vat && `PVN Nr. ${s.company_vat}`,
      s.company_address,
      s.company_phone && `tālr. ${s.company_phone}`,
    ].filter(Boolean).join(', ');
  }
  return s;
}

function setSetting(k, v) {
  setSettingStmt.run(k, String(v ?? ''));
}

module.exports = { fillPrintfulGpsr, db, settings, setSetting };
