const { db, settings } = require('./db');
const { sendMail, shopInbox } = require('./mailer');
const { money, STATUS_LABELS } = require('./util');
const i18n = require('./i18n');
const printful = require('./printful');
const { chargedCents } = require('./profit');

/**
 * Передаёт оплаченный заказ поставщикам.
 * Позиции группируются по поставщику, для каждого создаётся supplier_order
 * и отправляется выбранным способом: webhook (API), email или вручную.
 */
async function forwardOrder(orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return;
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
  const groups = new Map();
  for (const it of items) {
    const key = it.supplier_id || 0;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }

  for (const [supplierId, list] of groups) {
    const exists = db.prepare('SELECT id FROM supplier_orders WHERE order_id = ? AND supplier_id IS ?').get(orderId, supplierId || null);
    if (exists) continue; // защита от повторной отправки
    const supplier = supplierId ? db.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplierId) : null;
    const info = db.prepare('INSERT INTO supplier_orders(order_id, supplier_id, status) VALUES(?, ?, ?)').run(orderId, supplierId || null, 'queued');
    const soId = info.lastInsertRowid;

    const payload = {
      reference: order.number,
      shipping: {
        name: order.name, phone: order.phone, email: order.email,
        address: order.address, city: order.city, zip: order.zip, country: order.country,
      },
      items: list.map((i) => ({ sku: i.supplier_sku, title: i.title, quantity: i.qty })),
    };

    let status = 'manual';
    let response = 'Поставщик не настроен для автоматической отправки — оформите заказ вручную.';
    let externalId = null;
    let charged = null;
    try {
      if (supplier && supplier.method === 'printful') {
        if (!printful.enabled()) {
          response = 'PRINTFUL_API_KEY не задан — заказ не передан в Printful.';
        } else {
          const r = await printful.createOrder(order, list);
          externalId = String(r.id);
          charged = chargedCents(r.costs, order.currency);
          status = 'sent';
          response = `Printful заказ #${r.id}, статус: ${r.status}${r.status === 'draft' ? ' (черновик — подтвердите, чтобы запустить производство)' : ''}${r.costs ? `, к оплате Printful: ${r.costs.total} ${r.costs.currency || ''}` : ''}`;
        }
      } else if (supplier && supplier.method === 'webhook' && supplier.webhook_url) {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 15000);
        const r = await fetch(supplier.webhook_url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(supplier.api_key ? { Authorization: `Bearer ${supplier.api_key}` } : {}),
          },
          body: JSON.stringify(payload),
          signal: ctrl.signal,
        });
        clearTimeout(t);
        const body = (await r.text()).slice(0, 2000);
        status = r.ok ? 'sent' : 'failed';
        response = `HTTP ${r.status}: ${body}`;
      } else if (supplier && supplier.method === 'email' && supplier.email) {
        const lines = list.map((i) => `• ${i.supplier_sku || '—'} — ${i.title} × ${i.qty}`).join('\n');
        const text = `Jauns pasūtījums / New order ${order.number}\n\nPreces / Items:\n${lines}\n\nPiegāde / Ship to:\n${order.name}\n${order.address}\n${order.zip} ${order.city}, ${order.country}${order.country_code ? ` (${order.country_code})` : ''}\nTālr. / Phone: ${order.phone || '—'}\n\nLūdzu, atbildot uz šo e-pastu, atsūtiet izsekošanas numuru.\nPlease reply with the tracking number.`;
        const r = await sendMail({ to: supplier.email, subject: `Pasūtījums / Order ${order.number}`, text });
        status = r.skipped ? 'manual' : 'sent';
        response = r.skipped ? 'SMTP не настроен — письмо не отправлено.' : `Письмо отправлено на ${supplier.email}`;
      }
    } catch (e) {
      status = 'failed';
      response = String(e.message || e);
    }
    db.prepare("UPDATE supplier_orders SET status = ?, response = ?, external_id = ?, charged_cents = ?, updated_at = datetime('now') WHERE id = ?").run(status, response, externalId, charged, soId);
  }

  if (order.status === 'paid') {
    db.prepare("UPDATE orders SET status = 'processing', updated_at = datetime('now') WHERE id = ?").run(orderId);
  }
}

