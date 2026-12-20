const Stripe = require('stripe');

const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;

async function createCheckout({ order, items, baseUrl, lang }) {
  const currency = order.currency.toLowerCase();
  const line_items = items.map((i) => ({
    quantity: i.qty,
    price_data: {
      currency,
      unit_amount: i.price_cents,
      product_data: { name: i.title, ...(i.image && i.image.startsWith('https://') ? { images: [i.image] } : {}) },
    },
  }));
  if (order.shipping_cents > 0) {
    line_items.push({ quantity: 1, price_data: { currency, unit_amount: order.shipping_cents, product_data: { name: lang === 'en' ? 'Shipping' : 'Piegāde' } } });
  }
  let discounts;
  if (order.discount_cents > 0) {
    const coupon = await stripe.coupons.create({ amount_off: order.discount_cents, currency, duration: 'once', name: order.promo_code || 'Discount', max_redemptions: 1 });
    discounts = [{ coupon: coupon.id }];
  }
  return stripe.checkout.sessions.create({
    ...(discounts ? { discounts } : {}),
    mode: 'payment',
    locale: lang === 'en' ? 'en' : 'lv',
    customer_email: order.email,
    line_items,
    client_reference_id: String(order.id),
    metadata: { order_id: String(order.id), order_number: order.number },
    success_url: `${baseUrl}/checkout/success?order=${order.number}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl}/cart?cancelled=1`,
  });
}

module.exports = { stripe, createCheckout };
