/**
 * Расходы, которых нет в заказах: сервер, реклама, программы. Вписывает владелец на странице /admin/report.
 * Сумму прошлого месяца не меняем: новая цена — это новая запись, а старая закрывается месяцем to_month.
 */
const { db } = require('./db');
const { toCents } = require('./util');
const { unitProfit } = require('./profit');

const isMonth = (m) => /^20\d\d-(0[1-9]|1[0-2])$/.test(m);
/** Расходы месяца: ежемесячные, которые в нём действуют, и разовые этого месяца */
const list = (month) => db.prepare(`SELECT * FROM fixed_costs WHERE (kind = 'month' AND from_month <= ? AND (to_month IS NULL OR to_month >= ?)) OR (kind = 'once' AND from_month = ?) ORDER BY kind, cents DESC, id`).all(month, month, month);

/** Возвращает текст ошибки или null */
function add(body) {
  const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const cents = toCents(body.sum);
  if (!name) return 'Напишите, за что платите';
  if (!/^\s*\d+([.,]\d{1,2})?\s*$/.test(String(body.sum || '')) || cents <= 0 || cents > 10000000) return 'Сумму напишите цифрами, например 7,50';
  if (!isMonth(String(body.month || ''))) return 'Выберите месяц';
  db.prepare('INSERT INTO fixed_costs(name, cents, kind, from_month) VALUES(?, ?, ?, ?)').run(name, cents, body.kind === 'once' ? 'once' : 'month', body.month);
  return null;
}
const stop = (id, month) => isMonth(month) && db.prepare("UPDATE fixed_costs SET to_month = ? WHERE id = ? AND kind = 'month' AND from_month <= ?").run(month, id, month).changes > 0;
const remove = (id) => db.prepare('DELETE FROM fixed_costs WHERE id = ?').run(id).changes > 0;

/** Сколько кружек в месяц покрывает ежемесячные расходы; null — расходов нет */
function breakEven(rows) {
  const monthly = rows.filter((c) => c.kind === 'month').reduce((a, c) => a + c.cents, 0);
  if (!monthly) return null;
  // Берём кружку с самой маленькой прибылью: оценка осторожная
  const mugs = db.prepare("SELECT p.*, s.method FROM products p JOIN suppliers s ON s.id = p.supplier_id WHERE p.active = 1 AND p.parent_id IS NULL AND p.slug LIKE 'kruze-%' AND p.cost_cents > 0").all()
    .map((p) => ({ price: p.price_cents, profit: unitProfit(p, p.method) })).sort((a, b) => a.profit - b.profit);
  if (!mugs.length || mugs[0].profit <= 0) return { monthly, mugs: null };
  return { monthly, ...mugs[0], mugs: Math.ceil(monthly / mugs[0].profit) };
}

module.exports = { list, add, stop, remove, breakEven };