async function notifyCustomer(orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return;
  const s = settings();
  const base = process.env.BASE_URL || '';
  const lang = ['en', 'ru'].includes(order.lang) ? order.lang : 'lv';
  const t = i18n.translator(lang);
  const st = i18n.STATUS[lang][order.status] || order.status;
  const m = (c) => money(c, order.currency, lang === 'en' ? 'en-IE' : s.locale);
  // В подтверждении показываем состав заказа: по нему покупатель заметит ошибку в имени или размере
  const confirms = order.status === 'paid' || (order.status === 'pending' && order.payment_method === 'manual');
  const own = db.prepare('SELECT COUNT(*) n, COUNT(personal) own FROM order_items WHERE order_id = ?').get(orderId);
  let list = '';
  if (confirms) {
    list = db.prepare('SELECT title, qty, price_cents FROM order_items WHERE order_id = ? ORDER BY id').all(orderId).map((i) => `\n• ${i.title} × ${i.qty}: ${m(i.price_cents * i.qty)}`).join('');
    list = `\n${t('Preces')}:${list}\n${t('Piegāde')}: ${order.shipping_cents ? m(order.shipping_cents) : t('Bez maksas')}${order.discount_cents ? `\n${t('Atlaide')}: −${m(order.discount_cents)}` : ''}`;
  }
  let text = `${t('Labdien')}, ${order.name}!\n\n${t('Pasūtījuma statuss')} ${order.number}: ${st}.${list}\n${t('Summa')}: ${m(order.total_cents)}`;
  if (order.vat_rate) text += ` (${t('t.sk. PVN')} ${order.vat_rate}%: ${money(Math.round((order.total_cents * order.vat_rate) / (100 + order.vat_rate)), order.currency, lang === 'en' ? 'en-IE' : s.locale)})`;
  if (order.tracking_number) text += `\n${t('Izsekošanas numurs')}: ${order.tracking_number}${order.tracking_url ? ` (${order.tracking_url})` : ''}`;
  if (order.status === 'pending' && order.payment_method === 'manual') text += `\n\n${t('Mēs sazināsimies ar jums, lai apstiprinātu un apmaksātu pasūtījumu.')}`;
  if (confirms && own.own) text += `\n\n${t('Pārbaudiet vārdu vai tekstu uz preces. Ja tajā ir kļūda, atbildiet uz šo e-pastu uzreiz, jo drīz sāksim ražošanu.')}`;
  if (order.status === 'paid' && own.own) text += `\n\n${t('Precēm ar jūsu tekstu 14 dienu atteikuma tiesības neattiecas. Ja prece ir bojāta vai tekstā ir mūsu kļūda, nomainīsim to vai atmaksāsim naudu.')}`;
  if (order.status === 'paid' && own.own < own.n) text += `\n\n${own.own ? `${t('Pārējām precēm:')} ` : ''}${t('Jums ir tiesības atteikties no pirkuma 14 dienu laikā no preces saņemšanas dienas, nenorādot iemeslu.')} ${t('Atteikties no līguma šeit')}: ${base}/withdraw?order=${encodeURIComponent(order.number)}&lang=${lang}`;
  if (require('./invoice').hasInvoice(order)) text += `\n\n${t('Rēķins (PDF)')}: ${require('./invoice').invoiceUrl(order.number)}${lang === 'en' ? '&lang=en' : ''}`;
  // Условия + информация об отказе + форма — PDF к подтверждению заказа и к письму об оплате (CRD 8(7))
  let attachments;
  if (order.status === 'paid' || (order.status === 'pending' && order.payment_method === 'manual')) {
    try {
      const items = db.prepare('SELECT title, qty, price_cents FROM order_items WHERE order_id = ?').all(orderId);
      const content = await require('./legal-pdf').legalPdfBuffer({ lang, order, items });
      attachments = [{ filename: `${lang === 'en' ? 'terms' : 'noteikumi'}-${order.number}.pdf`, content, contentType: 'application/pdf' }];
      text += `\n\n${t('Pielikumā: pārdošanas noteikumi, informācija par atteikuma tiesībām un atteikuma veidlapa (PDF).')}`;
    } catch (e) {
      console.error('PDF условий не создан:', e.message);
    }
  }
  text += `\n\n${t('Sekot pasūtījumam')}: ${require('./marketing').trackUrl(order)}\n\n${t('Ar cieņu')},\n${s.store_name}`;
  try {
    await sendMail({ to: order.email, subject: `${s.store_name}: ${t('pasūtījums')} ${order.number} — ${st}`, text, attachments });
  } catch (e) {
    console.error('Ошибка отправки письма:', e.message);
  }
}

