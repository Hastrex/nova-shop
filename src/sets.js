/**
 * Подарочные наборы. Настройка gift_sets, по строке на набор:
 *   адрес-товара + 2*адрес-товара | латышское название | английское | русское
 * Набор — это просто несколько товаров, которые кладутся в корзину одной кнопкой; цена — сумма цен.
 * Если хоть одного товара нет в продаже, набор не показывается.
 * named — в наборе есть кружка, которую без имени не купить: тогда имя и текст вводят прямо в наборе.
 */
const { db, settings } = require('./db');
const personal = require('./personal');

function parseSets(text) {
  return String(text || '').split('\n').map((line) => {
    const [goods, lv, en, ru] = line.split('|').map((x) => x.trim());
    if (!goods || !lv) return null;
    const items = goods.split('+').map((g) => {
      const m = /^(?:(\d{1,2})\s*\*\s*)?([a-z0-9-]+)$/.exec(g.trim());
      return m && { slug: m[2], qty: Math.max(1, Number(m[1]) || 1) };
    });
    return items.every(Boolean) ? { title: lv, title_en: en || null, title_ru: ru || null, items } : null;
  }).filter(Boolean);
}

const bySlug = db.prepare('SELECT id, slug, title, title_en, title_ru, image, price_cents, stock, personal FROM products WHERE slug = ? AND active = 1 AND parent_id IS NULL');
const variantsOf = db.prepare('SELECT id, variant_label, price_cents, stock FROM products WHERE parent_id = ? AND active = 1 ORDER BY id');

/** Наборы, готовые к показу; slug — только наборы с этим товаром */
function giftSets({ slug } = {}) {
  const s = settings();
  if (s.shop_paused === '1') return [];
  const freeFrom = parseInt(s.free_shipping_from, 10) || 0;
  return parseSets(s.gift_sets).filter((g) => !slug || g.items.some((i) => i.slug === slug)).map((g) => {
    const items = g.items.map((i) => {
      const p = bySlug.get(i.slug);
      if (!p) return null;
      const all = variantsOf.all(p.id);
      const options = (all.length ? all : [p]).filter((v) => v.stock >= i.qty);
      return options.length ? { ...p, own: personal.template(p.personal), qty: i.qty, options, pick: options[Math.floor((options.length - 1) / 2)] } : null;
    });
    if (!items.every(Boolean)) return null;
    const total = items.reduce((a, i) => a + Math.min(...i.options.map((o) => o.price_cents)) * i.qty, 0);
    const from = items.some((i) => i.options.some((o) => o.price_cents !== i.options[0].price_cents));
    return { ...g, items, named: items.some((i) => i.own && i.own.required), total, from, free: freeFrom > 0 && total >= freeFrom };
  }).filter(Boolean);
}

module.exports = { parseSets, giftSets };
