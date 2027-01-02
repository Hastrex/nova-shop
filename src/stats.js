/**
 * Статистика посещений без cookies и без хранения персональных данных.
 * Уникальный посетитель за день = хэш(соль дня + IP + User-Agent). Соль случайная,
 * живёт только в памяти и меняется каждый день, в базу пишутся только суммы по дням.
 * Поэтому согласие на cookies не нужно (подход как у Plausible/Fathom).
 */
const crypto = require('crypto');
const { db } = require('./db');

// Render сам открывает главную каждые несколько секунд (проверка сервера): это около 20 000 просмотров в день
const BOT = /^render\/|bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|monitor|uptime|curl|wget|python|node-fetch|axios|go-http/i;
const SKIP = /^\/(admin|api|healthz|stripe|printful|invoice|review-photo|fonts|css|js|img|favicon|robots\.txt|sitemap\.xml|feed|subscribe|unsubscribe|logout|track\/.)/;

let day = null; let salt = null; let seen = new Set();
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Riga' }); // YYYY-MM-DD

const upView = db.prepare('INSERT INTO stats_views(day, path, views) VALUES(?, ?, 1) ON CONFLICT(day, path) DO UPDATE SET views = views + 1');
const upRef = db.prepare('INSERT INTO stats_refs(day, source, visits) VALUES(?, ?, 1) ON CONFLICT(day, source) DO UPDATE SET visits = visits + 1');
const upDay = db.prepare('INSERT INTO stats_days(day, visitors, views) VALUES(?, ?, 1) ON CONFLICT(day) DO UPDATE SET visitors = visitors + excluded.visitors, views = views + 1');

const upStep = db.prepare('INSERT INTO stats_steps(day, step, people) VALUES(?, ?, 1) ON CONFLICT(day, step) DO UPDATE SET people = people + 1');

/** Код посетителя на сегодня. Каждый день соль новая, вчерашние коды забываем. */
function visitorId(req, ua) {
  const d = today();
  if (d !== day) { day = d; salt = crypto.randomBytes(16); seen = new Set(); }
  return crypto.createHash('sha256').update(salt).update(req.ip || '').update(ua).digest('base64').slice(0, 16);
}

/**
 * Путь покупателя. Шаги присылает страница, когда человек её листает или нажимает, поэтому роботов здесь почти нет.
 * Каждый человек считается на каждом шаге один раз в день.
 */
const STEPS = ['visit', 'product', 'cart', 'checkout', 'order'];
function step(req, names) {
  const ua = req.get('user-agent') || '';
  if (!ua || BOT.test(ua) || (req.user && req.user.role === 'admin')) return;
  const id = visitorId(req, ua);
  for (const name of new Set(names)) {
    if (!STEPS.includes(name) || seen.has(`${name}:${id}`)) continue;
    seen.add(`${name}:${id}`);
    try { upStep.run(day, name); } catch { /* статистика не должна ломать сайт */ }
  }
}

function normPath(p) {
  const s = String(p || '/').split('?')[0].replace(/\/+$/, '') || '/';
  return s.slice(0, 200);
}

function sourceOf(req) {
  const utm = req.query && (req.query.utm_source || req.query.ref);
  if (utm) return String(utm).toLowerCase().slice(0, 60);
  const r = req.get('referer');
  if (!r) return null;
  try {
    const h = new URL(r).hostname.replace(/^www\./, '');
    if (h === req.hostname || h === String(process.env.BASE_URL || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '')) return null;
    return h.slice(0, 60);
  } catch { return null; }
}

function middleware(req, res, next) {
  if (req.method !== 'GET' || SKIP.test(req.path) || /\.[a-z0-9]{2,5}$/i.test(req.path)) return next();
  const ua = req.get('user-agent') || '';
  if (!ua || BOT.test(ua) || req.get('purpose') === 'prefetch' || req.get('sec-purpose')) return next();
  res.on('finish', () => {
    try {
      if (res.statusCode !== 200 || !/html/.test(res.get('content-type') || '')) return;
      if (req.user && req.user.role === 'admin') return; // свои визиты не считаем
      const id = visitorId(req, ua);
      const d = day;
      const isNew = !seen.has(id);
      if (isNew) seen.add(id);
      upDay.run(d, isNew ? 1 : 0);
      upView.run(d, normPath(req.path));
      if (isNew) { const src = sourceOf(req); if (src) upRef.run(d, src); }
    } catch (e) { /* статистика не должна ломать сайт */ }
  });
  next();
}

