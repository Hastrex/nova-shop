const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { db } = require('../src/db');
const { signIn, signOut, signPending, readPending } = require('../src/auth');
const totp = require('../src/totp');
const stats = require('../src/stats');

const router = express.Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, handler: (req, res) => res.status(429).render('error', { title: req.t('Pārāk daudz mēģinājumu. Lūdzu, mēģiniet vēlreiz pēc 15 minūtēm.'), message: '' }) });

const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : null);

router.get('/login', (req, res) => {
  if (req.user) return res.redirect('/account');
  res.render('login', { title: req.t('Pieslēgties'), error: null, email: '', next: safeNext(req.query.next) || '' });
});

router.post('/login', limiter, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!u || !(bcrypt.compareSync(String(req.body.password || ''), u.password_hash) || bcrypt.compareSync(String(req.body.password || '').trim(), u.password_hash))) {
    return res.status(401).render('login', { title: req.t('Pieslēgties'), error: req.t('Nepareizs e-pasts vai parole.'), email, next: safeNext(req.body.next) || '' });
  }
  if (u.totp_enabled && u.totp_secret) {
    signPending(res, u);
    const n = safeNext(req.body.next);
    return res.redirect(`/login/2fa${n ? `?next=${encodeURIComponent(n)}` : ''}`);
  }
  signIn(res, u);
  if (u.role !== 'admin') stats.login(req);
  res.redirect(safeNext(req.body.next) || (u.role === 'admin' ? '/admin' : '/account'));
});

// Второй шаг входа: код из приложения-аутентификатора
router.get('/login/2fa', (req, res) => {
  if (!readPending(req)) return res.redirect('/login');
  res.render('login-2fa', { title: req.t('Divpakāpju pārbaude'), error: null, next: safeNext(req.query.next) || '' });
});

router.post('/login/2fa', limiter, (req, res) => {
  const uid = readPending(req);
  if (!uid) return res.redirect('/login');
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
  if (!u || !u.totp_enabled || !totp.verify(u.totp_secret, req.body.code)) {
    return res.status(401).render('login-2fa', { title: req.t('Divpakāpju pārbaude'), error: req.t('Nepareizs kods. Mēģiniet vēlreiz.'), next: safeNext(req.body.next) || '' });
  }
  res.clearCookie('sid2fa');
  signIn(res, u);
  if (u.role !== 'admin') stats.login(req);
  res.redirect(safeNext(req.body.next) || (u.role === 'admin' ? '/admin' : '/account'));
});

router.get('/register', (req, res) => {
  if (req.user) return res.redirect('/account');
  res.render('register', { title: req.t('Reģistrācija'), error: null, form: {} });
});

router.post('/register', limiter, (req, res) => {
  const form = {
    name: String(req.body.name || '').trim().slice(0, 100),
    email: String(req.body.email || '').trim().toLowerCase().slice(0, 200),
  };
  const password = String(req.body.password || '');
  let error = null;
  if (!form.name) error = req.t('Norādiet vārdu.');
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) error = req.t('Norādiet derīgu e-pasta adresi.');
  else if (password.length < 8) error = req.t('Parolei jābūt vismaz 8 rakstzīmes garai.');
  else if (password !== req.body.password2) error = req.t('Paroles nesakrīt.');
  else if (!req.body.agree) error = req.t('Nepieciešama piekrišana privātuma politikai.');
  else if (db.prepare('SELECT id FROM users WHERE email = ?').get(form.email)) error = req.t('Lietotājs ar šādu e-pastu jau ir reģistrēts.');
  if (error) return res.status(400).render('register', { title: req.t('Reģistrācija'), error, form });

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
