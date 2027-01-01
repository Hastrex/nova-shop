/**
 * Счёт фирме до оплаты (rēķins apmaksai ar pārskaitījumu). Создаётся в админке: /admin/firm-invoices.
 * Номера идут подряд (TB-2027-001) и не используются повторно: ошибочный счёт отменяют, а не удаляют.
 * Реквизиты продавца и банка записываются в сам счёт, поэтому старые счета не меняются вместе с настройками.
 */
const path = require('path');
const PDFDocument = require('pdfkit');
const { db, settings } = require('./db');
const { money, toCents } = require('./util');
const { vatRateOf } = require('./pricing');

const FONT = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans.ttf');
const FONT_B = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans-Bold.ttf');
const ROWS = 6;

const clean = (v, n = 200) => String(v ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, n);
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Riga' });
const isDate = (d) => /^20\d\d-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const plusDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const fmtDate = (d) => d.split('-').reverse().join('.');
const fmtIban = (s) => s.replace(/(.{4})(?=.)/g, '$1 ');
const list = (v) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);

// Контрольная сумма IBAN (ISO 13616): ловит опечатку в номере счёта
function ibanOk(s) {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s) || (s.startsWith('LV') && s.length !== 21)) return false;
  let r = 0;
  for (const c of s.slice(4) + s.slice(0, 4)) for (const d of String(parseInt(c, 36))) r = (r * 10 + Number(d)) % 97;
  return r === 1;
}

/** Данные формы → счёт или понятная ошибка. */
function parse(body) {
  const s = settings();
  const f = {
    buyer: clean(body.buyer), buyer_reg: clean(body.buyer_reg, 40), buyer_vat: clean(body.buyer_vat, 40), buyer_address: clean(body.buyer_address, 300),
    date: clean(body.date, 10) || today(), days: parseInt(body.days, 10),
    bank: clean(body.bank, 100), iban: clean(body.iban, 60).replace(/\s/g, '').toUpperCase(),
    items: [],
  };
  const [titles, qtys, prices] = [list(body.item_title), list(body.item_qty), list(body.item_price)];
  let error = null;
  titles.slice(0, ROWS).forEach((t, i) => {
    const title = clean(t); const q = clean(qtys[i], 12); const p = clean(prices[i], 16).replace(/[\s€]/g, '');
    if (!title && !p) return;
    const qty = Number(q); const price_cents = /^\d{1,6}([.,]\d{1,2})?$/.test(p) ? toCents(p) : 0;
    f.items.push({ title, qty: q, price: p, price_cents });
    if (!title || !Number.isInteger(qty) || qty < 1 || qty > 100000 || !price_cents) error = error || `Проверьте строку ${i + 1}: нужны товар, количество целым числом и цена, например 14,90`;
    else f.items[f.items.length - 1].qty = qty;
  });
  if (!f.buyer) error = 'Впишите название фирмы';
  else if (!f.buyer_reg) error = 'Впишите регистрационный номер фирмы';
  else if (!f.buyer_address) error = 'Впишите юридический адрес фирмы';
  else if (!isDate(f.date)) error = 'Проверьте дату счёта';
  else if (!(f.days >= 1 && f.days <= 90)) error = 'Срок оплаты: от 1 до 90 дней';
  else if (!error && !f.items.length) error = 'Добавьте хотя бы один товар';
  else if (!error && !f.bank) error = 'Впишите название вашего банка';
  else if (!error && !ibanOk(f.iban)) error = 'Номер счёта (IBAN) не сходится. Скопируйте его из интернет-банка ещё раз';
  else if (!error && !(s.company_name && s.company_reg_no && s.company_address)) error = 'Сначала заполните реквизиты продавца в «Настройках»';
  if (error) return { error, f };
  const total_cents = f.items.reduce((a, i) => a + i.qty * i.price_cents, 0);
  const inv = { ...f, due: plusDays(f.date, f.days), total_cents, currency: s.currency || 'EUR', vat_rate: vatRateOf(s) || 0,
    seller: { name: s.company_name, reg: s.company_reg_no, vat: s.company_vat || '', address: s.company_address, phone: s.company_phone || '', email: s.support_email || '', store: s.store_name || '' } };
  return { error: null, f, inv };
}

const fromRow = (r) => r && { ...JSON.parse(r.data), id: r.id, number: r.number, status: r.status };
const get = (id) => fromRow(db.prepare('SELECT * FROM firm_invoices WHERE id = ?').get(Number(id) || 0));
const all = () => db.prepare('SELECT * FROM firm_invoices ORDER BY id DESC LIMIT 500').all().map(fromRow);

/** once — одноразовый ключ формы: двойное нажатие не создаёт второй счёт. */
const create = db.transaction((inv, once) => {
  const old = db.prepare('SELECT id FROM firm_invoices WHERE once = ?').get(once);
  if (old) return old.id;
  const prefix = `TB-${inv.date.slice(0, 4)}-`;
  const max = db.prepare('SELECT MAX(CAST(substr(number, ?) AS INTEGER)) n FROM firm_invoices WHERE number LIKE ?').get(prefix.length + 1, `${prefix}%`).n || 0;
  const number = prefix + String(max + 1).padStart(3, '0');
  return Number(db.prepare('INSERT INTO firm_invoices(number, data, once) VALUES(?, ?, ?)').run(number, JSON.stringify(inv), once).lastInsertRowid);
});
const setStatus = (id, st) => ['new', 'paid', 'cancelled'].includes(st) && db.prepare("UPDATE firm_invoices SET status = ?, paid_at = CASE WHEN ? = 'paid' THEN COALESCE(paid_at, datetime('now')) END WHERE id = ?").run(st, st, Number(id) || 0).changes > 0;

