const Stripe = require('stripe');

const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;

async function createCheckout({ order, items, baseUrl, lang }) {
  const currency = order.currency.toLowerCase();
  const line_items = items.map((i) => ({
    quantity: i.qty,
    price_data: {
      currency,
      unit_amount: i.price_cents,
      product_data: { name: i.title.length > 240 ? `${i.title.slice(0, 239)}…` : i.title, ...(i.image && i.image.startsWith('https://') ? { images: [i.image] } : {}) },
    },
  }));
  if (order.shipping_cents > 0) {
    line_items.push({ quantity: 1, price_data: { currency, unit_amount: order.shipping_cents, product_data: { name: lang === 'en' ? 'Shipping' : lang === 'ru' ? 'Доставка' : 'Piegāde' } } });
  }
  let discounts;
  // Скидка по промокоду и оплата подарочным сертификатом уменьшают сумму к оплате картой
  const off = (order.discount_cents || 0) + (order.gift_cents || 0);
  if (off > 0) {
    const name = [order.discount_cents > 0 && (order.promo_code || 'Discount'), order.gift_cents > 0 && (lang === 'en' ? `Gift card ${order.gift_card_code}` : `Dāvanu karte ${order.gift_card_code}`)].filter(Boolean).join(' + ');
    const coupon = await stripe.coupons.create({ amount_off: off, currency, duration: 'once', name: name.slice(0, 40), max_redemptions: 1 });
    discounts = [{ coupon: coupon.id }];
  }
  return stripe.checkout.sessions.create({
    ...(discounts ? { discounts } : {}),
    mode: 'payment',
    locale: ['en', 'ru'].includes(lang) ? lang : 'lv',
    // Сессия живёт 2 часа: к напоминанию (через 3 ч) старая ссылка уже недействительна — двойной оплаты не будет
    expires_at: Math.floor(Date.now() / 1000) + 2 * 3600,
    customer_email: order.email,
    line_items,
    client_reference_id: String(order.id),
    metadata: { order_id: String(order.id), order_number: order.number },
    success_url: `${baseUrl}/checkout/success?order=${order.number}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl}/cart?cancelled=1`,
  });
}

// Покупка подарочного сертификата: одна позиция без доставки
async function createGiftCheckout({ card, baseUrl, lang }) {
  return stripe.checkout.sessions.create({
    mode: 'payment',
    locale: ['en', 'ru'].includes(lang) ? lang : 'lv',
    customer_email: card.buyer_email,
    line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: card.amount_cents, product_data: { name: lang === 'en' ? 'Topbaltic gift card' : 'Topbaltic dāvanu karte' } } }],
    metadata: { gift_card_id: String(card.id) },
    success_url: `${baseUrl}/gift-card/success?gc=${card.id}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl}/gift-card?cancelled=1`,
  });
}

module.exports = { stripe, createCheckout, createGiftCheckout };