// Письмо магазину о новом заказе (ручном — сразу, Stripe — после оплаты)
async function notifyShop(orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return;
  const s = settings();
  const to = shopInbox(s);
  if (!to) return;
  const items = db.prepare('SELECT title, qty, price_cents FROM order_items WHERE order_id = ?').all(orderId);
  const m = (c) => money(c, order.currency, s.locale);
  const head = order.status === 'paid' ? 'ОПЛАЧЕН' : 'новый, оплата вручную — свяжитесь с покупателем';
  const text = [
    `Заказ ${order.number}: ${head}`,
    '',
    ...items.map((i) => `• ${i.title} × ${i.qty} — ${m(i.price_cents * i.qty)}`),
    `Доставка: ${m(order.shipping_cents)}${order.discount_cents ? `, скидка −${m(order.discount_cents)}` : ''}`,
    `Итого: ${m(order.total_cents)}`,
    '',
    `Покупатель: ${order.name}, ${order.email}${order.phone ? `, ${order.phone}` : ''}`,
    `Адрес: ${order.address}, ${order.zip} ${order.city}${order.state ? `, ${order.state}` : ''}, ${order.country}`,
    '',
    `Открыть в админке: ${process.env.BASE_URL || ''}/admin/orders/${order.id}`,
  ].join('\n');
  try {
    await sendMail({ to, replyTo: order.email, subject: `${s.store_name}: заказ ${order.number} — ${m(order.total_cents)}`, text });
  } catch (e) {
    console.error('Ошибка письма магазину о заказе:', e.message);
  }
}

async function markPaid(orderId, paymentRef) {
  const o = db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId);
  if (!o || o.status !== 'pending') return;
  db.prepare("UPDATE orders SET status = 'paid', payment_ref = ?, paid_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(paymentRef || null, orderId);
  const po = db.prepare('SELECT promo_code FROM orders WHERE id = ?').get(orderId);
  if (po && po.promo_code) require('./promo').markUsed(po.promo_code);
  require('./giftcards').redeem(db.prepare('SELECT id, gift_card_code, gift_cents FROM orders WHERE id = ?').get(orderId));
  // списываем остатки
  const items = db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ?').all(orderId);
  const dec = db.prepare('UPDATE products SET stock = MAX(stock - ?, 0) WHERE id = ?');
  for (const i of items) if (i.product_id) dec.run(i.qty, i.product_id);
  await notifyCustomer(orderId);
  if (paymentRef !== 'manual') await notifyShop(orderId); // ручную отметку делает сам админ — письмо ему не нужно
  if (String(process.env.AUTO_FORWARD ?? 'true') !== 'false') await forwardOrder(orderId);
}

/**
 * Подтянуть статус и трек-номер из Printful для supplier_order.
 * Источник правды — API Printful, а не тело webhook.
 */
async function syncPrintful(soId) {
  const so = db.prepare('SELECT * FROM supplier_orders WHERE id = ?').get(soId);
  if (!so || !so.external_id) return null;
  const po = await printful.getOrder(so.external_id);
  const shipments = (po && po.shipments) || [];
  const shipped = shipments.find((x) => x.tracking_number);
  let st = so.status;
  if (shipped) st = 'shipped';
  else if (['failed', 'canceled', 'onhold'].includes(po.status)) st = 'failed';
  else if (['pending', 'inprocess', 'partial', 'fulfilled'].includes(po.status)) st = 'sent';
  db.prepare("UPDATE supplier_orders SET status = ?, tracking_number = ?, tracking_url = ?, response = ?, charged_cents = COALESCE(?, charged_cents), updated_at = datetime('now') WHERE id = ?")
    .run(st, shipped ? shipped.tracking_number : so.tracking_number, shipped ? shipped.tracking_url : so.tracking_url,
      `Printful заказ #${po.id}, статус: ${po.status}${shipped ? `, отправлен (${shipped.carrier || ''} ${shipped.tracking_number})` : ''}`,
      chargedCents(po.costs, settings().currency), so.id);

  if (shipped) {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(so.order_id);
    if (order && !['shipped', 'delivered', 'cancelled', 'refunded'].includes(order.status)) {
      db.prepare("UPDATE orders SET status = 'shipped', tracking_number = COALESCE(tracking_number, ?), tracking_url = COALESCE(tracking_url, ?), updated_at = datetime('now') WHERE id = ?")
        .run(shipped.tracking_number, shipped.tracking_url || null, order.id);
      await notifyCustomer(order.id);
    }
  }
  return po;
}

module.exports = { forwardOrder, notifyCustomer, notifyShop, markPaid, syncPrintful };
