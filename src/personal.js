/**
 * Товары с именем покупателя и открытки с его текстом внутри (kind: 'card').
 *
 * Шаблон (products.personal) описывает, где стоит имя: на печатном файле и на фото для предпросмотра.
 * Имя рисуется контурами букв из одного шрифта, поэтому покупатель видит ровно то, что уйдёт в печать.
 * Файл для печати Printful забирает по подписанной ссылке /print/….png, он создаётся при запросе.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const fontkit = require('fontkit');

const DIR = path.join(__dirname, '..', 'assets', 'print');
const MAX = 20;
const CARD_MAX = 200;
const FONTS = { name: fontkit.openSync(path.join(DIR, 'unbounded-700.ttf')), card: fontkit.openSync(path.join(DIR, 'caveat-600.ttf')) };
const fontOf = (tpl) => FONTS[tpl.kind || 'name'];

// Открытка 5×7 дюймов, 300 dpi с припуском под обрез: текст печатается внутри справа, обложка остаётся своей
const card = (label, front) => ({
  label, front, kind: 'card', max: CARD_MAX, placement: 'inside2', width: 1575, height: 2175,
  size: 170, minSize: 84, maxWidth: 1180, maxHeight: 1640, line: 1.12, color: '#2B2520',
  photo: '/img/personal/card.jpg',
  view: { size: 720, x: 215, y: 50, scale: 443 / 1575 },
});

const TEMPLATES = {
  'milu-tevi-mug': {
    label: 'Кружка «Mīlu tevi»: имя под надписью',
    art: 'milu-tevi-mug.png', width: 2700, height: 1050,
    centers: [675, 2025], // рисунок стоит с двух сторон кружки
    baseline: 984, size: 84, minSize: 48, maxWidth: 940, color: '#9E3039',
    photo: '/img/personal/milu-tevi-mug.jpg',
    // Фото 720×720: цилиндр кружки (центр, радиус, поворот) и масштаб печати на нём
    view: { size: 720, cx: 299, r: 199, turn: 0.187, scale: 199 / 480, y0: 143.98, drop: 34 },
  },
  'ligo-mug': {
    label: 'Кружка «Līgo»: имя под венком',
    art: 'ligo-mug.png', width: 2700, height: 1050,
    centers: [675, 2025],
    baseline: 1000, size: 74, minSize: 46, maxWidth: 900, color: '#4A6B35',
    photo: '/img/personal/ligo-mug.jpg',
    view: { size: 720, cx: 299, r: 199, turn: 0.187, scale: 199 / 480, y0: 143.98, drop: 34 },
  },
  'josta-mug': {
    label: 'Кружка с именем и латышскими знаками',
    required: true, // без имени середина кружки пустая, поэтому купить её без имени нельзя
    art: 'josta-mug.png', width: 2700, height: 1050,
    centers: [675, 2025],
    baseline: 589, middle: true, size: 176, minSize: 48, maxWidth: 950, color: '#1C1914',
    photo: '/img/personal/josta-mug.jpg',
    view: { size: 720, cx: 299, r: 199, turn: 0.187, scale: 199 / 480, y0: 143.98, drop: 34 },
  },
  'milu-tevi-tote': {
    label: 'Сумка «Mīlu tevi»: имя под надписью',
    art: 'milu-tevi-tote.png', width: 3132, height: 2934,
    centers: [1566],
    baseline: 2880, size: 210, minSize: 120, maxWidth: 2800, color: '#9E3039',
    photo: '/img/personal/milu-tevi-tote.jpg',
    view: { size: 720, cx: 360, scale: 0.1354, y0: 139 }, // ткань плоская
  },
  'card-milu-tevi': card('Открытка «Mīlu tevi»: текст внутри', 'card-milu-tevi.png'),
  'card-labdien': card('Открытка «Labdien»: текст внутри', 'card-labdien.png'),
};

const template = (key) => (Object.prototype.hasOwnProperty.call(TEMPLATES, key) ? TEMPLATES[key] : null);

/** Контуры строки: команды с координатами от левого края, ось Y вниз */
function layout(font, text, size) {
  const k = size / font.unitsPerEm;
  const run = font.layout(text);
  let x = 0;
  const cmds = [];
  run.glyphs.forEach((g, i) => {
    const p = run.positions[i];
    for (const c of g.path.commands) {
      const args = [];
      for (let j = 0; j < c.args.length; j += 2) args.push((x + p.xOffset + c.args[j]) * k, -(p.yOffset + c.args[j + 1]) * k);
      cmds.push({ op: { moveTo: 'M', lineTo: 'L', quadraticCurveTo: 'Q', bezierCurveTo: 'C', closePath: 'Z' }[c.command], args });
    }
    x += p.xAdvance;
  });
  return { cmds, width: x * k };
}

