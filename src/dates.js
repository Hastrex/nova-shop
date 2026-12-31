/**
 * Срок доставки датами: рабочие дни Латвии из настроек «Обработка» и «Доставка».
 * День заказа не считается. Printful часто успевает раньше, поэтому дата — ориентир, а не обещание.
 */
const DAY = 86400000;
const iso = (d) => d.toISOString().slice(0, 10);
const utc = (s) => new Date(`${s}T00:00:00Z`);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Riga', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// Пасха по григорианскому календарю
function easter(y) {
  const a = y % 19; const b = Math.floor(y / 100); const c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return new Date(Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1));
}

const cache = {};
function holidays(y) {
  if (cache[y]) return cache[y];
  const set = new Set(['01-01', '05-01', '06-23', '06-24', '12-24', '12-25', '12-26', '12-31'].map((d) => `${y}-${d}`));
  const e = easter(y).getTime();
  set.add(iso(new Date(e - 2 * DAY))); set.add(iso(new Date(e + DAY)));
  // 4 мая и 18 ноября в выходной переносятся на понедельник
  for (const d of ['05-04', '11-18']) {
    const t = utc(`${y}-${d}`); const wd = t.getUTCDay();
    set.add(iso(new Date(t.getTime() + (wd === 6 ? 2 : wd === 0 ? 1 : 0) * DAY)));
  }
  return (cache[y] = set);
}
const isWorkday = (d) => ![0, 6].includes(d.getUTCDay()) && !holidays(d.getUTCFullYear()).has(iso(d));

/** Сдвиг на n рабочих дней вперёд (или назад, если n < 0) */
function shift(date, n) {
  let d = utc(date); const step = n < 0 ? -DAY : DAY;
  for (let left = Math.abs(n); left > 0;) { d = new Date(d.getTime() + step); if (isWorkday(d)) left--; }
  return iso(d);
}

const span = (text, dflt) => { const n = (String(text || '').match(/\d+/g) || []).map(Number); return n.length ? [n[0], n[n.length - 1]] : dflt; };
function totalDays(s) {
  const p = span(s.processing_days, [2, 5]); const d = span(s.delivery_days, [3, 7]);
  return [p[0] + d[0], p[1] + d[1]];
}

/** Примерные даты получения при заказе сегодня: ['ГГГГ-ММ-ДД', 'ГГГГ-ММ-ДД'] */
function estimate(s, from = today()) {
  const [a, b] = totalDays(s);
  return [shift(from, a), shift(from, b)];
}

/** Последний день заказа, чтобы получить не позже target даже при самом долгом сроке */
function lastOrderDay(s, target) {
  const max = totalDays(s)[1];
  let d = utc(target);
  while (shift(iso(d), max) > target) d = new Date(d.getTime() - DAY);
  return iso(d);
}

const MONTHS = {
  lv: ['janvārī', 'februārī', 'martā', 'aprīlī', 'maijā', 'jūnijā', 'jūlijā', 'augustā', 'septembrī', 'oktobrī', 'novembrī', 'decembrī'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
};
// lv: «8.–19. janvārī», en: «8–19 January», ru: «8–19 января»
function format(lang, from, to = from) {
  const L = MONTHS[lang] ? lang : 'lv'; const dot = L === 'lv' ? '.' : '';
  const day = (d) => `${Number(d.slice(8))}${dot}`; const mon = (d) => MONTHS[L][Number(d.slice(5, 7)) - 1];
  if (from === to) return `${day(from)} ${mon(from)}`;
  return from.slice(0, 7) === to.slice(0, 7) ? `${day(from)}–${day(to)} ${mon(to)}` : `${day(from)} ${mon(from)} – ${day(to)} ${mon(to)}`;
}

module.exports = { today, shift, estimate, lastOrderDay, format };
