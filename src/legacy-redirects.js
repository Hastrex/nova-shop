// 301 со старых адресов Shopify, который раньше работал на этом домене.
const POLICIES = {
  'terms-of-service': '/page/terms', 'refund-policy': '/page/returns', 'privacy-policy': '/page/privacy',
  'shipping-policy': '/page/shipping', 'contact-information': '/page/contacts', 'legal-notice': '/page/contacts',
};
const PAGES = { contact: '/page/contacts', about: '/page/about', 'about-us': '/page/about', faq: '/page/shipping' };
const LOCALES = /^\/(ru|en|lv|lt|et|fi|de|pl|sv|fr|es|it)(?=\/|$)/i;

function target(path) {
  let lang = null;
  const m = path.match(LOCALES);
  if (m) { lang = m[1].toLowerCase(); path = path.slice(m[0].length) || '/'; }
  let to = null;
  let s;
  if (m && path === '/') to = '/';
  else if ((s = path.match(/^\/policies\/([\w-]+)/))) to = POLICIES[s[1]] || '/page/terms';
  else if ((s = path.match(/^\/pages\/([\w-]+)/))) to = PAGES[s[1]] || '/';
  else if (/^\/(products|collections)(\/|$)/.test(path)) to = '/catalog';
  else if (/^\/search\/suggest/.test(path)) to = '/catalog';
  else if (/^\/(customer_authentication|account\/login|account\/register|cdn|apps|blogs)(\/|$)/.test(path)) to = '/';
  else if (m) to = null; // локализованный адрес, которого у нас нет — пусть отдаёт 404
  if (!to) return null;
  const l = lang === 'ru' || lang === 'en' ? lang : null;
  return l ? `${to}${to.includes('?') ? '&' : '?'}lang=${l}` : to;
}

module.exports = (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const to = target(req.path);
  if (!to) return next();
  res.redirect(301, to);
};
module.exports.target = target;
