const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../src/db');
const { requireUser, revokeSessions, signIn, signOut } = require('../src/auth');

const router = express.Router();
router.use(requireUser);

router.get('/', (req, res) => {
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.render('account', { title: req.t('Mans konts'), orders, msg: req.query.welcome ? req.t('Laipni lūdzam! Konts ir izveidots.') : (req.query.saved ? req.t('Izmaiņas saglabātas.') : null), error: req.query.err || null });
});

router.get('/orders/:number/invoice.pdf', (req, res, next) => {
  const inv = require('../src/invoice');
  const order = db.prepare('SELECT * FROM orders WHERE number = ? AND user_id = ?').get(req.params.number, req.user.id);
  if (!order || !inv.hasInvoice(order)) return next();
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  res.type('application/pdf').set('Content-Disposition', `inline; filename="rekins-${order.number}.pdf"`).set('Cache-Control', 'private, no-store');
  inv.renderInvoice(order, items, req.lang, res);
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
  // после смены пароля выходим на всех других устройствах, на этом остаёмся
  revokeSessions(req.user.id);
  signIn(res, { id: req.user.id });
  res.redirect('/account?saved=1');
});

/* ---------- GDPR: выгрузка и удаление своих данных (ст. 15, 17, 20) ---------- */
router.get('/export', (req, res) => {
  const uid = req.user.id;
  const user = db.prepare('SELECT id, email, name, phone, address, city, zip, country, country_code, role, created_at FROM users WHERE id = ?').get(uid);
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id').all(uid)
    .map((o) => ({ ...o, items: db.prepare('SELECT title, qty, price_cents FROM order_items WHERE order_id = ?').all(o.id) }));
  const data = {
    exported_at: new Date().toISOString(),
    account: user,
    orders,
    newsletter: db.prepare('SELECT email, lang, confirmed, created_at, confirmed_at FROM subscribers WHERE email = ?').get(user.email) || null,
    saved_carts: db.prepare('SELECT items, source, created_at, updated_at, sent_at FROM saved_carts WHERE email = ?').all(user.email),
    contact_messages: db.prepare('SELECT subject, order_number, message, created_at FROM contact_messages WHERE user_id = ? OR email = ?').all(uid, user.email),
    withdrawals: db.prepare('SELECT id, order_number, items, created_at FROM withdrawals WHERE user_id = ? OR email = ?').all(uid, user.email),
  };
  res.set('Content-Disposition', `attachment; filename="my-data-${new Date().toISOString().slice(0, 10)}.json"`);
  res.type('application/json').send(JSON.stringify(data, null, 2));
});

router.post('/delete', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (u.role === 'admin') return res.redirect('/account?err=' + encodeURIComponent(req.t('Administratora kontu nevar dzēst šeit.')));
  if (!bcrypt.compareSync(String(req.body.password || ''), u.password_hash)) return res.redirect('/account?err=' + encodeURIComponent(req.t('Pašreizējā parole nav pareiza')));
  db.transaction(() => {
    // Заказы остаются: их требует закон о бухгалтерии; от аккаунта они отвязываются
    db.prepare('UPDATE orders SET user_id = NULL WHERE user_id = ?').run(u.id);
    db.prepare('UPDATE withdrawals SET user_id = NULL WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM contact_messages WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM subscribers WHERE email = ?').run(u.email);
    db.prepare('DELETE FROM saved_carts WHERE email = ?').run(u.email);
    db.prepare('DELETE FROM cart_mails WHERE email = ?').run(u.email);
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
  })();
  signOut(res);
  res.render('error', { mark: req.t('Paldies.'), title: req.t('Jūsu konts ir dzēsts'), message: req.t('Pasūtījumu dati tiek glabāti tikai tik ilgi, cik to prasa grāmatvedības likumi.') });
});

router.post('/logout-all', (req, res) => {
  revokeSessions(req.user.id);
  signOut(res);
  res.redirect('/login');
});

module.exports = router;
