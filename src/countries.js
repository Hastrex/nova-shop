// Страны доставки: ISO 3166-1 alpha-2 → название
const COUNTRIES = [
  ['LV', 'Latvija'], ['LT', 'Lietuva'], ['EE', 'Igaunija'], ['FI', 'Somija'], ['PL', 'Polija'], ['DE', 'Vācija'],
  ['AT', 'Austrija'], ['BE', 'Beļģija'], ['BG', 'Bulgārija'], ['HR', 'Horvātija'], ['CY', 'Kipra'], ['CZ', 'Čehija'],
  ['DK', 'Dānija'], ['FR', 'Francija'], ['GR', 'Grieķija'], ['HU', 'Ungārija'], ['IE', 'Īrija'], ['IT', 'Itālija'],
  ['LU', 'Luksemburga'], ['MT', 'Malta'], ['NL', 'Nīderlande'], ['PT', 'Portugāle'], ['RO', 'Rumānija'],
  ['SK', 'Slovākija'], ['SI', 'Slovēnija'], ['ES', 'Spānija'], ['SE', 'Zviedrija'], ['NO', 'Norvēģija'], ['IS', 'Islande'],
  ['CH', 'Šveice'], ['GB', 'Lielbritānija'], ['UA', 'Ukraina'], ['MD', 'Moldova'], ['GE', 'Gruzija'],
  ['AM', 'Armēnija'], ['KZ', 'Kazahstāna'], ['RS', 'Serbija'], ['ME', 'Melnkalne'], ['TR', 'Turcija'], ['IL', 'Izraēla'],
  ['AE', 'AAE'], ['US', 'ASV'], ['CA', 'Kanāda'], ['AU', 'Austrālija'], ['NZ', 'Jaunzēlande'], ['JP', 'Japāna'],
];
const NAME = Object.fromEntries(COUNTRIES);
// Для этих стран Printful требует код штата/провинции
const NEED_STATE = ['US', 'CA', 'AU'];

module.exports = { COUNTRIES, NAME, NEED_STATE };
