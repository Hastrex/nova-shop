/**
 * Простой файл Excel (.xlsx) без внешних пакетов: несколько листов, числа, даты, жирный шрифт.
 * Ячейка: строка, число (целое), { c: центы }, { d: 'ГГГГ-ММ-ДД' } или null; b: true — жирная.
 * Текст пишется как текст, поэтому «=…» из данных покупателя формулой не станет.
 */
const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** ZIP без сжатия: файлы маленькие */
function zip(files) {
  const body = []; const dir = []; let pos = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name); const data = Buffer.from(text, 'utf8');
    const h = Buffer.alloc(26); // общая часть заголовков
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x0800, 2); h.writeUInt16LE(0x21, 8); // версия, UTF-8, дата 01.01.1980
    h.writeUInt32LE(crc32(data), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(n.length, 22);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(pos, 10);
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), h, n, data]);
    dir.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), h, tail, n]));
    body.push(local); pos += local.length;
  }
  const d = Buffer.concat(dir); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(pos, 16);
  return Buffer.concat([...body, d, end]);
}

const esc = (s) => String(s).replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const col = (i) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));

function cell(v, ref) {
  if (v === null || v === undefined || v === '') return '';
  const o = typeof v === 'object' ? v : { v };
  const bold = o.b ? 1 : 0;
  if (o.c !== undefined) return o.c === null ? '' : `<c r="${ref}" s="${2 + bold}"><v>${(o.c / 100).toFixed(2)}</v></c>`;
  if (o.d) return `<c r="${ref}" s="4"><v>${Math.round(Date.parse(`${o.d}T00:00:00Z`) / 86400000) + 25569}</v></c>`;
  if (typeof o.v === 'number') return `<c r="${ref}" s="${bold}"><v>${o.v}</v></c>`;
  return `<c r="${ref}" s="${bold}" t="inlineStr"><is><t xml:space="preserve">${esc(o.v)}</t></is></c>`;
}

/** sheets: [{ name, widths: [..], rows: [[..]] }] → Buffer */
function build(sheets) {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const P = 'http://schemas.openxmlformats.org/package/2006';
  const T = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const xf = (num, font) => `<xf numFmtId="${num}" fontId="${font}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`;
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${T}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${T}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${P}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${X}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">${xf(0, 0)}${xf(0, 1)}${xf(4, 0)}${xf(4, 1)}${xf(14, 0)}</cellXfs></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, `${X}<worksheet xmlns="${M}"><cols>${s.widths.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${s.rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(v, `${col(x)}${y + 1}`)).join('')}</row>`).join('')}</sheetData></worksheet>`]),
  ]);
}

module.exports = { build };
