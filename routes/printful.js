const crypto = require('crypto');
const express = require('express');
const { db } = require('../src/db');
const printful = require('../src/printful');
const { syncPrintful } = require('../src/dropship');

const router = express.Router();

function tokenOk(t) {
  const a = Buffer.from(String(t || ''));
  const b = Buffer.from(printful.webhookToken());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Printful присылает события сюда. Содержимое не принимаем на веру:
// по номеру заказа заново запрашиваем его состояние через API Printful.
router.post('/webhook', express.json({ limit: '1mb' }), async (req, res) => {
  if (!tokenOk(req.query.token)) return res.status(403).send('forbidden');
  res.json({ ok: true });
  try {
    const type = String((req.body && req.body.type) || '');
    if (type.startsWith('product_')) { printful.syncSoon(`webhook ${type}`); return; }
    const o = (req.body && req.body.data && req.body.data.order) || {};
    let so = null;
    if (o.id) so = db.prepare('SELECT id FROM supplier_orders WHERE external_id = ?').get(String(o.id));
    if (!so && o.external_id) {
      so = db.prepare(`SELECT so.id FROM supplier_orders so JOIN orders ord ON ord.id = so.order_id JOIN suppliers s ON s.id = so.supplier_id
        WHERE s.method = 'printful' AND REPLACE(ord.number, '-', '') = REPLACE(?, '-', '')`).get(String(o.external_id));
    }
    if (so) await syncPrintful(so.id);
  } catch (e) {
    console.error('Printful webhook:', e.message);
  }
});

module.exports = router;
