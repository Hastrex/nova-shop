/**
 * Функция отказа от договора (ст. 11a Директивы 2011/83/ЕС в редакции Директивы 2023/2673).
 * Обязательна для онлайн-договоров с потребителями ЕС с 19.06.2026:
 *  1) заметная кнопка «Atteikties no līguma šeit» доступна всё время срока отказа;
 *  2) форма: имя, номер заказа (идентификация договора), email для подтверждения;
 *  3) отдельная кнопка «Apstiprināt atteikumu»;
 *  4) подтверждение получения на email (содержание заявления, дата и время) без задержки.
 * Вход в аккаунт не требуется.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { db, settings } = require('../src/db');
const { sendMail, shopInbox } = require('../src/mailer');

const router = express.Router();

const limiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).render('error', { title: req.t('Pārāk daudz mēģinājumu. Lūdzu, mēģiniet vēlreiz pēc stundas.'), message: '' }),
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readForm(src) {
  const f = {};
  for (const [k, max] of [['name', 120], ['email', 200], ['order_number', 40], ['items', 2000]]) f[k] = String(src[k] || '').trim().slice(0, max);
  f.email = f.email.toLowerCase();
  f.order_number = f.order_number.toUpperCase();
  return f;
}

function validate(req, f) {
  if (!f.name) return req.t('Norādiet vārdu.');
  if (!EMAIL_RE.test(f.email)) return req.t('Norādiet derīgu e-pasta adresi.');
  if (!f.order_number) return req.t('Norādiet pasūtījuma numuru.');
  return null;
}

const render = (req, res, step, f, error = null, extra = {}) => res.status(error ? 400 : 200)
  .render('withdraw', { title: req.t('Atteikties no līguma'), step, form: f, error, ...extra });

// Шаг 1: форма
router.get('/withdraw', (req, res) => {
  const f = { name: '', email: '', order_number: String(req.query.order || '').slice(0, 40), items: '' };
  if (req.user) { f.name = req.user.name; f.email = req.user.email; }
  render(req, res, 'form', f);
});

// Шаг 2: проверка введённого и кнопка «Apstiprināt atteikumu»
router.post('/withdraw', limiter, (req, res) => {
  const f = readForm(req.body);
  if (req.body.website) return res.redirect(303, '/');
  const error = validate(req, f);
  render(req, res, error ? 'form' : 'review', f, error);
});

// Шаг 3: сохранение и подтверждение на email
router.post('/withdraw/confirm', limiter, async (req, res, next) => {
  try {
    const f = readForm(req.body);
    const error = validate(req, f);
    if (error) return render(req, res, 'form', f, error);

    const order = db.prepare("SELECT id FROM orders WHERE REPLACE(UPPER(number), ' ', '') = ? AND LOWER(email) = ?").get(f.order_number.replace(/\s/g, ''), f.email);
    const info = db.prepare('INSERT INTO withdrawals(order_number, order_id, name, email, items, lang, user_id) VALUES(?,?,?,?,?,?,?)')
      .run(f.order_number, order ? order.id : null, f.name, f.email, f.items || null, req.lang, req.user ? req.user.id : null);
    const w = db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(info.lastInsertRowid);

    const s = settings();
    const t = req.t;
    const when = new Date(`${w.created_at}Z`).toLocaleString(req.lang === 'en' ? 'en-GB' : 'lv-LV', { timeZone: 'Europe/Riga', dateStyle: 'long', timeStyle: 'medium' });
    const text = [
      `${t('Labdien')}, ${f.name}!`,
      '',
      t('Mēs esam saņēmuši jūsu paziņojumu par atteikšanos no līguma.'),
      '',
      `${t('Paziņojuma Nr.')}: W-${w.id}`,
      `${t('Saņemts')}: ${when} (${t('Rīgas laiks')})`,
      `${t('Pasūtījuma numurs')}: ${f.order_number}`,
      `${t('Vārds')}: ${f.name}`,
      `${t('E-pasts')}: ${f.email}`,
      `${t('Preces')}: ${f.items || t('Viss pasūtījums')}`,
      '',
      s.return_address
        ? `${t('Atgriešanas adrese')}: ${s.return_address}. ${t('Naudu atmaksāsim ne vēlāk kā 14 dienu laikā, izmantojot to pašu maksājuma veidu.')}`
        : t('Mēs atsūtīsim norādījumus preces atgriešanai. Naudu atmaksāsim ne vēlāk kā 14 dienu laikā, izmantojot to pašu maksājuma veidu.'),
      '',
      `${t('Ar cieņu')},`,
      `${s.store_name}`,
      s.company_info,
    ].join('\n');
    let mailed = true;
    try {
      const r = await sendMail({ to: f.email, subject: `${s.store_name}: ${t('atteikuma apstiprinājums')} W-${w.id}`, text });
      if (r && r.skipped) mailed = false;
    } catch (e) {
      mailed = false;
      console.error('Ошибка письма об отказе:', e.message);
    }
    const shop = shopInbox(s);
    if (shop) {
      sendMail({ to: shop, replyTo: f.email, subject: `${s.store_name}: ОТКАЗ ОТ ДОГОВОРА W-${w.id}, заказ ${f.order_number}`,
        text: `Покупатель отказался от договора (заявление W-${w.id}).\n\nЗаказ: ${f.order_number}${order ? '' : ' (заказ с таким номером и email не найден — проверьте вручную)'}\nИмя: ${f.name}\nEmail: ${f.email}\nТовары: ${f.items || 'весь заказ'}\nВремя: ${when}\n\nВерните деньги не позже 14 дней (можно удержать до получения товара обратно). Подробности в админке → Отказы.` })
        .catch((e) => console.error('Ошибка письма об отказе (магазин):', e.message));
    }
    render(req, res, 'done', f, null, { w, when, mailed });
  } catch (e) { next(e); }
});

module.exports = router;