/** Размер, при котором имя помещается; null — слишком длинное */
function fit(tpl, text) {
  const full = layout(fontOf(tpl), text, tpl.size).width;
  const size = Math.min(tpl.size, (tpl.size * tpl.maxWidth) / full);
  return size < tpl.minSize ? null : size;
}

/** Базовая линия имени; middle — уменьшенное имя остаётся посередине между полосами (высота букв около 0,72 размера) */
const baselineOf = (tpl, size) => tpl.baseline - (tpl.middle ? (tpl.size - size) * 0.36 : 0);

/** Текст открытки: переносы по словам и самый крупный подходящий размер; null — не помещается */
function fitCard(tpl, text) {
  const font = fontOf(tpl);
  for (let size = tpl.size; size >= tpl.minSize; size -= 4) {
    const width = (s) => layout(font, s, size).width;
    const lines = [];
    let ok = true;
    for (const para of text.split('\n')) {
      let cur = '';
      for (const word of para.split(' ')) {
        const next = cur ? `${cur} ${word}` : word;
        if (width(next) <= tpl.maxWidth) { cur = next; continue; }
        if (!cur || width(word) > tpl.maxWidth) { ok = false; break; }
        lines.push(cur); cur = word;
      }
      if (!ok) break;
      lines.push(cur);
    }
    if (ok && lines.length * size * tpl.line <= tpl.maxHeight) return { size, lines };
  }
  return null;
}

