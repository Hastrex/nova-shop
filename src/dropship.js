const { db, settings } = require('./db');
const { sendMail } = require('./mailer');
const { money, STATUS_LABELS } = require('./util');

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
    try {
      if (supplier && supplier.method === 'webhook' && supplier.webhook_url) {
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
        const text = `Новый заказ ${order.number}\n\nТовары:\n${lines}\n\nДоставка:\n${order.name}\n${order.address}\n${order.zip} ${order.city}, ${order.country}\nТел.: ${order.phone || '—'}\n\nПожалуйста, пришлите трек-номер в ответ на это письмо.`;
        const r = await sendMail({ to: supplier.email, subject: `Заказ ${order.number}`, text });
        status = r.skipped ? 'manual' : 'sent';
        response = r.skipped ? 'SMTP не настроен — письмо не отправлено.' : `Письмо отправлено на ${supplier.email}`;
      }
    } catch (e) {
      status = 'failed';
      response = String(e.message || e);
    }
    db.prepare("UPDATE supplier_orders SET status = ?, response = ?, updated_at = datetime('now') WHERE id = ?").run(status, response, soId);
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
  let text = `Здравствуйте, ${order.name}!\n\nСтатус заказа ${order.number}: ${STATUS_LABELS[order.status] || order.status}.\nСумма: ${money(order.total_cents, order.currency, s.locale)}`;
  if (order.tracking_number) text += `\nТрек-номер: ${order.tracking_number}${order.tracking_url ? ` (${order.tracking_url})` : ''}`;
  text += `\n\nОтследить заказ: ${base}/account\n\n${s.store_name}`;
  try {
    await sendMail({ to: order.email, subject: `${s.store_name}: заказ ${order.number} — ${STATUS_LABELS[order.status]}`, text });
  } catch (e) {
    console.error('Ошибка отправки письма:', e.message);
  }
}

async function markPaid(orderId, paymentRef) {
  const o = db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId);
  if (!o || o.status !== 'pending') return;
  db.prepare("UPDATE orders SET status = 'paid', payment_ref = ?, updated_at = datetime('now') WHERE id = ?").run(paymentRef || null, orderId);
  // списываем остатки
  const items = db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ?').all(orderId);
  const dec = db.prepare('UPDATE products SET stock = MAX(stock - ?, 0) WHERE id = ?');
  for (const i of items) if (i.product_id) dec.run(i.qty, i.product_id);
  await notifyCustomer(orderId);
  if (String(process.env.AUTO_FORWARD ?? 'true') !== 'false') await forwardOrder(orderId);
}

module.exports = { forwardOrder, notifyCustomer, markPaid };
