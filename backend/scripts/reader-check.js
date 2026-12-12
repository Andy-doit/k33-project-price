// Đối soát bộ đọc Excel bằng một đường đọc độc lập (đọc thẳng XML của file gốc):
//   npm run reader:check -- <thư mục>            so với lần đã lưu, báo mất/thêm theo từng sheet
//   npm run reader:check -- <thư mục> --update   lưu kết quả hiện tại làm mốc so sánh
// Thất bại (mã thoát 1) khi: giá đọc ra khác ô gốc; ô số ≥ 10.000 không đọc mà cũng không được báo;
// một sheet mất dòng giá so với mốc. Mốc nằm trong <thư mục>/reader-baseline.json (chỉ số đếm, không có giá).
const fs = require('node:fs');
const path = require('node:path');
const AdmZip = require('adm-zip');
const { XMLParser } = require('fast-xml-parser');
const { ExcelParserStrategy } = require('../dist/modules/parser/strategies/excel-parser.strategy');

const args = process.argv.slice(2);
const update = args.includes('--update');
const root = path.resolve(args.find((a) => !a.startsWith('--')) || path.resolve(__dirname, '../../tn'));
const baselineFile = path.join(root, 'reader-baseline.json');
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', parseTagValue: false, processEntities: true, maxTotalExpansions: 1e9 });
const arr = (x) => (Array.isArray(x) ? x : x !== undefined ? [x] : []);
const text = (t) => String(t?.['#text'] ?? t ?? '');
const MONEY_FROM = 10000;

function sourceCells(buffer) {
  const zip = new AdmZip(buffer);
  const shared = zip.getEntry('xl/sharedStrings.xml')
    ? arr(xml.parse(zip.readAsText('xl/sharedStrings.xml')).sst.si).map((si) => (si.t !== undefined ? text(si.t) : arr(si.r).map((r) => text(r.t)).join('')))
    : [];
  const rels = Object.fromEntries(arr(xml.parse(zip.readAsText('xl/_rels/workbook.xml.rels')).Relationships.Relationship).map((r) => [r['@_Id'], r['@_Target']]));
  const sheets = new Map();
  for (const sheet of arr(xml.parse(zip.readAsText('xl/workbook.xml')).workbook.sheets.sheet)) {
    const body = xml.parse(zip.readAsText('xl/' + rels[sheet['@_r:id']].replace(/^\/?(xl\/)?/, ''))).worksheet?.sheetData?.row;
    const cells = new Map();
    for (const row of arr(body)) {
      for (const c of arr(row.c)) {
        if (c.v === undefined && !c.is) continue;
        const kind = c['@_t'];
        cells.set(c['@_r'], { text: kind === 's' || kind === 'inlineStr' || kind === 'str', value: kind === 's' ? shared[Number(c.v)] : kind === 'inlineStr' ? text(c.is?.t) : text(c.v) });
      }
    }
    sheets.set(sheet['@_name'], cells);
    sheets.set(sheet['@_name'].trim(), cells);
  }
  return sheets;
}

const sameNumber = (cell, rate) => {
  if (!cell.text) return Math.abs(Number(cell.value) - rate) <= Math.max(0.51, Math.abs(rate) * 1e-6);
  const first = String(cell.value).match(/\d+(?:[.,]\d+)*/)?.[0];
  if (!first) return false;
  const grouped = /^\d{1,3}(?:[.,]\d{3})+$/.test(first) && !first.startsWith('0');
  return Math.abs(Number(grouped ? first.replace(/[.,]/g, '') : first.replace(',', '.')) - rate) < 0.011;
};

const files = fs.readdirSync(root, { recursive: true }).map(String).filter((f) => /\.xlsx$/i.test(f)).sort();
const baseline = fs.existsSync(baselineFile) ? JSON.parse(fs.readFileSync(baselineFile, 'utf8')) : null;
const current = {};
const problems = [];
let items = 0;

for (const rel of files) {
  const name = path.basename(rel).normalize('NFC');
  const buffer = fs.readFileSync(path.join(root, rel));
  const parsed = new ExcelParserStrategy().parseWorkbook(buffer, 'CHECK', 'CHECK');
  const sheets = sourceCells(buffer);
  const perSheet = {};
  const used = {};
  for (const item of parsed.items) {
    items += 1;
    perSheet[item.sheetName.trim()] = (perSheet[item.sheetName.trim()] || 0) + 1;
    (used[item.sheetName.trim()] ??= new Set()).add(item.cellAddress);
    const cell = sheets.get(item.sheetName)?.get(item.cellAddress);
    if (!cell || !sameNumber(cell, item.baseRate)) problems.push(`${name} · ${item.sheetName}!${item.cellAddress}: giá đọc ${item.baseRate}, ô gốc "${cell?.value ?? '(không có)'}"`);
  }
  for (const [sheet, usedCells] of Object.entries(used)) {
    const reported = (parsed.unreadCells || []).filter((u) => u.sheetName.trim() === sheet && !u.kind).reduce((sum, u) => sum + u.count, 0);
    let silent = 0;
    for (const [ref, cell] of sheets.get(sheet) ?? []) {
      if (!cell.text && Number(cell.value) >= MONEY_FROM && !usedCells.has(ref)) silent += 1;
    }
    if (silent - reported > Math.max(3, Math.ceil(silent * 0.05))) problems.push(`${name} · ${sheet}: ${silent} ô số lớn không đọc, app chỉ báo ${reported}`);
  }
  current[name] = perSheet;
  const before = baseline?.[name];
  if (before) {
    for (const sheet of new Set([...Object.keys(before), ...Object.keys(perSheet)])) {
      const was = before[sheet] || 0;
      const now = perSheet[sheet] || 0;
      if (now < was) problems.push(`${name} · ${sheet}: mất ${was - now} dòng giá so với mốc (${was} → ${now})`);
      else if (now > was) console.log(`thêm ${now - was} dòng giá: ${name} · ${sheet} (${was} → ${now})`);
    }
  }
}

console.log(`Đã đối chiếu ${files.length} file, ${items} giá với ô gốc.`);
if (update) {
  fs.writeFileSync(baselineFile, JSON.stringify(current, null, 1));
  console.log(`Đã lưu mốc: ${baselineFile}`);
} else if (!baseline) {
  console.log('Chưa có mốc để so (chạy lại với --update).');
}
if (problems.length > 0) {
  console.log(`\n${problems.length} vấn đề:`);
  for (const p of problems.slice(0, 60)) console.log(' - ' + p);
  process.exit(1);
}
console.log('Không có vấn đề.');
