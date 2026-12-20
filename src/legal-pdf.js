/**
 * PDF «на длительном носителе» (Directive 2011/83/EU, art. 8(7)): подтверждение заказа,
 * пārdošanas noteikumi, информация об атteikuma tiesības и образец формы отказа.
 * Текст берётся из тех же шаблонов, что и страницы сайта (views/legal/*.ejs), —
 * простой HTML (h2, p, div.panel, br, a, b) превращается в абзацы PDF.
 */
const path = require('path');
const ejs = require('ejs');
const PDFDocument = require('pdfkit');
const { settings } = require('./db');
const { money } = require('./util');

const FONT = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans.ttf');
const FONT_B = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans-Bold.ttf');
const VIEWS = path.join(__dirname, '..', 'views', 'legal');

const L = {
  lv: {
    title: 'Pasūtījuma apstiprinājums un līguma noteikumi', order: 'Pasūtījums', date: 'Datums', items: 'Preces',
    shipping: 'Piegāde', discount: 'Atlaide', total: 'Kopā', vat: 't.sk. PVN', seller: 'Pārdevējs',
    terms: 'Pārdošanas noteikumi', returns: 'Atteikuma tiesības un atgriešana', generic: 'Pārdošanas noteikumi un atteikuma tiesības',
    note: 'Šis dokuments ir nosūtīts kā pielikums pasūtījuma e-pastam, lai jūs to varētu saglabāt. Versija:',
  },
  en: {
    title: 'Order confirmation and terms of contract', order: 'Order', date: 'Date', items: 'Items',
    shipping: 'Shipping', discount: 'Discount', total: 'Total', vat: 'incl. VAT', seller: 'Seller',
    terms: 'Terms of sale', returns: 'Right of withdrawal and returns', generic: 'Terms of sale and right of withdrawal',
    note: 'This document is attached to your order email so that you can keep it. Version:',
  },
};

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
const decode = (x) => x.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, k) => ENT[k]);

/** HTML из шаблона → блоки [{type:'h'|'p', text, boxed}] */
function htmlToBlocks(html, base) {
  const blocks = [];
  let boxed = false;
  const re = /<div class="panel"[^>]*>|<\/div>|<h2>([\s\S]*?)<\/h2>|<p>([\s\S]*?)<\/p>/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[0].startsWith('<div')) { boxed = true; continue; }
    if (m[0] === '</div>') { boxed = false; continue; }
    const raw = m[1] !== undefined ? m[1] : m[2];
    let text = raw
      .replace(/<br\s*\/?>/g, '\n')
      .replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (_, href, label) => {
        const l = label.replace(/<[^>]+>/g, '').trim();
        if (href.startsWith('mailto:') || href.startsWith('tel:')) return l;
        const url = href.startsWith('/') ? base + href : href;
        return url && l !== url ? `${l} (${url})` : l;
      })
      .replace(/<[^>]+>/g, '')
      .replace(/[ \t]*\n[ \t]*/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .trim();
    text = decode(text);
    if (text) blocks.push({ type: m[1] !== undefined ? 'h' : 'p', text, boxed });
  }
  return blocks;
}

async function legalBlocks(slug, lang, s) {
  const html = await ejs.renderFile(path.join(VIEWS, `${slug}.ejs`), {
    lang, s, stripeOn: !!process.env.STRIPE_SECRET_KEY, fmt: (c) => money(c, s.currency, s.locale),
  });
  return htmlToBlocks(html, process.env.BASE_URL || '');
}

/**
 * Пишет PDF в поток out. order/items — необязательно (без них — просто условия для скачивания).
 */
async function renderLegalPdf({ lang = 'lv', order = null, items = [] } = {}, out) {
  lang = lang === 'en' ? 'en' : 'lv';
  const t = L[lang];
  const s = settings();
  const [terms, returns] = await Promise.all([legalBlocks('terms', lang, s), legalBlocks('returns', lang, s)]);
  const m = (c) => money(c, (order && order.currency) || s.currency, lang === 'en' ? 'en-IE' : s.locale);

  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `${s.store_name} — ${order ? t.title : t.generic}`, Author: s.store_name } });
  doc.registerFont('r', FONT);
  doc.registerFont('b', FONT_B);
  doc.pipe(out);
  const W = doc.page.width - 100;

  doc.font('b').fontSize(18).text(s.store_name || 'Shop');
  doc.moveDown(0.2).font('b').fontSize(13).text(order ? t.title : t.generic);
  doc.moveDown(0.3).font('r').fontSize(9).fillColor('#555').text(`${t.seller}: ${s.company_info}${s.support_email ? ', ' + s.support_email : ''}`);
  doc.fillColor('#000');

  if (order) {
    doc.moveDown(0.8).font('b').fontSize(11).text(`${t.order} ${order.number}`);
    doc.font('r').fontSize(9).text(`${t.date}: ${String(order.created_at || '').slice(0, 16)} UTC`);
    doc.moveDown(0.4);
    for (const i of items) doc.text(`• ${i.title} × ${i.qty} — ${m(i.price_cents * i.qty)}`, { width: W });
    doc.text(`${t.shipping}: ${m(order.shipping_cents || 0)}`);
    if (order.discount_cents) doc.text(`${t.discount}: −${m(order.discount_cents)}`);
    let tot = `${t.total}: ${m(order.total_cents)}`;
    if (order.vat_rate) tot += ` (${t.vat} ${order.vat_rate}%: ${m(Math.round((order.total_cents * order.vat_rate) / (100 + order.vat_rate)))})`;
    doc.font('b').text(tot);
  }

  const section = (title, blocks) => {
    doc.moveDown(1.2).font('b').fontSize(14).fillColor('#000').text(title, 50, doc.y, { width: W });
    doc.moveTo(50, doc.y + 3).lineTo(50 + W, doc.y + 3).strokeColor('#b08d57').lineWidth(1).stroke();
    doc.moveDown(0.5);
    for (const b of blocks) {
      if (b.type === 'h') { doc.moveDown(0.5).font('b').fontSize(11).text(b.text, 50, doc.y, { width: W }); doc.moveDown(0.2); continue; }
      doc.font('r').fontSize(9.5).text(b.text, b.boxed ? 62 : 50, doc.y, { width: b.boxed ? W - 24 : W, lineGap: 1.5 });
      doc.moveDown(0.4);
    }
  };
  section(t.terms, terms);
  section(t.returns, returns);

  doc.moveDown(1.5).font('r').fontSize(8).fillColor('#777').text(`${t.note} ${new Date().toISOString().slice(0, 10)}`, 50, doc.y, { width: W });
  doc.end();
}

/** То же в Buffer — для вложения в письмо */
function legalPdfBuffer(opts) {
  const { PassThrough } = require('stream');
  return new Promise((resolve, reject) => {
    const pt = new PassThrough();
    const chunks = [];
    pt.on('data', (c) => chunks.push(c));
    pt.on('end', () => resolve(Buffer.concat(chunks)));
    pt.on('error', reject);
    renderLegalPdf(opts, pt).catch(reject);
  });
}

module.exports = { renderLegalPdf, legalPdfBuffer, htmlToBlocks };
