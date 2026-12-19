const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { db } = require('./db');

const SECRET = process.env.JWT_SECRET || (() => {
  console.warn('⚠️  JWT_SECRET не задан — используется временный ключ. Задайте его в .env для продакшена.');
  return crypto.randomBytes(48).toString('hex');
})();

const isProd = process.env.NODE_ENV === 'production';
const COOKIE = 'sid';

function signIn(res, user) {
  const token = jwt.sign({ uid: user.id }, SECRET, { expiresIn: '30d' });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 30 * 24 * 3600 * 1000,
  });
}

function signOut(res) {
  res.clearCookie(COOKIE);
}

const findUser = db.prepare('SELECT id, email, name, role, phone, address, city, zip, country, created_at FROM users WHERE id = ?');

function loadUser(req, res, next) {
  req.user = null;
  const token = req.cookies[COOKIE];
  if (token) {
    try {
      const { uid } = jwt.verify(token, SECRET);
      req.user = findUser.get(uid) || null;
    } catch { /* недействительный токен */ }
  }
  res.locals.user = req.user;
  next();
}

// CSRF: double-submit cookie
function csrf(req, res, next) {
  let token = req.cookies.csrf;
  if (!token) {
    token = crypto.randomBytes(24).toString('hex');
    res.cookie('csrf', token, { sameSite: 'lax', secure: isProd, httpOnly: false });
  }
  res.locals.csrf = token;
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const sent = (req.body && req.body._csrf) || req.get('x-csrf-token');
    if (!sent || sent !== req.cookies.csrf) {
      return res.status(403).render('error', { title: req.t('Sesija ir novecojusi'), message: req.t('Atsvaidziniet lapu un mēģiniet vēlreiz.') });
    }
  }
  next();
}

function requireUser(req, res, next) {
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  if (req.user.role !== 'admin') return res.status(403).render('error', { title: req.t('Nav piekļuves'), message: req.t('Šī sadaļa ir pieejama tikai administratoriem.') });
  next();
}

module.exports = { signIn, signOut, loadUser, csrf, requireUser, requireAdmin };
