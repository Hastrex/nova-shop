require('dotenv').config();
require('./src/secret-files');
require('./src/instrument');
const path = require('path');
const fs = require('fs');

// Новый пустой диск + настроены резервные копии → сначала восстанавливаем последнюю копию базы
{
  const backup = require('./src/backup');
  const dbFile = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'store.db');
  if (backup.enabled() && !fs.existsSync(dbFile) && process.env.BACKUP_RESTORE_ON_EMPTY !== 'false') {
    require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'src', 'restore-cli.js')], { stdio: 'inherit' });
  }
}
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');

const { settings } = require('./src/db');
const { seed } = require('./src/seed');
const { loadUser, csrf } = require('./src/auth');
const { money, STATUS_LABELS, STATUS_LV } = require('./src/util');

seed();
require('./src/backup').schedule();
require('./src/marketing').startReminders();
require('./src/newsletter').startScheduler();
// Аварийный сброс 2FA, если телефон потерян: задайте RESET_2FA_EMAIL в Render → Environment, перезапустите, затем удалите переменную
if (process.env.RESET_2FA_EMAIL) {
  const r = require('./src/db').db.prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE email = ?').run(String(process.env.RESET_2FA_EMAIL).trim().toLowerCase());
  console.warn(`⚠️  2FA сброшена для ${process.env.RESET_2FA_EMAIL}: ${r.changes} пользователь(ей). Удалите RESET_2FA_EMAIL.`);
}
require('./src/affiliate').startAutoSync();
if (require('./src/printful').enabled()) { require('./src/printful').ensureSupplier(); require('./src/printful').startAutoSync(); }

const app = express();
// Версия статических файлов: меняется при каждом деплое, чтобы браузеры не держали старые CSS/JS
const ASSET_V = String(process.env.RENDER_GIT_COMMIT || Date.now().toString(36)).slice(0, 8);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Проверка работоспособности для Render и мониторинга (без переадресаций): сервер отвечает и база читается
app.get('/healthz', (req, res) => {
  try {
    require('./src/db').db.prepare('SELECT 1').get();
    res.type('text/plain').send('ok');
  } catch (e) {
    res.status(503).type('text/plain').send('db error');
  }
});

// Основной домен: с *.onrender.com и других адресов делаем 301 на BASE_URL (кроме webhook'ов)
const CANON = (() => { try { return process.env.BASE_URL ? new URL(process.env.BASE_URL) : null; } catch { return null; } })();
app.use((req, res, next) => {
  if (!CANON || req.path.startsWith('/stripe/') || req.path.startsWith('/printful/')) return next();
  const host = String(req.headers.host || '').toLowerCase();
  if (host && host !== CANON.host.toLowerCase() && !/^(localhost|127\.0\.0\.1)(:|$)/.test(host)) {
    return res.redirect(301, `${CANON.origin}${req.originalUrl}`);
  }
  next();
});

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      styleSrc: ["'self'", "'unsafe-inline'"],
      fontSrc: ["'self'"],
      scriptSrc: ["'self'"],
      formAction: ["'self'", 'https://checkout.stripe.com'],
      connectSrc: ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(compression());

// Stripe webhook должен получить «сырое» тело — подключаем до парсеров
app.use('/stripe', require('./routes/stripe'));
app.use('/printful', require('./routes/printful'));
app.use('/klikweb-form', require('./routes/klikweb')); // форма другого сайта, поэтому до проверки CSRF
// One-click отписка (RFC 8058): почтовый клиент шлёт POST без cookie и CSRF
app.post('/unsubscribe', express.urlencoded({ extended: false }), (req, res) => {
  const ok = require('./src/newsletter').unsubscribe(String(req.query.e || '').toLowerCase(), req.query.t);
  res.status(ok ? 200 : 400).send(ok ? 'ok' : 'invalid');
});

app.post('/cart/stop', (req, res) => {
  const ok = require('./src/saved-carts').stop(req.query.e, req.query.t);
  res.status(ok ? 200 : 400).send(ok ? 'ok' : 'invalid');
});

app.use(express.urlencoded({ extended: false, limit: '2mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '7d' }));

app.use((req, res, next) => {
  const s = settings();
  res.locals.s = s;
  res.locals.siteUrl = (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  res.locals.v = ASSET_V;
  res.locals.fmt = (c) => money(c, s.currency, s.locale);
  res.locals.STATUS = STATUS_LABELS;
  res.locals.STATUS_LV = STATUS_LV;
  res.locals.stripeOn = !!process.env.STRIPE_SECRET_KEY;
  res.locals.baseUrl = (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  res.locals.COUNTRY_COUNT = require('./src/countries').COUNTRIES.length;
  res.locals.path = req.path;
  res.locals.title = '';
  next();
});
app.use(require('./src/legacy-redirects'));
app.use(require('./src/i18n').middleware);
app.use(loadUser);
app.use(csrf);
app.use(require('./src/stats').middleware);

app.use((req, res, next) => {
  if (!req.path.startsWith('/admin')) {
    res.locals.categories = require('./src/db').db.prepare('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.active = 1 AND p.parent_id IS NULL) AS cnt FROM categories c ORDER BY sort, name').all();
    res.locals.cartSync = require('./src/saved-carts').autoSync(req.user);
    res.locals.modeInMenu = require('./src/affiliate').inMenu();
  }
  next();
});
app.use('/', require('./routes/auth'));
app.use('/', require('./routes/withdraw'));
app.use('/account', require('./routes/account'));
app.use('/admin', require('./routes/admin'));
app.use('/', require('./routes/affiliate'));
app.use('/', require('./routes/shop'));

app.use((req, res) => res.status(404).render('error', { title: req.t('Lapa nav atrasta'), message: req.t('Iespējams, tā ir pārvietota vai dzēsta.') }));
if (process.env.SENTRY_DSN) require('@sentry/node').setupExpressErrorHandler(app);
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  const t = req.t || ((x) => x);
  res.status(500).render('error', { title: t('Kaut kas nogāja greizi'), message: t('Mēs jau to risinām. Lūdzu, mēģiniet vēlreiz mazliet vēlāk.') });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`🛍  Магазин запущен: http://localhost:${port}  (админка: /admin)`);
  require('./src/stats').startSummary();
});
