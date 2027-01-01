/**
 * Страница /varda-diena: подарки к именинам, ближайшие именины и поиск даты по имени.
 * Имена — src/namedays.json: 'ММ-ДД': [официальный список, расширенный список].
 * Источник: lv.wikipedia.org, «Latviešu vārda dienu kalendārs».
 */
const { db, settings } = require('./db');
const dates = require('./dates');
const NAMES = require('./namedays.json');

const COLS = `p.*, (SELECT COUNT(*) FROM products v WHERE v.parent_id = p.id AND v.active = 1) AS variant_count, (SELECT v.id FROM products v WHERE v.parent_id = p.id AND v.active = 1 ORDER BY v.id LIMIT 1) AS first_variant_id`;
// Кружка «Līgo» тоже с именем, но она к празднику Лиго
const own = db.prepare(`SELECT ${COLS} FROM products p WHERE p.active = 1 AND p.stock > 0 AND p.parent_id IS NULL AND p.personal IS NOT NULL AND p.personal NOT IN ('', 'ligo-mug') ORDER BY p.personal = 'josta-mug' DESC, p.price_cents DESC, p.title`);
const family = db.prepare(`SELECT ${COLS} FROM products p WHERE p.active = 1 AND p.stock > 0 AND p.parent_id IS NULL AND p.slug IN ('kruze-mila-mamma', 'kruze-milais-tetis', 'kruze-mila-omite') ORDER BY p.title`);

const lower = (s) => s.normalize('NFC').toLocaleLowerCase('lv');
const plain = (s) => lower(s).normalize('NFD').replace(/\p{M}/gu, '');

/** ММ-ДД имени или null. Официальный список важнее: «Janis» — это Jānis, а не редкое Janis */
function dayOf(name) {
  for (const list of [0, 1]) {
    for (const norm of [lower, plain]) {
      for (const [md, lists] of Object.entries(NAMES)) {
        const found = lists[list].find((n) => norm(n) === norm(name));
        if (found) return { md, name: found };
      }
    }
  }
  return null;
}

const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
function nextDate(md, today) {
  const on = (y) => `${y}-${md === '02-29' && !leap(y) ? '02-28' : md}`;
  const y = Number(today.slice(0, 4));
  return on(y) >= today ? on(y) : on(y + 1);
}

/** Поиск по имени: null — не искали, { name } — не нашли, { name, day, last, open } — нашли */
function find(raw, today = dates.today()) {
  const name = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!name) return null;
  const hit = dayOf(name);
  if (!hit) return { name };
  const day = nextDate(hit.md, today);
  const last = dates.lastOrderDay(settings(), day);
  return { name: hit.name, day, last, open: today <= last };
}

/** Ближайшие именины, к которым заказ ещё успевает: [{ day, names, last }] */
function upcoming(count = 14, today = dates.today()) {
  const out = [];
  const d = new Date(`${today}T00:00:00Z`);
  for (let i = 0; i < 120 && out.length < count; i++, d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    const names = (NAMES[day.slice(5)] || [[]])[0];
    if (!names.length) continue;
    const last = dates.lastOrderDay(settings(), day);
    if (last >= today) out.push({ day, names, last });
  }
  return out;
}

module.exports = { find, upcoming, products: () => own.all(), family: () => family.all(), available: () => Boolean(own.get()) };