/** Пишет PDF в поток. Без номера — черновик. */
function render(inv, out) {
  const m = (c) => money(c, inv.currency, 'lv-LV');
  const vat = inv.vat_rate ? Math.round((inv.total_cents * inv.vat_rate) / (100 + inv.vat_rate)) : 0;
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Rēķins ${inv.number || 'melnraksts'}`, Author: inv.seller.name } });
  doc.registerFont('r', FONT);
  doc.registerFont('b', FONT_B);
  doc.pipe(out);
  const W = doc.page.width - 100;

  doc.fillColor('#000').font('b').fontSize(20).text(inv.seller.store, 50, 50);
  doc.font('b').fontSize(16).text('RĒĶINS', 50, 52, { width: W, align: 'right' });
  doc.font('r').fontSize(9).fillColor('#555')
    .text(inv.number ? `Rēķina Nr.: ${inv.number}` : 'MELNRAKSTS', 50, 76, { width: W, align: 'right' })
    .text(`Datums: ${fmtDate(inv.date)}`, 50, 89, { width: W, align: 'right' })
    .text(`Apmaksāt līdz: ${fmtDate(inv.due)}`, 50, 102, { width: W, align: 'right' });
  if (!inv.number || inv.status === 'cancelled') doc.font('b').fontSize(11).fillColor('#a3260a').text(inv.number ? 'ANULĒTS, neapmaksāt' : 'Melnraksts, neapmaksāt', 50, 78, { width: W / 2 });

  const top = 135; const col = W / 2 - 10; const bx = 50 + W / 2 + 10;
  const party = (x, label, lines) => {
    doc.fillColor('#000').font('b').fontSize(10).text(label, x, top, { width: col });
    doc.font('r').fontSize(9).text(lines.filter(Boolean).join('\n'), x, top + 15, { width: col, lineGap: 1.5 });
    return doc.y;
  };
  const q = inv.seller;
  const y1 = party(50, 'Pārdevējs', [q.name, `Reģ. Nr. ${q.reg}`, q.vat && `PVN Nr. ${q.vat}`, q.address, q.phone, q.email]);
  const y2 = party(bx, 'Pircējs', [inv.buyer, `Reģ. Nr. ${inv.buyer_reg}`, inv.buyer_vat && `PVN Nr. ${inv.buyer_vat}`, inv.buyer_address]);

  let y = Math.max(y1, y2) + 24;
  const cx = [56, 50 + W * 0.52, 50 + W * 0.66, 50 + W * 0.82]; const cw = [W * 0.5 - 6, W * 0.13, W * 0.15, W * 0.18 - 6];
  const line = (cells, font) => cells.forEach((c, i) => doc.font(font).fontSize(9).fillColor('#000').text(c, cx[i], y, { width: cw[i], align: i ? 'right' : 'left' }));
  doc.rect(50, y - 5, W, 20).fill('#f1efea');
  line(['Prece', 'Daudzums', 'Cena', 'Summa'], 'b');
  y += 24;
  for (const i of inv.items) {
    doc.font('r').fontSize(9);
    const h = Math.max(14, doc.heightOfString(i.title, { width: cw[0] }));
    line([i.title, `${i.qty} gab.`, m(i.price_cents), m(i.qty * i.price_cents)], 'r');
    y += h + 6;
    doc.moveTo(50, y - 3).lineTo(50 + W, y - 3).strokeColor('#e6e2da').lineWidth(0.5).stroke();
  }
  y += 10;
  const tot = (label, val, bold) => {
    doc.font(bold ? 'b' : 'r').fontSize(bold ? 12 : 9).fillColor('#000')
      .text(label, 50 + W * 0.35, y, { width: W * 0.4, align: 'right' })
      .text(val, 50 + W * 0.76, y, { width: W * 0.24 - 6, align: 'right' });
    y += bold ? 24 : 15;
  };
  if (inv.vat_rate) { tot('Summa bez PVN', m(inv.total_cents - vat)); tot(`PVN ${inv.vat_rate}%`, m(vat)); }
  tot('Kopā apmaksai', m(inv.total_cents), true);
  if (!inv.vat_rate) { doc.font('r').fontSize(9).fillColor('#555').text('Pārdevējs nav PVN maksātājs, PVN netiek piemērots.', 50, y, { width: W - 6, align: 'right' }); y += 20; }

  y += 10;
  doc.rect(50, y, W, 86).fill('#f7f5f0');
  doc.fillColor('#000').font('b').fontSize(10).text('Apmaksa ar pārskaitījumu', 62, y + 10, { width: W - 24 });
  [['Saņēmējs', q.name], ['Banka', inv.bank], ['Konts (IBAN)', fmtIban(inv.iban)], ['Maksājuma mērķis', inv.number ? `Rēķins Nr. ${inv.number}` : 'Rēķins Nr. …']].forEach(([k, v], i) => {
    doc.font('r').fontSize(9).fillColor('#555').text(k, 62, y + 28 + i * 13, { width: 110 });
    doc.font('b').fontSize(9).fillColor('#000').text(v, 175, y + 28 + i * 13, { width: W - 140 });
  });
  doc.font('r').fillColor('#777').fontSize(8).text('Rēķins sagatavots elektroniski un ir derīgs bez paraksta.', 50, doc.page.height - 80, { width: W, align: 'center' });
  doc.end();
}

module.exports = { ROWS, parse, create, get, all, setStatus, render, today, ibanOk, fmtDate };
