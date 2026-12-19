const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { db } = require('../src/db');
const { signIn, signOut } = require('../src/auth');

const router = express.Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : null);

router.get('/login', (req, res) => {
  if (req.user) return res.redirect('/account');
  res.render('login', { title: 'Вход', error: null, email: '', next: safeNext(req.query.next) || '' });
});

router.post('/login', limiter, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!u || !(bcrypt.compareSync(String(req.body.password || ''), u.password_hash) || bcrypt.compareSync(String(req.body.password || '').trim(), u.password_hash))) {
    return res.status(401).render('login', { title: 'Вход', error: 'Неверный email или пароль.', email, next: safeNext(req.body.next) || '' });
  }
  signIn(res, u);
  res.redirect(safeNext(req.body.next) || (u.role === 'admin' ? '/admin' : '/account'));
});

router.get('/register', (req, res) => {
  if (req.user) return res.redirect('/account');
  res.render('register', { title: 'Регистрация', error: null, form: {} });
});

router.post('/register', limiter, (req, res) => {
  const form = {
    name: String(req.body.name || '').trim().slice(0, 100),
    email: String(req.body.email || '').trim().toLowerCase().slice(0, 200),
  };
  const password = String(req.body.password || '');
  let error = null;
  if (!form.name) error = 'Укажите имя.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) error = 'Укажите корректный email.';
  else if (password.length < 8) error = 'Пароль должен быть не короче 8 символов.';
  else if (password !== req.body.password2) error = 'Пароли не совпадают.';
  else if (!req.body.agree) error = 'Нужно согласие с политикой конфиденциальности.';
  else if (db.prepare('SELECT id FROM users WHERE email = ?').get(form.email)) error = 'Пользователь с таким email уже зарегистрирован.';
  if (error) return res.status(400).render('register', { title: 'Регистрация', error, form });

  const adminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const makeAdmin = adminEmail && form.email === adminEmail && !db.prepare("SELECT id FROM users WHERE role = 'admin'").get();
  const id = db.prepare('INSERT INTO users(email, name, password_hash, role) VALUES(?, ?, ?, ?)').run(form.email, form.name, bcrypt.hashSync(password, 12), makeAdmin ? 'admin' : 'customer').lastInsertRowid;
  // привязываем прошлые гостевые заказы с тем же email
  db.prepare('UPDATE orders SET user_id = ? WHERE user_id IS NULL AND email = ?').run(id, form.email);
  signIn(res, { id });
  res.redirect(makeAdmin ? '/admin' : '/account?welcome=1');
});

router.post('/logout', (req, res) => {
  signOut(res);
  res.redirect('/');
});

module.exports = router;
