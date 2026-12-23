// Витрина партнёрских товаров (/mode) и переход по партнёрской ссылке (/go/:id)
const express = require('express');
const { db } = require('../src/db');
const aff = require('../src/affiliate');

const router = express.Router();
const PER_PAGE = 24;

// Раздел виден покупателям, только когда включён в Настройках; администратор видит его всегда (предпросмотр)
const visible = (req) => aff.isOn() || (req.user && req.user.role === 'admin');

router.get('/mode', (req, res, next) => {
  if (!visible(req)) return next();
  const q = String(req.query.q || '').trim().slice(0, 100);
  const brand = String(req.query.brand || '').slice(0, 80);
  const cat = String(req.query.cat || '').slice(0, 80);
  const sale = req.query.sale === '1';
  const sort = String(req.query.sort || 'popular');
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const where = ['active = 1', 'in_stock = 1'];
  const params = [];
  if (q) { where.push('(title LIKE ? OR brand LIKE ? OR category LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (brand) { where.push('brand = ?'); params.push(brand); }
  if (cat) { where.push('category = ?'); params.push(cat); }
  if (sale) where.push('old_price_cents > price_cents');
  const order = {
    price_asc: 'price_cents ASC', price_desc: 'price_cents DESC', new: 'id DESC',
    sale: 'CAST(old_price_cents - price_cents AS REAL) / old_price_cents DESC NULLS LAST',
    popular: 'clicks DESC, id DESC',
  }[sort] || 'clicks DESC, id DESC';
  const w = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) c FROM affiliate_products WHERE ${w}`).get(...params).c;
  const products = db.prepare(`SELECT * FROM affiliate_products WHERE ${w} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, PER_PAGE, (page - 1) * PER_PAGE);
  const brands = db.prepare("SELECT brand, COUNT(*) n FROM affiliate_products WHERE active = 1 AND in_stock = 1 AND COALESCE(brand, '') != '' GROUP BY brand ORDER BY n DESC LIMIT 30").all();
  const cats = db.prepare("SELECT category, COUNT(*) n FROM affiliate_products WHERE active = 1 AND in_stock = 1 AND COALESCE(category, '') != '' GROUP BY category ORDER BY n DESC LIMIT 20").all();
  res.render('mode', {
    title: req.t('Mode'), products, total, q, brand, cat, sale, sort, page,
    pages: Math.max(1, Math.ceil(total / PER_PAGE)), brands, cats, preview: !aff.isOn(),
  });
});

// Переход к партнёру: считаем клики и отдаём 302 на партнёрскую ссылку (только https)
router.get('/go/:id', (req, res, next) => {
  if (!visible(req)) return next();
  const p = db.prepare('SELECT id, url FROM affiliate_products WHERE id = ? AND active = 1').get(parseInt(req.params.id, 10) || 0);
  if (!p || !aff.isHttps(p.url)) return next();
  db.prepare('UPDATE affiliate_products SET clicks = clicks + 1 WHERE id = ?').run(p.id);
  res.set('X-Robots-Tag', 'noindex, nofollow').set('Referrer-Policy', 'no-referrer-when-downgrade').redirect(302, p.url);
});

module.exports = router;
