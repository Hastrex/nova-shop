const bcrypt = require('bcryptjs');
const { db } = require('./db');
const { uniqueSlug } = require('./util');

function seed() {
  // Администратор
  const adminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPass = String(process.env.ADMIN_PASSWORD || '').trim();
  console.log(`👤 Email администратора: ${adminEmail || '(ADMIN_EMAIL не задан)'}`);
  if (adminEmail && adminPass) {
    // ADMIN_PASSWORD из настроек всегда главный: при каждом запуске пароль админа приводится к нему
    const hash = bcrypt.hashSync(adminPass, 12);
    const u = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
    if (u) db.prepare("UPDATE users SET password_hash = ?, role = 'admin' WHERE id = ?").run(hash, u.id);
    else db.prepare("INSERT INTO users(email, name, password_hash, role) VALUES(?, ?, ?, 'admin')").run(adminEmail, 'Администратор', hash);
    console.log('🔑 Пароль администратора взят из ADMIN_PASSWORD.');
  } else if (adminEmail && !db.prepare("SELECT id FROM users WHERE role = 'admin'").get()) {
    console.log(`🔑 Администратора ещё нет: зарегистрируйтесь на /register с email ${adminEmail} — этот аккаунт станет администратором.`);
  }

  if (String(process.env.SEED_DEMO ?? 'true') === 'false') return;
  if (db.prepare('SELECT COUNT(*) c FROM products').get().c > 0) return;

  const cats = [
    ['Sīkrīki', 'gadgets', 'Gadgets'], ['Mājai', 'home', 'Home & living'], ['Skaistumkopšana', 'beauty', 'Beauty'], ['Sports', 'sport', 'Sport'], ['Aksesuāri', 'accessories', 'Accessories'],
  ];
  const catId = {};
  cats.forEach(([name, slug, nameEn], i) => {
    catId[slug] = db.prepare('INSERT INTO categories(name, name_en, slug, sort) VALUES(?, ?, ?, ?)').run(name, nameEn, slug, i).lastInsertRowid;
  });

  const sup1 = db.prepare("INSERT INTO suppliers(name, method, email, shipping_days, notes) VALUES(?, 'manual', ?, ?, ?)")
    .run('Демо-поставщик (вручную)', 'orders@supplier.example', '7–14', 'Замените на своего поставщика').lastInsertRowid;
  const sup2 = db.prepare("INSERT INTO suppliers(name, method, webhook_url, shipping_days, notes) VALUES(?, 'manual', ?, ?, ?)")
    .run('EU Warehouse (API)', 'https://api.supplier.example/orders', '3–6', 'Пример поставщика с API — укажите реальный webhook и включите метод «webhook»').lastInsertRowid;

  const P = [
    ['Bezvadu austiņas AirWave Pro', 'gadgets', 79.9, 119, 24.5, sup2, 1, 'Aktīvā trokšņu slāpēšana, 32 stundu darbība, ātrā uzlāde ar USB‑C. Tīra skaņa un mīksti spilventiņi ilgai valkāšanai.'],
    ['Viedā lampa Aura RGB', 'home', 34.9, 49, 9.2, sup1, 1, '16 miljoni toņu, vadība ar viedtālruni un balsi, scenāriji «Rītausma» un «Kino».'],
    ['Kakla masāžas ierīce Relaxo', 'beauty', 59.0, 89, 17.8, sup1, 1, 'Sildīšana un 4 masāžas režīmi. 15 minūtēs noņem spriedzi pēc darba dienas.'],
    ['Viedpulkstenis Pulse S2', 'gadgets', 99.0, 149, 31.0, sup2, 1, 'Pulss, SpO₂, miegs, 100+ treniņu režīmi, AMOLED ekrāns un 10 dienas bez uzlādes.'],
    ['Pārnēsājamais blenderis FreshGo', 'home', 39.9, null, 11.0, sup1, 0, 'Smūtiji jebkur: 6 asmeņi, USB‑C uzlāde, 400 ml. Viegli mazgājams.'],
    ['Jogas paklājs Balance', 'sport', 44.0, 59, 12.5, sup2, 0, 'Neslīdošs TPE, 6 mm, marķējums pozu izlīdzināšanai, siksna komplektā.'],
    ['Nakts lampa‑projektors Galaxy', 'home', 29.9, 45, 7.9, sup1, 1, 'Zvaigžņotas debesis un miglāji uz griestiem, taimeris un Bluetooth skaļrunis.'],
    ['Magnētiskā ārējā baterija MagCharge', 'accessories', 42.0, null, 13.4, sup2, 0, '10 000 mAh, bezvadu magnētiskā uzlāde 15 W, plāns alumīnija korpuss.'],
    ['Sejas rullītis Ice Jade', 'beauty', 19.9, 29, 4.1, sup1, 0, 'Dabīgs akmens, vēsinošs efekts, no rīta mazina pietūkumu.'],
    ['Fitnesa gumijas FlexSet (5 gab.)', 'sport', 24.9, 35, 5.2, sup2, 0, '5 pretestības līmeņi, auduma pamatne neritinās, maisiņš komplektā.'],
    ['Kabeļu organizators Neat', 'accessories', 17.5, null, 3.6, sup1, 0, 'Kārtība uz galda: vegāniskā āda, nodalījumi lādētājiem un austiņām.'],
    ['Aromātu difuzors Mist Stone', 'home', 36.0, 52, 10.1, sup1, 1, 'Ultraskaņas, kluss, maigs apgaismojums, automātiska izslēgšanās. Korpuss akmens izskatā.'],
  ];
  const EN = ["Wireless headphones AirWave Pro", "Smart lamp Aura RGB", "Neck massager Relaxo", "Smartwatch Pulse S2", "Portable blender FreshGo", "Yoga mat Balance", "Galaxy night-light projector", "Magnetic power bank MagCharge", "Ice Jade face roller", "FlexSet resistance bands (5 pcs)", "Neat cable organiser", "Mist Stone aroma diffuser"];
  const DEN = ["Active noise cancelling, 32 hours of playtime, fast USB‑C charging. Clear sound and soft cushions for all-day comfort.", "16 million colours, app and voice control, “Sunrise” and “Cinema” scenes.", "Heat and 4 massage modes. Melts away tension after a long day in 15 minutes.", "Heart rate, SpO₂, sleep, 100+ workout modes, AMOLED display and 10 days of battery.", "Smoothies anywhere: 6 blades, USB‑C charging, 400 ml. Easy to clean.", "Non-slip TPE, 6 mm, alignment lines, carry strap included.", "Stars and nebulas on your ceiling, timer and Bluetooth speaker.", "10,000 mAh, 15 W magnetic wireless charging, slim aluminium body.", "Natural stone with a cooling effect, reduces morning puffiness.", "5 resistance levels, fabric that doesn’t roll up, pouch included.", "Order on your desk: vegan leather, pockets for chargers and earbuds.", "Ultrasonic, quiet, soft light, auto shut-off. Stone-look body."];
  const ins = db.prepare(`INSERT INTO products(title, title_en, description_en, slug, description, price_cents, compare_at_cents, cost_cents, image, category_id, supplier_id, supplier_sku, stock, featured, rating)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  P.forEach(([title, cat, price, compare, cost, sup, featured, desc], i) => {
    const slug = uniqueSlug(db, 'products', title);
    ins.run(title, EN[i], DEN[i], slug, desc, Math.round(price * 100), compare ? Math.round(compare * 100) : null, Math.round(cost * 100),
      `https://picsum.photos/seed/${slug}/900/900`, catId[cat], sup, `SKU-${1000 + i}`, 50 + i * 7, featured, 4.5 + ((i * 7) % 5) / 10);
  });
  console.log('🌱 Добавлены демо-товары, категории и поставщики.');
}

module.exports = { seed };
