const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db } = require('./db');
const { uniqueSlug } = require('./util');

function seed() {
  // Администратор
  const adminEmail = String(process.env.ADMIN_EMAIL || 'admin@example.com').trim().toLowerCase();
  const adminPass = String(process.env.ADMIN_PASSWORD || '').trim();
  console.log(`👤 Email администратора: ${adminEmail}`);
  if (!db.prepare("SELECT id FROM users WHERE role = 'admin'").get()) {
    const pass = adminPass || crypto.randomBytes(9).toString('base64url');
    db.prepare("INSERT INTO users(email, name, password_hash, role) VALUES(?, ?, ?, 'admin')")
      .run(adminEmail, 'Администратор', bcrypt.hashSync(pass, 12));
    console.log('\n==============================================');
    console.log('👤 Создан администратор:');
    console.log(`   Email:  ${adminEmail}`);
    console.log(`   Пароль: ${adminPass ? '(из ADMIN_PASSWORD в .env)' : pass}`);
    console.log('   Войдите и смените пароль в разделе «Профиль».');
    console.log('==============================================\n');
  }

  // Сброс пароля администратора: ADMIN_RESET=true + ADMIN_EMAIL + ADMIN_PASSWORD
  if (String(process.env.ADMIN_RESET || '').trim() === 'true' && adminPass) {
    const hash = bcrypt.hashSync(adminPass, 12);
    const u = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
    if (u) db.prepare("UPDATE users SET password_hash = ?, role = 'admin' WHERE id = ?").run(hash, u.id);
    else db.prepare("INSERT INTO users(email, name, password_hash, role) VALUES(?, ?, ?, 'admin')").run(adminEmail, 'Администратор', hash);
    console.log(`🔑 Пароль администратора ${adminEmail} сброшен из ADMIN_PASSWORD. Уберите ADMIN_RESET после входа.`);
  }

  if (String(process.env.SEED_DEMO ?? 'true') === 'false') return;
  if (db.prepare('SELECT COUNT(*) c FROM products').get().c > 0) return;

  const cats = [
    ['Гаджеты', 'gadgets'], ['Дом и уют', 'home'], ['Красота', 'beauty'], ['Спорт', 'sport'], ['Аксессуары', 'accessories'],
  ];
  const catId = {};
  cats.forEach(([name, slug], i) => {
    catId[slug] = db.prepare('INSERT INTO categories(name, slug, sort) VALUES(?, ?, ?)').run(name, slug, i).lastInsertRowid;
  });

  const sup1 = db.prepare("INSERT INTO suppliers(name, method, email, shipping_days, notes) VALUES(?, 'manual', ?, ?, ?)")
    .run('Демо-поставщик (вручную)', 'orders@supplier.example', '7–14', 'Замените на своего поставщика').lastInsertRowid;
  const sup2 = db.prepare("INSERT INTO suppliers(name, method, webhook_url, shipping_days, notes) VALUES(?, 'manual', ?, ?, ?)")
    .run('EU Warehouse (API)', 'https://api.supplier.example/orders', '3–6', 'Пример поставщика с API — укажите реальный webhook и включите метод «webhook»').lastInsertRowid;

  const P = [
    ['Беспроводные наушники AirWave Pro', 'gadgets', 79.9, 119, 24.5, sup2, 1, 'Активное шумоподавление, 32 часа работы, быстрая зарядка USB‑C. Чистый звук и мягкие амбушюры для долгой носки.'],
    ['Умная лампа Aura RGB', 'home', 34.9, 49, 9.2, sup1, 1, '16 млн оттенков, управление со смартфона и голосом, сценарии «Рассвет» и «Кино».'],
    ['Массажёр для шеи Relaxo', 'beauty', 59.0, 89, 17.8, sup1, 1, 'Прогрев и 4 режима массажа. Снимает напряжение после рабочего дня за 15 минут.'],
    ['Смарт‑часы Pulse S2', 'gadgets', 99.0, 149, 31.0, sup2, 1, 'Пульс, SpO₂, сон, 100+ режимов тренировок, AMOLED‑экран и 10 дней без подзарядки.'],
    ['Портативный блендер FreshGo', 'home', 39.9, null, 11.0, sup1, 0, 'Смузи где угодно: 6 лезвий, зарядка USB‑C, 400 мл. Легко моется.'],
    ['Коврик для йоги Balance', 'sport', 44.0, 59, 12.5, sup2, 0, 'Нескользящий TPE, 6 мм, разметка для выравнивания поз, ремешок в комплекте.'],
    ['Ночник‑проектор Galaxy', 'home', 29.9, 45, 7.9, sup1, 1, 'Звёздное небо и туманности на потолке, таймер и Bluetooth‑колонка.'],
    ['Магнитный повербанк MagCharge', 'accessories', 42.0, null, 13.4, sup2, 0, '10 000 мА·ч, беспроводная магнитная зарядка 15 Вт, тонкий алюминиевый корпус.'],
    ['Ролик для лица Ice Jade', 'beauty', 19.9, 29, 4.1, sup1, 0, 'Натуральный камень, охлаждающий эффект, уменьшает отёчность по утрам.'],
    ['Фитнес‑резинки FlexSet (5 шт.)', 'sport', 24.9, 35, 5.2, sup2, 0, '5 уровней сопротивления, тканевая основа не скатывается, чехол в комплекте.'],
    ['Органайзер для кабелей Neat', 'accessories', 17.5, null, 3.6, sup1, 0, 'Порядок на столе: веганская кожа, отделения для зарядок и наушников.'],
    ['Аромадиффузор Mist Stone', 'home', 36.0, 52, 10.1, sup1, 1, 'Ультразвуковой, тихий, мягкая подсветка, автоотключение. Корпус под камень.'],
  ];
  const ins = db.prepare(`INSERT INTO products(title, slug, description, price_cents, compare_at_cents, cost_cents, image, category_id, supplier_id, supplier_sku, stock, featured, rating)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  P.forEach(([title, cat, price, compare, cost, sup, featured, desc], i) => {
    const slug = uniqueSlug(db, 'products', title);
    ins.run(title, slug, desc, Math.round(price * 100), compare ? Math.round(compare * 100) : null, Math.round(cost * 100),
      `https://picsum.photos/seed/${slug}/900/900`, catId[cat], sup, `SKU-${1000 + i}`, 50 + i * 7, featured, 4.5 + ((i * 7) % 5) / 10);
  });
  console.log('🌱 Добавлены демо-товары, категории и поставщики.');
}

module.exports = { seed };