/** Проверка текста покупателя: { text } или { error } (ключ перевода) */
function check(key, raw) {
  const tpl = template(key);
  if (!tpl) return { error: 'Šai precei vārdu pievienot nevar.' };
  const isCard = tpl.kind === 'card';
  const src = String(raw ?? '').normalize('NFC');
  const text = isCard
    ? src.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
    : src.replace(/\s+/g, ' ').trim().toLocaleUpperCase('lv');
  if (!text) return { error: isCard ? 'Ierakstiet tekstu.' : 'Ierakstiet vārdu.' };
  if ([...text].length > (tpl.max || MAX)) return { error: 'Teksts ir pārāk garš.' };
  const allowed = isCard ? /^[\p{L}\p{N}\p{P} \n+=]+$/u : /^[\p{L}\p{N} .,&+!'’/-]+$/u;
  if (!allowed.test(text) || !/[\p{L}\p{N}]/u.test(text)
    || [...text].some((c) => c !== '\n' && !fontOf(tpl).hasGlyphForCodePoint(c.codePointAt(0)))) return { error: 'Izmantojiet tikai burtus, ciparus un vienkāršas pieturzīmes.' };
  if (!(isCard ? fitCard(tpl, text) : fit(tpl, text))) return { error: 'Teksts ir pārāk garš.' };
  return { text };
}

const toPath = (cmds, map) => cmds.map(({ op, args }) => {
  let s = op;
  for (let i = 0; i < args.length; i += 2) s += map(args[i], args[i + 1]).map((n) => n.toFixed(2)).join(' ') + ' ';
  return s;
}).join('');

/** Контуры текста открытки по центру страницы, в координатах печатного файла */
function cardPath(tpl, text, map = (x, y) => [x, y]) {
  const { size, lines } = fitCard(tpl, text);
  const step = size * tpl.line;
  const top = (tpl.height - lines.length * step) / 2;
  return lines.map((line, n) => {
    const l = layout(fontOf(tpl), line, size);
    return toPath(l.cmds, (x, y) => map((tpl.width - l.width) / 2 + x, top + n * step + size * 0.8 + y));
  }).join('');
}

/** Текст, наложенный на фото товара: прозрачный SVG размером с фото */
function overlaySvg(key, text) {
  const tpl = template(key); const v = tpl.view;
  let d;
  if (tpl.kind === 'card') d = cardPath(tpl, text, (x, y) => [v.x + x * v.scale, v.y + y * v.scale]);
  else {
    const size = fit(tpl, text);
    const l = layout(fontOf(tpl), text, size);
    d = toPath(l.cmds, (x, y) => {
      const dx = (x - l.width / 2) * v.scale;
      const py = v.y0 + v.scale * (baselineOf(tpl, size) + y);
      if (!v.r) return [v.cx + dx, py];
      const a = v.turn + dx / v.r;
      return [v.cx + v.r * Math.sin(a), py + v.drop * Math.cos(a)];
    });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${v.size}" height="${v.size}" viewBox="0 0 ${v.size} ${v.size}"><path fill="${tpl.color}" d="${d}"/></svg>`;
}

/** Файл для печати */
function printPng(key, text) {
  const tpl = template(key);
  let body;
  if (tpl.kind === 'card') body = `<path fill="${tpl.color}" d="${cardPath(tpl, text)}"/>`;
  else {
    const size = fit(tpl, text);
    const l = layout(fontOf(tpl), text, size);
    const names = tpl.centers.map((c) => `<path fill="${tpl.color}" d="${toPath(l.cmds, (x, y) => [c - l.width / 2 + x, baselineOf(tpl, size) + y])}"/>`).join('');
    const art = fs.readFileSync(path.join(DIR, tpl.art)).toString('base64');
    body = `<image width="${tpl.width}" height="${tpl.height}" xlink:href="data:image/png;base64,${art}"/>${names}`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${tpl.width}" height="${tpl.height}">${body}</svg>`;
  const { Resvg } = require('@resvg/resvg-js');
  return new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng();
}

const secret = () => String(process.env.JWT_SECRET || process.env.ADMIN_PASSWORD || 'print');
const sign = (key, enc) => crypto.createHmac('sha256', secret()).update(`print:${key}:${enc}`).digest('hex').slice(0, 24);

function printUrl(key, text) {
  return signedUrl(key, Buffer.from(text, 'utf8').toString('base64url'));
}
const signedUrl = (key, enc) => `${String(process.env.BASE_URL || '').replace(/\/$/, '')}/print/${key}/${enc}-${sign(key, enc)}.png`;
const FRONT = 'front'; // обложка открытки; как текст покупателя не расшифровывается, это не UTF-8
/** Файлы заказа для Printful; type — место печати обычного файла товара */
function printFiles(key, text, type) {
  const tpl = template(key);
  const url = printUrl(key, text);
  return tpl.front ? [{ type, url: signedUrl(key, FRONT) }, { type: tpl.placement, url }] : [{ type, url }];
}
/** Файл по подписанной ссылке (PNG) или null */
function readPrintUrl(key, enc, sig) {
  const a = Buffer.from(sign(key, enc)); const b = Buffer.from(String(sig));
  if (!template(key) || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const tpl = template(key);
  if (tpl.front && enc === FRONT) return fs.readFileSync(path.join(DIR, tpl.front));
  const { text } = check(key, Buffer.from(enc, 'base64url').toString('utf8'));
  return text ? printPng(key, text) : null;
}

module.exports = { MAX, TEMPLATES, template, check, overlaySvg, printPng, printUrl, printFiles, readPrintUrl };
