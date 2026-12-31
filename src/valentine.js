/**
 * Страница /valentindiena: подарки «Mīlu tevi» с 26 декабря по 14 февраля.
 * Вне сезона адрес ведёт на наборы, баннер на главной и ссылка в подвале исчезают сами.
 */
const { db, settings } = require('./db');
const dates = require('./dates');
const { giftSets } = require('./sets');

const LIKE = '%Mīlu tevi%';
const goods = db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM products v WHERE v.parent_id = p.id AND v.active = 1) AS variant_count, (SELECT v.id FROM products v WHERE v.parent_id = p.id AND v.active = 1 ORDER BY v.id LIMIT 1) AS first_variant_id
  FROM products p WHERE p.active = 1 AND p.stock > 0 AND p.parent_id IS NULL AND p.title LIKE ? ORDER BY (p.personal IS NOT NULL AND p.personal <> '') DESC, p.price_cents DESC`);

/** Сезон на сегодня или null: { day, last, open } — праздник, последний день заказа, успевает ли заказ */
function season(day = dates.today()) {
  const md = day.slice(5);
  if (md > '02-14' && md < '12-26') return null;
  if (settings().shop_paused === '1' || !goods.get(LIKE)) return null;
  const target = `${Number(day.slice(0, 4)) + (md >= '12-26' ? 1 : 0)}-02-14`;
  const last = dates.lastOrderDay(settings(), target);
  return { day: target, last, open: day <= last };
}

const products = () => goods.all(LIKE);
const sets = () => { const own = new Set(products().map((p) => p.slug)); return giftSets().filter((g) => g.items.every((i) => own.has(i.slug))); };

module.exports = { season, products, sets };
