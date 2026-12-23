// Страны доставки: ISO 3166-1 alpha-2 → название
const COUNTRIES = [
  ['LV', 'Latvija'], ['LT', 'Lietuva'], ['EE', 'Igaunija'], ['FI', 'Somija'], ['PL', 'Polija'], ['DE', 'Vācija'],
  ['AT', 'Austrija'], ['BE', 'Beļģija'], ['BG', 'Bulgārija'], ['HR', 'Horvātija'], ['CY', 'Kipra'], ['CZ', 'Čehija'],
  ['DK', 'Dānija'], ['FR', 'Francija'], ['GR', 'Grieķija'], ['HU', 'Ungārija'], ['IE', 'Īrija'], ['IT', 'Itālija'],
  ['LU', 'Luksemburga'], ['MT', 'Malta'], ['NL', 'Nīderlande'], ['PT', 'Portugāle'], ['RO', 'Rumānija'],
  ['SK', 'Slovākija'], ['SI', 'Slovēnija'], ['ES', 'Spānija'], ['SE', 'Zviedrija'], ['NO', 'Norvēģija'], ['IS', 'Islande'],
  ['CH', 'Šveice'], ['UA', 'Ukraina'], ['MD', 'Moldova'], ['GE', 'Gruzija'],
  ['AM', 'Armēnija'], ['KZ', 'Kazahstāna'], ['RS', 'Serbija'], ['ME', 'Melnkalne'], ['TR', 'Turcija'], ['IL', 'Izraēla'],
  ['AE', 'AAE'], ['US', 'ASV'], ['CA', 'Kanāda'], ['AU', 'Austrālija'], ['NZ', 'Jaunzēlande'], ['JP', 'Japāna'],
];
const NAME = Object.fromEntries(COUNTRIES);
// Для этих стран Printful требует код штата/провинции
const NEED_STATE = ['US', 'CA', 'AU'];

// Страны ЕС: здесь действует обычный тариф доставки из настроек и цена с латвийским НДС
const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];

// Доставка за пределы ЕС по тарифам Printful (Standard, 1 товар, без НДС):
// США 4,69 €, Австралия/НЗ 6,79 €, Япония 6,69 €, Канада 7,99 €, EFTA (NO, CH, IS) 9,29 €, остальной мир 15,59 €.
// free: true — действует общий порог бесплатной доставки из настроек.
const ZONES = {
  US: { cents: 490, free: true },
  AU: { cents: 790, free: false }, NZ: { cents: 790, free: false }, JP: { cents: 790, free: false },
  CA: { cents: 890, free: false },
  NO: { cents: 990, free: false }, CH: { cents: 990, free: false }, IS: { cents: 990, free: false },
};
const WORLD = { cents: 1590, free: false };

/** Тариф доставки для страны. Без страны (корзина до выбора адреса) — тариф ЕС. */
function shippingRule(cc, s) {
  const code = String(cc || '').toUpperCase();
  const base = parseInt(s.shipping_price, 10) || 0;
  const freeFrom = parseInt(s.free_shipping_from, 10) || 0;
  if (!code || EU.includes(code)) return { cents: base, freeFrom, eu: true };
  const z = ZONES[code] || WORLD;
  return { cents: z.cents, freeFrom: z.free ? freeFrom : 0, eu: false };
}

module.exports = { COUNTRIES, NAME, NEED_STATE, EU, shippingRule };
