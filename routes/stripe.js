const express = require('express');
const { stripe } = require('../src/payments');
const { markPaid } = require('../src/dropship');
const { db } = require('../src/db');

const router = express.Router();

router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) return res.status(400).send('Stripe не настроен');
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET);
  } catch (e) {
    return res.status(400).send(`Webhook error: ${e.message}`);
  }
  // completed — оплата картой; async_payment_succeeded — отложенные способы (банковский перевод, SEPA и т.п.)
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const s = event.data.object;
    if (s.payment_status === 'paid' && s.metadata && s.metadata.gift_card_id) {
      await require('../src/giftcards').activate(Number(s.metadata.gift_card_id), s.payment_intent || s.id);
    }
    if (s.payment_status === 'paid' && s.metadata && s.metadata.order_id) {
      await markPaid(Number(s.metadata.order_id), s.payment_intent || s.id);
    }
  }
  // Полный возврат денег через панель Stripe → статус заказа «Возвращён»
  if (event.type === 'charge.refunded') {
    const ch = event.data.object;
    if (ch.refunded && ch.payment_intent) {
      db.prepare("UPDATE orders SET status = 'refunded', updated_at = datetime('now') WHERE payment_ref = ? AND status != 'refunded'").run(String(ch.payment_intent));
    }
  }
  res.json({ received: true });
});

module.exports = router;
