/**
 * Товары с именем покупателя.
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
const font = fontkit.openSync(path.join(DIR, 'unbounded-700.ttf'));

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
};

const template = (key) => (Object.prototype.hasOwnProperty.call(TEMPLATES, key) ? TEMPLATES[key] : null);

/** Контуры строки: команды с координатами от левого края, ось Y вниз */
function layout(text, size) {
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

/** Размер, при котором текст помещается; null — слишком длинный */
function fit(tpl, text) {
  const full = layout(text, tpl.size).width;
  const size = Math.min(tpl.size, (tpl.size * tpl.maxWidth) / full);
  return size < tpl.minSize ? null : size;
}

/** Проверка текста покупателя: { text } или { error } (ключ перевода) */
function check(key, raw) {
  const tpl = template(key);
  if (!tpl) return { error: 'Šai precei vārdu pievienot nevar.' };
  const text = String(raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleUpperCase('lv');
  if (!text) return { error: 'Ierakstiet vārdu.' };
  if ([...text].length > MAX) return { error: 'Teksts ir pārāk garš.' };
  if (!/^[\p{L}\p{N} .,&+!'’/-]+$/u.test(text) || !/[\p{L}\p{N}]/u.test(text)
    || [...text].some((c) => !font.hasGlyphForCodePoint(c.codePointAt(0)))) return { error: 'Izmantojiet tikai burtus, ciparus un vienkāršas pieturzīmes.' };
  if (!fit(tpl, text)) return { error: 'Teksts ir pārāk garš.' };
  return { text };
}

const toPath = (cmds, map) => cmds.map(({ op, args }) => {
  let s = op;
  for (let i = 0; i < args.length; i += 2) s += map(args[i], args[i + 1]).map((n) => n.toFixed(2)).join(' ') + ' ';
  return s;
}).join('');

/** Имя, наложенное на фото кружки: прозрачный SVG размером с фото */
function overlaySvg(key, text) {
  const tpl = template(key); const v = tpl.view;
  const l = layout(text, fit(tpl, text));
  const d = toPath(l.cmds, (x, y) => {
    const a = v.turn + ((x - l.width / 2) * v.scale) / v.r;
    return [v.cx + v.r * Math.sin(a), v.y0 + v.scale * (tpl.baseline + y) + v.drop * Math.cos(a)];
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${v.size}" height="${v.size}" viewBox="0 0 ${v.size} ${v.size}"><path fill="${tpl.color}" d="${d}"/></svg>`;
}

/** Файл для печати */
function printPng(key, text) {
  const tpl = template(key);
  const l = layout(text, fit(tpl, text));
  const names = tpl.centers.map((c) => `<path fill="${tpl.color}" d="${toPath(l.cmds, (x, y) => [c - l.width / 2 + x, tpl.baseline + y])}"/>`).join('');
  const art = fs.readFileSync(path.join(DIR, tpl.art)).toString('base64');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${tpl.width}" height="${tpl.height}"><image width="${tpl.width}" height="${tpl.height}" xlink:href="data:image/png;base64,${art}"/>${names}</svg>`;
  const { Resvg } = require('@resvg/resvg-js');
  return new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng();
}

const secret = () => String(process.env.JWT_SECRET || process.env.ADMIN_PASSWORD || 'print');
const sign = (key, enc) => crypto.createHmac('sha256', secret()).update(`print:${key}:${enc}`).digest('hex').slice(0, 24);

function printUrl(key, text) {
  const enc = Buffer.from(text, 'utf8').toString('base64url');
  return `${String(process.env.BASE_URL || '').replace(/\/$/, '')}/print/${key}/${enc}-${sign(key, enc)}.png`;
}
/** Текст из подписанной ссылки или null */
function readPrintUrl(key, enc, sig) {
  const a = Buffer.from(sign(key, enc)); const b = Buffer.from(String(sig));
  if (!template(key) || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return check(key, Buffer.from(enc, 'base64url').toString('utf8')).text || null;
}

module.exports = { MAX, TEMPLATES, template, check, overlaySvg, printPng, printUrl, readPrintUrl };
