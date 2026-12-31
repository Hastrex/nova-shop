/**
 * Таблица размеров одежды из каталога Printful.
 * Синхронизация кладёт ответ GET /products/{id}/sizes в products.size_guide (JSON), витрина выводит через view().
 * Берём только замеры самого изделия (product_measure): их можно сравнить с вещью из своего шкафа.
 */
const LABELS = {
  length: ['Garums', 'Length', 'Длина'],
  'body length': ['Garums', 'Length', 'Длина'],
  width: ['Platums', 'Width', 'Ширина'],
  'chest width': ['Platums krūtīs', 'Chest width', 'Ширина в груди'],
  'half chest': ['Platums krūtīs', 'Chest width', 'Ширина в груди'],
  'half chest width': ['Platums krūtīs', 'Chest width', 'Ширина в груди'],
  chest: ['Krūšu apkārtmērs', 'Chest', 'Обхват груди'],
  'sleeve length': ['Piedurknes garums', 'Sleeve length', 'Длина рукава'],
  'sleeve length from center back': ['Piedurkne no muguras vidus', 'Sleeve length from centre back', 'Рукав от середины спины'],
  'waist width': ['Platums viduklī', 'Waist width', 'Ширина в талии'],
  'bottom width': ['Platums apakšā', 'Bottom width', 'Ширина по низу'],
  'shoulder width': ['Plecu platums', 'Shoulder width', 'Ширина плеч'],
};
const LANG_IDX = { lv: 0, en: 1, ru: 2 };

/** Ответ Printful → компактный вид { rows: [{ label, values: { S: '71.1' } }] } или null */
function parse(api) {
  const table = ((api && api.size_tables) || []).find((t) => t.type === 'product_measure' && /^(cm|centimeters?)$/i.test(t.unit || ''));
  if (!table) return null;
  const rows = (table.measurements || []).map((m) => {
    const values = {};
    for (const v of m.values || []) {
      const val = v.value != null && v.value !== '' ? String(v.value) : v.min_value != null && v.max_value != null ? `${v.min_value}–${v.max_value}` : '';
      if (v.size && val) values[v.size] = val;
    }
    return { label: String(m.type_label || '').trim(), values };
  }).filter((r) => r.label && Object.keys(r.values).length);
  return rows.length ? { rows } : null;
}

/** Таблица для страницы: только размеры, которые есть в продаже. null — показывать нечего. */
function view(json, sizes, lang) {
  let g;
  try { g = JSON.parse(json || 'null'); } catch { return null; }
  if (!g || !Array.isArray(g.rows)) return null;
  const shown = sizes.filter((s) => g.rows.every((r) => r.values[s]));
  if (shown.length < 2) return null;
  // В каталоге перевод из дюймов (68.58): округляем до половины сантиметра
  const num = (v) => { const r = v.replace(/\d+(\.\d+)?/g, (n) => String(Math.round(Number(n) * 2) / 2)); return lang === 'en' ? r : r.replace(/\./g, ','); };
  return {
    heads: g.rows.map((r) => (LABELS[r.label.toLowerCase()] || [r.label, r.label, r.label])[LANG_IDX[lang] || 0]),
    rows: shown.map((s) => ({ size: s, cells: g.rows.map((r) => num(r.values[s])) })),
  };
}

module.exports = { parse, view };
