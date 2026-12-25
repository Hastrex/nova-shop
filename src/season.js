/**
 * Товары первого экрана главной по сезону. Расписание — настройка hero_schedule, по строке на период:
 *   ММ-ДД..ММ-ДД адрес-товара адрес-товара
 * «адрес:низ» — рисунок внизу снимка, поднять его над подписью (как у шапки).
 * Вне периодов (или если товары скрыты) главная показывает обычную подборку.
 */
const { db, settings } = require('./db');

const LINE = /^(\d\d-\d\d)\.\.(\d\d-\d\d)\s+(.+)$/;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Riga', month: '2-digit', day: '2-digit' }).format(new Date());

/** Адреса товаров на день ММ-ДД; период может переходить через Новый год */
function heroSlugs(schedule, day = today()) {
  for (const line of String(schedule || '').split('\n')) {
    const m = LINE.exec(line.trim());
    if (!m) continue;
    const [, from, to, slugs] = m;
    if (from <= to ? day >= from && day <= to : day >= from || day <= to) return slugs.split(/[\s,]+/).filter(Boolean);
  }
  return [];
}

const bySlug = db.prepare('SELECT * FROM products WHERE slug = ? AND active = 1 AND stock > 0 AND parent_id IS NULL');

/** Два товара первого экрана: сначала сезонные, свободные места занимает обычная подборка */
function heroProducts(fallback, day) {
  const picked = heroSlugs(settings().hero_schedule, day).map((s) => {
    const [slug, mark] = s.split(':');
    const p = bySlug.get(slug);
    return p && { ...p, lift: mark === 'низ' };
  }).filter(Boolean);
  const ids = new Set(picked.map((p) => p.id));
  return [...picked, ...fallback.filter((p) => !ids.has(p.id))].slice(0, 2);
}

module.exports = { heroSlugs, heroProducts };
