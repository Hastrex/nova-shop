const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../src/db');
const { requireUser } = require('../src/auth');

const router = express.Router();
router.use(requireUser);

router.get('/', (req, res) => {
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.render('account', { title: req.t('Mans konts'), orders, msg: req.query.welcome ? req.t('Laipni lūdzam! Konts ir izveidots.') : (req.query.saved ? req.t('Izmaiņas saglabātas.') : null), error: req.query.err || null });
});

router.get('/orders/:number', (req, res, next) => {
  const order = db.prepare('SELECT * FROM orders WHERE number = ? AND user_id = ?').get(req.params.number, req.user.id);
  if (!order) return next();
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  res.render('order', { title: `${req.t('Pasūtījums')} ${order.number}`, order, items });
});

router.post('/profile', (req, res) => {
  const f = {};
  for (const k of ['name', 'phone', 'address', 'city', 'zip', 'country']) f[k] = String(req.body[k] || '').trim().slice(0, 200);
  if (!f.name) return res.redirect('/account?err=' + encodeURIComponent(req.t('Vārds nevar būt tukšs')));
  db.prepare('UPDATE users SET name=?, phone=?, address=?, city=?, zip=?, country=? WHERE id=?').run(f.name, f.phone, f.address, f.city, f.zip, f.country, req.user.id);
  res.redirect('/account?saved=1');
});

router.post('/password', (req, res) => {
  const u = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  const np = String(req.body.new_password || '');
  if (!bcrypt.compareSync(String(req.body.current_password || ''), u.password_hash)) return res.redirect('/account?err=' + encodeURIComponent(req.t('Pašreizējā parole nav pareiza')));
  if (np.length < 8) return res.redirect('/account?err=' + encodeURIComponent(req.t('Jaunajai parolei jābūt vismaz 8 rakstzīmes garai')));
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(np, 12), req.user.id);
  res.redirect('/account?saved=1');
});

module.exports = router;
