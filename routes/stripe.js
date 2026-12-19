const express = require('express');
const { stripe } = require('../src/payments');
const { markPaid } = require('../src/dropship');

const router = express.Router();

router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) return res.status(400).send('Stripe не настроен');
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET);
  } catch (e) {
    return res.status(400).send(`Webhook error: ${e.message}`);
  }
  if (event.type === 'checkout.session.completed') {
    const s = event.data.object;
    if (s.payment_status === 'paid' && s.metadata && s.metadata.order_id) {
      await markPaid(Number(s.metadata.order_id), s.payment_intent || s.id);
    }
  }
  res.json({ received: true });
});

module.exports = router;
