/**
 * PDF-счёт (rēķins) к оплаченному заказу.
 * Цены в магазине включают НДС, поэтому в счёте сумма без НДС и НДС выделяются из итога
 * по ставке, сохранённой в заказе (orders.vat_rate). Если ставки нет — счёт без НДС.
 */
const path = require('path');
const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const { settings } = require('./db');
const { money } = require('./util');

const FONT = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans.ttf');
const FONT_B = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans-Bold.ttf');

const INVOICE_STATUSES = ['paid', 'processing', 'shipped', 'delivered', 'refunded'];
const hasInvoice = (order) => !!order && INVOICE_STATUSES.includes(order.status);

// Ссылка на счёт для покупателя без входа в аккаунт (из письма)
const secret = () => String(process.env.JWT_SECRET || process.env.ADMIN_PASSWORD || 'invoice');
const invoiceToken = (number) => crypto.createHmac('sha256', secret()).update(`invoice:${number}`).digest('hex').slice(0, 24);
const checkInvoiceToken = (number, t) => {
  const a = Buffer.from(invoiceToken(number));
  const b = Buffer.from(String(t || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const invoiceUrl = (number) => `${process.env.BASE_URL || ''}/invoice/${encodeURIComponent(number)}.pdf?t=${invoiceToken(number)}`;

const L = {
  lv: {
    title: 'RĒĶINS', no: 'Rēķina Nr.', date: 'Datums', order: 'Pasūtījums', seller: 'Pārdevējs', buyer: 'Pircējs',
    item: 'Prece', qty: 'Daudz.', price: 'Cena', sum: 'Summa', shipping: 'Piegāde', discount: 'Atlaide',
    net: 'Summa bez PVN', vat: 'PVN', total: 'Kopā apmaksai', paid: 'Apmaksāts', method: 'Apmaksas veids',
    card: 'maksājumu karte (Stripe)', gift: 'Apmaksāts ar dāvanu karti', gift_card: 'dāvanu karte', manual: 'saskaņā ar vienošanos', email: 'E-pasts',
    noVat: 'Cenās PVN nav iekļauts (pārdevējs nav PVN maksātājs).',
    note: 'Rēķins sagatavots elektroniski un ir derīgs bez paraksta.', refunded: 'Pasūtījums atmaksāts.',
  },
  en: {
    title: 'INVOICE', no: 'Invoice No.', date: 'Date', order: 'Order', seller: 'Seller', buyer: 'Buyer',
    item: 'Item', qty: 'Qty', price: 'Price', sum: 'Amount', shipping: 'Shipping', discount: 'Discount',
    net: 'Amount excl. VAT', vat: 'VAT', total: 'Total', paid: 'Paid', method: 'Payment method',
    card: 'card (Stripe)', gift: 'Paid with gift card', gift_card: 'gift card', manual: 'as agreed', email: 'Email',
    noVat: 'No VAT charged (seller is not VAT registered).',
    note: 'This invoice was issued electronically and is valid without a signature.', refunded: 'This order has been refunded.',
  },
};

function fmtDate(iso, lang) {
  const d = new Date(String(iso || '').replace(' ', 'T') + (String(iso).endsWith('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'lv-LV', { timeZone: 'Europe/Riga', year: 'numeric', month: '2-digit', day: '2-digit' });
}

/** Пишет PDF в поток (res). lang — 'lv' | 'en'. */
function renderInvoice(order, items, lang, out) {
  const s = settings();
  const t = L[lang === 'en' ? 'en' : 'lv'];
  const m = (c) => money(c, order.currency, lang === 'en' ? 'en-IE' : 'lv-LV');
  const rate = Number(order.vat_rate) || 0;
  const vat = rate ? Math.round((order.total_cents * rate) / (100 + rate)) : 0;

  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `${t.title} ${order.number}`, Author: s.company_name || s.store_name } });
  doc.registerFont('r', FONT);
  doc.registerFont('b', FONT_B);
  doc.pipe(out);

  const W = doc.page.width - 100;
  doc.font('b').fontSize(20).text(s.store_name || 'Shop', 50, 50);
  doc.font('b').fontSize(16).text(t.title, 50, 52, { width: W, align: 'right' });
  doc.font('r').fontSize(9).fillColor('#555')
    .text(`${t.no}: ${order.number}`, 50, 76, { width: W, align: 'right' })
    .text(`${t.date}: ${fmtDate(order.paid_at || order.created_at, lang)}`, { width: W, align: 'right' })
    .text(`${t.order}: ${order.number}`, { width: W, align: 'right' });

  // Продавец и покупатель
  const top = 130;
  const col = W / 2 - 10;
  doc.fillColor('#000').font('b').fontSize(10).text(t.seller, 50, top);
  const seller = s.company_name
    ? [s.company_name, s.company_reg_no && `Reģ. Nr. ${s.company_reg_no}`, s.company_vat && `PVN Nr. ${s.company_vat}`, s.company_address, s.company_phone, s.support_email]
    : [s.company_info, s.support_email];
  doc.font('r').fontSize(9).text(seller.filter(Boolean).join('\n'), 50, top + 15, { width: col });
  const bx = 50 + W / 2 + 10;
  doc.font('b').fontSize(10).text(t.buyer, bx, top);
  const buyer = [order.name, order.address, `${order.zip} ${order.city}${order.state ? `, ${order.state}` : ''}`, order.country, `${t.email}: ${order.email}`];
  doc.font('r').fontSize(9).text(buyer.filter(Boolean).join('\n'), bx, top + 15, { width: col });

  // Таблица позиций
  let y = Math.max(doc.y, top + 95) + 20;
  const cx = [50, 50 + W * 0.55, 50 + W * 0.67, 50 + W * 0.82];
  const head = () => {
    doc.rect(50, y - 4, W, 20).fill('#f1efea');
    doc.fillColor('#000').font('b').fontSize(9)
      .text(t.item, cx[0] + 6, y + 1)
      .text(t.qty, cx[1], y + 1, { width: W * 0.1, align: 'right' })
      .text(t.price, cx[2], y + 1, { width: W * 0.13, align: 'right' })
      .text(t.sum, cx[3], y + 1, { width: W * 0.18 - 6, align: 'right' });
    y += 24;
  };
  head();
  const row = (label, qty, price, sum) => {
    doc.font('r').fontSize(9);
    const h = Math.max(14, doc.heightOfString(label, { width: W * 0.53 - 6 }));
    if (y + h > doc.page.height - 140) { doc.addPage(); y = 50; head(); doc.font('r').fontSize(9); }
    doc.fillColor('#000').text(label, cx[0] + 6, y, { width: W * 0.53 - 6 });
    if (qty !== '') doc.text(String(qty), cx[1], y, { width: W * 0.1, align: 'right' });
    if (price !== '') doc.text(price, cx[2], y, { width: W * 0.13, align: 'right' });
    doc.text(sum, cx[3], y, { width: W * 0.18 - 6, align: 'right' });
    y += h + 6;
    doc.moveTo(50, y - 3).lineTo(50 + W, y - 3).strokeColor('#e6e2da').lineWidth(0.5).stroke();
  };
  for (const i of items) row(i.title, i.qty, m(i.price_cents), m(i.price_cents * i.qty));
  if (order.discount_cents) row(`${t.discount}${order.promo_code ? ` (${order.promo_code})` : ''}`, '', '', `−${m(order.discount_cents)}`);
  row(t.shipping, '', '', m(order.shipping_cents || 0));

  // Итоги
  y += 8;
  const tot = (label, val, bold) => {
    doc.font(bold ? 'b' : 'r').fontSize(bold ? 11 : 9).fillColor('#000')
      .text(label, 50 + W * 0.45, y, { width: W * 0.35, align: 'right' })
      .text(val, cx[3], y, { width: W * 0.18 - 6, align: 'right' });
    y += bold ? 20 : 15;
  };
  if (rate) {
    tot(t.net, m(order.total_cents - vat));
    tot(`${t.vat} ${rate}%`, m(vat));
  }
  tot(t.total, m(order.total_cents), true);
  if (order.gift_cents) tot(`${t.gift} (${order.gift_card_code})`, `−${m(order.gift_cents)}`);

  y += 14;
  doc.font('r').fontSize(9).fillColor('#333');
  doc.text(`${t.paid}: ${fmtDate(order.paid_at || order.created_at, lang)} · ${t.method}: ${order.payment_method === 'stripe' ? (order.gift_cents ? `${t.card} + ${t.gift_card}` : t.card) : order.payment_method === 'gift_card' ? t.gift_card : t.manual}`, 50, y, { width: W });
  if (!rate) doc.text(t.noVat, { width: W });
  if (order.status === 'refunded') doc.font('b').text(t.refunded, { width: W }).font('r');
  doc.fillColor('#888').fontSize(8).text(t.note, 50, doc.page.height - 80, { width: W, align: 'center' });
  doc.end();
}

module.exports = { renderInvoice, hasInvoice, invoiceUrl, checkInvoiceToken };
