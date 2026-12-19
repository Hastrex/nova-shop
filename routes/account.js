const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../src/db');
const { requireUser } = require('../src/auth');

const router = express.Router();
router.use(requireUser);

router.get('/', (req, res) => {
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.render('account', { title: 'Личный кабинет', orders, msg: req.query.welcome ? 'Добро пожаловать! Аккаунт создан.' : (req.query.saved ? 'Изменения сохранены.' : null), error: req.query.err || null });
});

router.get('/orders/:number', (req, res, next) => {
  const order = db.prepare('SELECT * FROM orders WHERE number = ? AND user_id = ?').get(req.params.number, req.user.id);
  if (!order) return next();
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  res.render('order', { title: `Заказ ${order.number}`, order, items });
});

router.post('/profile', (req, res) => {
  const f = {};
  for (const k of ['name', 'phone', 'address', 'city', 'zip', 'country']) f[k] = String(req.body[k] || '').trim().slice(0, 200);
  if (!f.name) return res.redirect('/account?err=' + encodeURIComponent('Имя не может быть пустым'));
  db.prepare('UPDATE users SET name=?, phone=?, address=?, city=?, zip=?, country=? WHERE id=?').run(f.name, f.phone, f.address, f.city, f.zip, f.country, req.user.id);
  res.redirect('/account?saved=1');
});

router.post('/password', (req, res) => {
  const u = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  const np = String(req.body.new_password || '');
  if (!bcrypt.compareSync(String(req.body.current_password || ''), u.password_hash)) return res.redirect('/account?err=' + encodeURIComponent('Текущий пароль неверен'));
  if (np.length < 8) return res.redirect('/account?err=' + encodeURIComponent('Новый пароль — минимум 8 символов'));
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(np, 12), req.user.id);
  res.redirect('/account?saved=1');
});

module.exports = router;
