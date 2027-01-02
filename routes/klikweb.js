/**
 * Форма заявки с сайта klikweb.lv: у него нет своего сервера, поэтому заявка приходит сюда и уходит письмом.
 * В базе магазина сохраняются только суммы по дням: посещения и число заявок. Адрес получателя: KLIKWEB_FORM_TO.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { sendMail, mailEnabled } = require('../src/mailer');
const stats = require('../src/stats');

const router = express.Router();
const ORIGINS = ['https://klikweb.lv', 'https://www.klikweb.lv'];
const FIELDS = [['name', 'Имя', 100], ['contact', 'Контакт', 150], ['type', 'Какой сайт', 60], ['budget', 'Бюджет', 60], ['about', 'О проекте', 3000]];

router.use((req, res, next) => {
  const origin = req.get('origin');
  if (!ORIGINS.includes(origin)) return res.status(403).json({ ok: false });
  res.set({ 'Access-Control-Allow-Origin': origin, Vary: 'Origin' });
  next();
});

const limiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ ok: false }) });

// Посещение страницы: только плюс один к счётчику дня
const hitLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 200, handler: (req, res) => res.status(429).end() });
router.post('/hit', hitLimiter, (req, res) => { stats.klikweb(req); res.status(204).end(); });

router.post('/', limiter, express.urlencoded({ extended: false, limit: '20kb' }), async (req, res) => {
  const body = req.body || {};
  // Ловушка для ботов: скрытое поле должно остаться пустым
  if (body.website) return res.json({ ok: true });
  const f = {};
  for (const [k, , max] of FIELDS) f[k] = String(body[k] || '').trim().slice(0, max);
  if (!f.name || !f.contact) return res.status(400).json({ ok: false });
  if (!mailEnabled() || !process.env.KLIKWEB_FORM_TO) return res.status(503).json({ ok: false });
  const email = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(f.contact) ? f.contact : undefined;
  try {
    await sendMail({ to: process.env.KLIKWEB_FORM_TO, replyTo: email, subject: `KlikWeb: заявка, ${f.name.replace(/\s+/g, ' ')}`,
      text: FIELDS.map(([k, label]) => `${label}: ${f[k] || '—'}`).join('\n') });
    stats.klikweb(req, true);
    res.json({ ok: true });
  } catch (e) {
    console.error('Заявка KlikWeb не отправлена:', e.message);
    res.status(502).json({ ok: false });
  }
});

module.exports = router;
