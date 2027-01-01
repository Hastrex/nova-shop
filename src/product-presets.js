/**
 * Готовые карточки для новых товаров Printful. Когда синхронизация впервые добавляет товар с таким адресом,
 * он сразу получает тексты, фото и имя покупателя. Дальше карточка правится в админке.
 */
const { db } = require('./db');

const PRESETS = {
  'kruze-ar-vardu-un-latvju-zimem': {
    personal: 'josta-mug',
    category: 'kruzes',
    photos: 3,
    title_ru: 'Кружка с именем и латышскими знаками',
    description: 'Vārds krūzes vidū, virs tā un zem tā joslas ar latvju zīmēm: Auseklis, Māra, Saule un Jumis. Apdruka ir abās krūzes pusēs. Dāvana vārda dienā, dzimšanas dienā vai kolēģim. Izgatavots speciāli jums pēc pasūtījuma, ražošana 2–5 darba dienas.',
    description_en: 'The name in the middle, with bands of Latvian folk signs above and below it: Auseklis, Māra, Saule and Jumis. Printed on both sides of the mug. A gift for a name day, a birthday or a colleague. Made just for you after you order, produced in 2–5 business days.',
    description_ru: 'Имя в середине кружки, над ним и под ним полосы с латышскими знаками: Аусеклис, Мара, Сауле и Юмис. Рисунок с обеих сторон кружки. Подарок на именины, день рождения или коллеге. Изготовим специально для вас после заказа, производство 2–5 рабочих дней.',
    like: 'kruze-milu-tevi', // та же кружка: состав и безопасность берём из её карточки
  },
};
const SAFETY = ['composition', 'composition_en', 'composition_ru', 'safety_info', 'safety_info_en', 'safety_info_ru'];

function apply(id) {
  const { slug } = db.prepare('SELECT slug FROM products WHERE id = ?').get(id);
  const p = Object.prototype.hasOwnProperty.call(PRESETS, slug) ? PRESETS[slug] : null;
  if (!p) return false;
  const photos = Array.from({ length: p.photos }, (_, i) => `/img/products/${slug}-${i + 1}.jpg`).join('\n');
  db.prepare(`UPDATE products SET personal = ?, photos = ?, title_ru = ?, description = ?, description_en = ?, description_ru = ?,
    category_id = COALESCE((SELECT id FROM categories WHERE slug = ?), category_id) WHERE id = ?`)
    .run(p.personal, photos, p.title_ru, p.description, p.description_en, p.description_ru, p.category, id);
  const same = db.prepare(`SELECT ${SAFETY.join(', ')} FROM products WHERE slug = ?`).get(p.like);
  if (same) db.prepare(`UPDATE products SET ${SAFETY.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...SAFETY.map((c) => same[c]), id);
  return true;
}

module.exports = { PRESETS, apply };