function report(days = 30) {
  const from = new Date(Date.now() - (days - 1) * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Riga' });
  const rows = db.prepare('SELECT day, visitors, views FROM stats_days WHERE day >= ? ORDER BY day').all(from);
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const series = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Riga' });
    series.push({ d, visitors: (byDay.get(d) || {}).visitors || 0, views: (byDay.get(d) || {}).views || 0 });
  }
  const orders = db.prepare("SELECT COUNT(*) c, COALESCE(SUM(total_cents),0) v FROM orders WHERE status NOT IN ('pending','cancelled') AND date(created_at) >= ?").get(from);
  const since = db.prepare('SELECT MIN(day) d FROM stats_steps').get().d || null;
  const people = Object.fromEntries(db.prepare('SELECT step, SUM(people) n FROM stats_steps WHERE day >= ? GROUP BY step').all(from).map((r) => [r.step, r.n]));
  const start = since && since > from ? since : from;
  const paid = db.prepare("SELECT COUNT(*) c FROM orders WHERE status NOT IN ('pending','cancelled') AND date(created_at) >= ?").get(start).c;
  return {
    since, start, paid, steps: STEPS.map((k) => people[k] || 0),
    series,
    visitors: series.reduce((a, x) => a + x.visitors, 0),
    views: series.reduce((a, x) => a + x.views, 0),
    orders,
    pages: db.prepare('SELECT path, SUM(views) v FROM stats_views WHERE day >= ? GROUP BY path ORDER BY v DESC LIMIT 15').all(from),
    products: db.prepare("SELECT path, SUM(views) v FROM stats_views WHERE day >= ? AND path LIKE '/product/%' GROUP BY path ORDER BY v DESC LIMIT 10").all(from),
    sources: db.prepare('SELECT source, SUM(visits) v FROM stats_refs WHERE day >= ? GROUP BY source ORDER BY v DESC LIMIT 15').all(from),
  };
}

/** Вход покупателя в аккаунт: каждый человек один раз в день, в путь покупателя этот счётчик не входит */
function login(req) {
  const ua = req.get('user-agent') || '';
  const id = visitorId(req, ua);
  if (seen.has(`login:${id}`)) return;
  seen.add(`login:${id}`);
  try { upStep.run(day, 'login'); } catch { /* статистика не должна ломать сайт */ }
}

/** Сайт klikweb.lv статический, его посещения и заявки считает этот сервер: kw-visit, kw-view, kw-form */
function klikweb(req, form = false) {
  const ua = req.get('user-agent') || '';
  if (!ua || BOT.test(ua)) return;
  const id = visitorId(req, ua);
  try {
    if (form) { upStep.run(day, 'kw-form'); return; }
    upStep.run(day, 'kw-view');
    if (!seen.has(`kw:${id}`)) { seen.add(`kw:${id}`); upStep.run(day, 'kw-visit'); }
  } catch { /* статистика не должна ломать сайт */ }
}

/**
 * Сводка для личного дашборда владельца: одна строка «[site-stats] {...}» в журнале сервера.
 * Только суммы по дням, без имён и адресов. Дашборд читает последнюю строку через Render.
 * Строка дня: [дата, посетители, просмотры, новые аккаунты, входы, новые подписчики рассылки, оплаченные заказы].
 */
function summary(days = 31) {
  const riga = (d) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Riga' });
  const list = Array.from({ length: days }, (_, i) => riga(new Date(Date.now() - (days - 1 - i) * 86400000)));
  const rows = new Map(list.map((d) => [d, [d, 0, 0, 0, 0, 0, 0]]));
  const add = (d, col, n) => { const r = rows.get(d); if (r) r[col] += n; };
  for (const r of db.prepare('SELECT day, visitors, views FROM stats_days WHERE day >= ?').all(list[0])) { add(r.day, 1, r.visitors); add(r.day, 2, r.views); }
  for (const r of db.prepare("SELECT day, people FROM stats_steps WHERE step = 'login' AND day >= ?").all(list[0])) add(r.day, 4, r.people);
  // В базе время UTC, день нужен рижский
  const byTime = (sql, col) => { for (const { at } of db.prepare(sql).all()) add(riga(new Date(at.replace(' ', 'T') + 'Z')), col, 1); };
  byTime("SELECT created_at at FROM users WHERE role != 'admin'", 3);
  byTime('SELECT COALESCE(confirmed_at, created_at) at FROM subscribers WHERE confirmed = 1', 5);
  byTime("SELECT created_at at FROM orders WHERE status NOT IN ('pending','cancelled')", 6);
  // klikweb.lv: [дата, посетители, просмотры, заявки]
  const kw = new Map(list.map((d) => [d, [d, 0, 0, 0]]));
  for (const r of db.prepare("SELECT day, step, people FROM stats_steps WHERE step LIKE 'kw-%' AND day >= ?").all(list[0])) {
    const row = kw.get(r.day); if (row) row[['kw-visit', 'kw-view', 'kw-form'].indexOf(r.step) + 1] = r.people;
  }
  const count = (sql) => db.prepare(sql).get().n;
  return {
    site: 'topbaltic.eu', at: new Date().toISOString(),
    accounts: count("SELECT COUNT(*) n FROM users WHERE role != 'admin'"),
    subscribers: count('SELECT COUNT(*) n FROM subscribers WHERE confirmed = 1'),
    orders: count("SELECT COUNT(*) n FROM orders WHERE status NOT IN ('pending','cancelled')"),
    days: [...rows.values()],
    klikweb: [...kw.values()],
  };
}

/** Пишет сводку при запуске и раз в сутки, сразу после полуночи по Риге: вчерашний день уже полный */
function startSummary() {
  let last = null;
  const write = () => { last = today(); try { console.log('[site-stats] ' + JSON.stringify(summary())); } catch (e) { console.error('site-stats', e.message); } };
  write();
  setInterval(() => { if (last !== today()) write(); }, 300e3).unref();
}

module.exports = { middleware, step, login, klikweb, report, summary, startSummary };
