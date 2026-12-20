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
  const tv = user.token_version ?? (db.prepare('SELECT token_version FROM users WHERE id = ?').get(user.id) || {}).token_version ?? 0;
  const token = jwt.sign({ uid: user.id, tv }, SECRET, { expiresIn: '30d' });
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

const findUser = db.prepare('SELECT id, email, name, role, phone, address, city, zip, country, created_at, token_version, totp_enabled FROM users WHERE id = ?');

/** Выход со всех устройств: все ранее выданные cookie входа становятся недействительными */
function revokeSessions(userId) {
  db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(userId);
}

// Промежуточный шаг входа для 2FA: пароль уже проверен, ждём код (5 минут)
function signPending(res, user) {
  res.cookie('sid2fa', jwt.sign({ uid: user.id, step: '2fa' }, SECRET, { expiresIn: '5m' }), { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 5 * 60 * 1000 });
}
function readPending(req) {
  try {
    const p = jwt.verify(String(req.cookies.sid2fa || ''), SECRET);
    return p.step === '2fa' ? p.uid : null;
  } catch { return null; }
}

function loadUser(req, res, next) {
  req.user = null;
  const token = req.cookies[COOKIE];
  if (token) {
    try {
      const { uid, tv } = jwt.verify(token, SECRET);
      const u = findUser.get(uid);
      req.user = u && (tv ?? 0) === u.token_version ? u : null;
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

module.exports = { signIn, signOut, loadUser, csrf, requireUser, requireAdmin, revokeSessions, signPending, readPending, SECRET };
