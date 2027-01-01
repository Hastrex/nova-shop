/** Страница /davanas-arzemes: подарки латышам за границей и цена доставки по странам. */
const { db, settings } = require('./db');
const { shippingRule } = require('./countries');

const SLUGS = ['kruze-ar-vardu-un-latvju-zimem', 'cepure-ar-bumbuli-latvju-zimes', 'kruze-rupjmaize-un-kafija', 'plakats-jurmala-30-40', 'kruze-latvju-zimes', 'izsuta-cepure-auseklis', 't-krekls-labdien', 'apsveikuma-kartite-labdien'];
const goods = db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM products v WHERE v.parent_id = p.id AND v.active = 1) AS variant_count, (SELECT v.id FROM products v WHERE v.parent_id = p.id AND v.active = 1 ORDER BY v.id LIMIT 1) AS first_variant_id
  FROM products p WHERE p.active = 1 AND p.stock > 0 AND p.parent_id IS NULL AND p.slug IN (${SLUGS.map(() => '?').join(',')})`);
const products = () => goods.all(...SLUGS).sort((a, b) => SLUGS.indexOf(a.slug) - SLUGS.indexOf(b.slug));

// Одна страна на группу: тариф берём из общих правил доставки, чтобы цены не разошлись
const ZONES = [['IE', 'Eiropas Savienība, arī Īrija un Vācija'], ['NO', 'Norvēģija, Šveice, Islande'], ['US', 'ASV'], ['CA', 'Kanāda'], ['AU', 'Austrālija, Jaunzēlande, Japāna'], ['UA', 'Citas valstis no mūsu saraksta']];
const shipping = (s = settings()) => ZONES.map(([code, label]) => { const r = shippingRule(code, s); return { label, cents: r.cents, freeFrom: r.freeFrom }; });

module.exports = { products, shipping, available: () => products().length > 0 };
