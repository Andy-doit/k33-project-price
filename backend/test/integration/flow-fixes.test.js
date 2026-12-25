// Ngày hiệu lực chỉ tự nhận từ sheet cước; duyệt hàng loạt không duyệt lặng lẽ khoản thiếu dữ liệu.
// Chạy trên bản build (dist), SQLite tạm, không gọi mạng ngoài.
const { test, before, after } = require('node:test');
const { needsRealFiles, HAS_REAL_FILES, SKIP_REASON } = require('../support/real-files');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
require('tsconfig-paths').register({ baseUrl: path.join(root, 'dist'), paths: {
  '@domain/*': ['domain/*'], '@modules/*': ['modules/*'], '@infrastructure/*': ['infrastructure/*'],
} });
require('reflect-metadata');
const dist = (p) => require(path.join(root, 'dist', p));
const { PrismaService } = dist('infrastructure/prisma/prisma.service');
const { CandidateService } = dist('modules/candidate/candidate.service');
const { ExcelParserStrategy } = dist('modules/parser/strategies/excel-parser.strategy');

let temp, prisma, service;
before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-bulk-'));
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  assert(!schema.includes('k33_pricing.db'), 'phải trỏ sang database tạm trước khi db push');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').split(path.sep).join('/')}` } } });
  await prisma.$connect();
  service = new CandidateService(prisma);
});
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

const parse = (prefix) => {
  const tn = path.resolve(root, '../tn');
  const file = fs.readdirSync(tn).find((n) => n.startsWith(prefix) && n.endsWith('.xlsx') && !n.includes('CHUYENTUYEN'));
  return new ExcelParserStrategy().parseWorkbook(fs.readFileSync(path.join(tn, file)), prefix, prefix);
};

test('ngày ở sheet vùng xa không được tự nhận làm ngày hiệu lực bảng giá', needsRealFiles, () => {
  const result = parse('PARCEL');
  assert.notEqual(result.effectiveFromHint, '2025-06-01');
  assert.equal(result.effectiveFromHint, undefined);
  assert.match(result.effectiveNote, /June 1, 2025/);
});

test('các sheet cước ghi khác ngày nhau thì không tự chọn, nêu đủ để người nhập quyết', needsRealFiles, () => {
  const result = parse('SPT');
  assert.equal(result.effectiveFromHint, undefined);
  for (const date of ['12/10', '19/10', '07/09/2026']) assert(result.effectiveNote.includes(date), date);
});

test('một ngày duy nhất ghi trên sheet cước vẫn được tự nhận', () => {
  const AdmZip = require('adm-zip');
  const z = new AdmZip();
  const text = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
  z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="AIR US" r:id="rId1"/></sheets></workbook>'));
  z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>
    <row r="1">${text('A1', 'GIÁ ÁP DỤNG TỪ NGÀY 05/03/2026')}</row>
    <row r="2">${text('A2', 'Weight')}${text('B2', 'USA')}</row>
    <row r="3"><c r="A3"><v>1</v></c><c r="B3"><v>200000</v></c></row>
    <row r="4"><c r="A4"><v>2</v></c><c r="B4"><v>300000</v></c></row></sheetData></worksheet>`));
  const result = new ExcelParserStrategy().parseWorkbook(z.toBuffer(), 'P', 'P');
  assert(result.items.length > 0);
  assert.equal(result.effectiveFromHint, '2026-03-05');
});

test('ô giá gõ dạng chữ "400.000" (shared string) đọc thành 400.000 đ, không thành 400', () => {
  const AdmZip = require('adm-zip');
  const z = new AdmZip();
  const shared = ['Weight', 'USA', '400.000', '12.500'];
  z.addFile('xl/sharedStrings.xml', Buffer.from(`<sst>${shared.map((v) => `<si><t>${v}</t></si>`).join('')}</sst>`));
  z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="AIR US" r:id="rId1"/></sheets></workbook>'));
  const s = (ref, i) => `<c r="${ref}" t="s"><v>${i}</v></c>`;
  z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>
    <row r="1">${s('A1', 0)}${s('B1', 1)}</row>
    <row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>200000</v></c></row>
    <row r="3"><c r="A3"><v>2</v></c><c r="B3"><v>300000</v></c></row>
    <row r="4"><c r="A4"><v>3</v></c>${s('B4', 2)}</row>
    <row r="5"><c r="A5"><v>0.5</v></c>${s('B5', 3)}</row></sheetData></worksheet>`));
  const result = new ExcelParserStrategy().parseWorkbook(z.toBuffer(), 'P', 'P');
  const rate = (w) => result.items.find((i) => i.weightFrom === w)?.baseRate;
  assert.equal(rate(3), 400000);
  assert.equal(rate(0.5), 12500);
});

test('ô giá lỗi công thức (#REF!) giữa bảng giá được báo là ô chưa đọc, không mất im lặng', () => {
  const AdmZip = require('adm-zip');
  const z = new AdmZip();
  const text = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
  z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="AIR UK" r:id="rId1"/></sheets></workbook>'));
  z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>
    <row r="1">${text('A1', 'Weight')}${text('B1', 'UK')}</row>
    <row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>250000</v></c></row>
    <row r="3"><c r="A3"><v>2</v></c><c r="B3" t="e"><f>B2*#REF!</f><v>#REF!</v></c></row>
    <row r="4"><c r="A4"><v>3</v></c><c r="B4"><v>420000</v></c></row>
    <row r="5"><c r="A5"><v>4</v></c><c r="B5"><v>500000</v></c></row></sheetData></worksheet>`));
  const result = new ExcelParserStrategy().parseWorkbook(z.toBuffer(), 'P', 'P');
  assert.equal(result.items.length, 3);
  const cells = result.unreadCells.flatMap((u) => u.sample.map((c) => c.cellAddress));
  assert(cells.includes('B3'), 'ô #REF! phải nằm trong danh sách ô chưa đọc');
});

test('bảng "TÊN MẶT HÀNG | ĐƠN GIÁ PHỤ THU" là phụ thu chờ duyệt, không phải giá cước', () => {
  const AdmZip = require('adm-zip');
  const z = new AdmZip();
  const text = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
  z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="PHỤ THU" r:id="rId1"/></sheets></workbook>'));
  z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>
    <row r="1">${text('B1', 'TÊN MẶT HÀNG')}${text('C1', 'ĐƠN GIÁ PHỤ THU')}${text('D1', 'NOTE')}</row>
    <row r="2"><c r="A2"><v>1</v></c>${text('B2', 'Hàng sách')}${text('C2', '15,000 VND / kg')}</row>
    <row r="3"><c r="A3"><v>2</v></c>${text('B3', 'Đồng hồ')}${text('C3', '50.000VND / 1 cái')}</row></sheetData></worksheet>`));
  const result = new ExcelParserStrategy().parseWorkbook(z.toBuffer(), 'P', 'P');
  assert.equal(result.items.length, 0);
  assert.deepEqual(
    result.surcharges.map((r) => [r.ruleCategory, r.surchargeAmount, r.surchargeUnit, r.ruleStatusOverride]),
    [['COMMODITY', 15000, 'PER_KG', 'NEED_REVIEW'], ['COMMODITY', 50000, 'PER_ITEM', 'NEED_REVIEW']],
  );
});

function oneSheet(rows) {
  const AdmZip = require('adm-zip');
  const z = new AdmZip();
  const xml = rows
    .map((cells, i) => `<row r="${i + 1}">${cells
      .map((v, c) => `<c r="${'ABC'[c]}${i + 1}" t="inlineStr"><is><t>${v}</t></is></c>`)
      .join('')}</row>`)
    .join('');
  z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="Nhật" r:id="rId1"/></sheets></workbook>'));
  z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>${xml}</sheetData></worksheet>`));
  return new ExcelParserStrategy().parseWorkbook(z.toBuffer(), 'P', 'P');
}

test('mức cân ghi "từ 5-10kg" được đọc, không bị bỏ', () => {
  const result = oneSheet([
    ['KHỐI LƯỢNG', 'ĐƠN GIÁ'],
    ['1kg', '870.000đ /kiện'],
    ['2kg', '499.000đ /kg'],
    ['từ 5-10kg', '160.000đ /kg'],
    ['từ 11-15kg', '147.000đ /kg'],
  ]);
  assert.deepEqual(
    result.items.map((i) => [i.weightFrom, i.weightTo, i.baseRate]),
    [[1, 1, 870000], [2, 2, 499000], [5, 10, 160000], [11, 15, 147000]],
  );
});

test('ô giá kèm "/kg" mà không đọc được thì phải báo ra', () => {
  const result = oneSheet([
    ['KHỐI LƯỢNG', 'ĐƠN GIÁ'],
    ['1kg', '870.000đ /kg'],
    ['2kg', '499.000đ /kg'],
    ['3kg', '390.000đ /kg'],
    ['cỡ lớn', '160.000đ /kg'],
  ]);
  const unread = (result.unreadCells || []).flatMap((u) => u.sample.map((c) => c.cellAddress));
  assert(unread.includes('B5'), JSON.stringify(result.unreadCells));
});

test('khối "Phụ thu chi HQ" dưới bảng giá: mỗi mặt hàng chờ người kiểm, "check case" không tự tính', () => {
  const result = oneSheet([
    ['KHỐI LƯỢNG', 'ĐƠN GIÁ'],
    ['1kg', '870.000đ /kg'],
    ['* Phụ thu chi HQ:'],
    ['Yến thô', '300,000 VND/kg'],
    ['Tượng nhỏ', '100,000 VND/ tượng'],
    ['Thiết bị điện', 'Check case by case'],
  ]);
  const rules = result.surcharges.filter((r) => r.commodityCode?.startsWith('HQ_'));
  assert.deepEqual(
    rules.map((r) => [r.surchargeAmount, r.surchargeUnit, r.ruleStatusOverride]),
    [[300000, 'PER_KG', 'NEED_REVIEW'], [100000, 'PER_ITEM', 'NEED_REVIEW'], [0, 'MANUAL_CHECK_CASE', 'HOLD']],
  );
});

test('ô giá "/0,5KG" không đọc được thì phải báo ra', () => {
  const result = oneSheet([
    ['KHỐI LƯỢNG', 'ĐƠN GIÁ'],
    ['1kg', '870.000đ /kg'],
    ['0,5 KG ĐẦU', '750.000Đ/0,5KG'],
  ]);
  const unread = (result.unreadCells || []).flatMap((u) => u.sample.map((c) => c.cellAddress));
  assert(unread.includes('B3'), JSON.stringify(result.unreadCells));
});

test('bảng "0,5kg đầu + mỗi 0,5kg tiếp theo": đọc đúng ô và báo giá cộng dồn', () => {
  const result = oneSheet([
    ['NOTE', 'HÀNG THƯỜNG'],
    ['0,5 KG ĐẦU', '750.000Đ/0,5KG'],
    ['MỖI 0,5KG TIẾP THEO ( KHUNG TỪ 0,5KG ĐẾN 9,5KG )', '170.000Đ/0,5KG'],
    ['KHUNG TỪ 10KG ĐẾN 20,5KG', '350.000Đ/KG'],
    ['KHUNG TỪ 21KG TRỞ LÊN +', '271.000Đ/KG'],
  ]);
  assert.deepEqual(
    result.items.map((i) => [i.weightFrom, i.weightTo, i.rateUnit, i.baseRate]),
    [[0.5, 0.5, 'PER_SHIPMENT', 750000], [1, 9.5, 'PER_STEP', 170000], [10, 20.5, 'PER_KG', 350000], [21, 99999, 'PER_KG', 271000]],
  );
  const rates = result.items.map((i) => ({
    ...i, id: i.cellAddress, fuelStatus: 'INCLUDED', vatStatus: 'INCLUDED',
    provenance: { type: 'EXCEL_CELL', sheetName: i.sheetName, cellAddress: i.cellAddress },
  }));
  const quote = (weightKg) => new (dist('domain/pricing-engine.service').DomainPricingEngine)().calculateQuote(
    { serviceCode: rates[0].serviceCode, region: rates[0].regionCode, weightKg },
    rates, [], new Map(),
  ).level1RawRate;
  assert.deepEqual([0.5, 1, 1.2, 9.5, 10].map(quote), [750000, 920000, 1090000, 3810000, 3500000]);
});

test('số tiền VND nhỏ bất thường bị gắn cảnh báo', () => {
  const result = oneSheet([
    ['TÊN MẶT HÀNG', 'ĐƠN GIÁ PHỤ THU'],
    ['Hàng A', '120,00VNĐ/kg'],
  ]);
  assert.match(result.surcharges[0].notes, /quá nhỏ/);
});

test('"Từ 21 kg trở lên, giá áp dụng trên Kg": dòng ngay dưới là giá mỗi kg', () => {
  const result = oneSheet([
    ['KHỐI LƯỢNG', 'ĐƠN GIÁ'],
    ['20kg', '5.831.900đ'],
    ['20.5kg', '5.939.000đ'],
    ['Từ 21 Kgs trở lên, giá áp dụng trên Kg', ''],
    ['21kg', '266.000đ'],
  ]);
  const last = result.items.find((i) => i.baseRate === 266000);
  assert.deepEqual([last.weightFrom, last.weightTo, last.rateUnit], [21, 99999, 'PER_KG']);
});

test('hệ số quy đổi viết bằng công thức chữ được dùng, câu giới hạn kiện thì không', () => {
  const divisor = (note) => oneSheet([['KHỐI LƯỢNG', 'ĐƠN GIÁ'], ['1kg', '500.000đ'], ['2kg', '600.000đ'], [note]]).items[0].dimDivisor;
  assert.equal(divisor('Công thức: (dài x rộng x cao / 6000)'), 6000);
  assert.equal(divisor('Dài (cm) x Rộng (cm) x Cao (cm) /4000.'), 4000);
  assert.equal(divisor('Cân đóng gói tối đa 1 kiện 22kg (D*R*C/ 4000)'), undefined);
  assert.equal(divisor('<22kgs/kiện (trọng lượng quy đổi D*R*C/5000)'), undefined);
});

async function seed(status = 'PENDING_REVIEW') {
  const id = `b-${Math.random().toString(36).slice(2)}`;
  const now = '2026-01-01 00:00:00';
  await prisma.sourceReceipt.create({ data: {
    id: `r-${id}`, receiptCode: `R-${id}`, partnerId: 'P', partnerName: 'P', channel: 'TEST', receivedAt: now,
    sourceFilename: 'a.xlsx', fileSha256: id, fileSizeBytes: 1, intakeStatus: 'RECEIVED',
  } });
  await prisma.candidateBatch.create({ data: {
    id, receiptId: `r-${id}`, batchCode: id, versionNumber: 1, batchStatus: status, parserVersion: '{}', createdAt: now,
  } });
  const rule = async (key, extra) => (await prisma.surchargeRule.create({ data: {
    id: `${id}-${key}`, receiptId: `r-${id}`, partnerId: 'P', ruleCategory: 'COMMODITY', targetRegion: 'ALL',
    commodityNameVi: key, surchargeAmount: 100, surchargeUnit: 'PER_KG', currency: 'VND', ruleStatus: 'NEED_REVIEW',
    effectiveFrom: '2026-01-01', ...extra,
  } })).id;
  return { id, rule };
}
const statusOf = async (id) => (await prisma.surchargeRule.findUnique({ where: { id } })).ruleStatus;

test('duyệt hàng loạt bỏ qua khoản chưa có công thức hoặc không có số tiền, và nói rõ', async () => {
  const batch = await seed();
  const good = await batch.rule('good');
  const empty = await batch.rule('empty', { surchargeAmount: 0 });
  const unsupported = await batch.rule('unsupported', { ruleCategory: 'UNSUPPORTED_RULE' });
  const result = await service.bulkReviewSurchargeRules(batch.id, [good, empty, unsupported], 'APPROVED', 'T');
  assert.equal(result.updated, 1);
  assert.deepEqual(result.skipped.map((s) => s.name).sort(), ['empty', 'unsupported']);
  assert.equal(await statusOf(good), 'APPROVED');
  assert.equal(await statusOf(empty), 'NEED_REVIEW');
  assert.equal(await statusOf(unsupported), 'NEED_REVIEW');
  assert.equal((await service.bulkReviewSurchargeRules(batch.id, [empty, unsupported], 'HOLD', 'T')).updated, 2);
});

test('khoản của bảng khác hoặc bảng đã chốt thì từ chối cả lô, không ghi gì', async () => {
  const mine = await seed();
  const other = await seed();
  const a = await mine.rule('a');
  const b = await other.rule('b');
  await assert.rejects(service.bulkReviewSurchargeRules(mine.id, [a, b], 'APPROVED'), /không thuộc/);
  assert.equal(await statusOf(a), 'NEED_REVIEW');
  const locked = await seed('APPROVED');
  const c = await locked.rule('c', { ruleCategory: 'MANDATORY_FEE' });
  await assert.rejects(service.bulkReviewSurchargeRules(locked.id, [c], 'HOLD'), /đã khóa/);
  assert.equal(await statusOf(c), 'NEED_REVIEW');
});

test('chọn ngày hiệu lực: ngày thật được ghi, ngày không tồn tại bị từ chối', async () => {
  const { SkillService } = dist('modules/skill/skill.service');
  const skill = new SkillService(prisma, { isConfigured: () => false });
  const batch = await seed();
  const question = (await skill.syncAndListClarifications(batch.id)).questions.find((q) => q.category === 'EFFECTIVE_DATE');
  const send = (effective_from) => skill.answerClarification(batch.id, question.id, { payload: { effective_from } });
  const saved = async () => (await prisma.candidateBatch.findUnique({ where: { id: batch.id } })).effectiveFrom;
  await assert.rejects(send('2026-02-30'), /hợp lệ/);
  await assert.rejects(send('28/09/2026'), /hợp lệ/);
  assert.equal(await saved(), null);
  await send('2026-09-28');
  assert.equal(await saved(), '2026-09-28');
});

test('mức cân nhỏ nhất 0.05 kg (50 g) được đọc, không bị bỏ sót', () => {
  const { parseWeightToken } = dist('modules/parser/strategies/excel/cells');
  assert.deepEqual(parseWeightToken('0.05'), { from: 0.05, to: 0.05, unitHint: 'KG' });
  assert.deepEqual(parseWeightToken('0,05kg'), { from: 0.05, to: 0.05, unitHint: 'KG' });
  assert.deepEqual(parseWeightToken('0.1'), { from: 0.1, to: 0.1, unitHint: 'KG' });
  // Số quá nhỏ không phải mức cân
  assert.equal(parseWeightToken('0.005'), null);
});

test('mức cân ghi đơn vị "WL" (300WL+) được đọc như kg', () => {
  const { parseWeightToken } = dist('modules/parser/strategies/excel/cells');
  assert.deepEqual(parseWeightToken('300WL+'), { from: 300, to: 9999, unitHint: 'KG' });
  assert.deepEqual(parseWeightToken('21-44WL'), { from: 21, to: 44, unitHint: 'KG' });
  // Chữ có "WL" mà không đứng sau con số thì không phải mức cân
  assert.equal(parseWeightToken('WL300'), null);
});

test('F56: ngày chỉ ghi trên một sheet cước, sheet cước khác không ghi ngày, thì không tự nhận cho cả file', () => {
  const AdmZip = require('adm-zip');
  const z = new AdmZip();
  const text = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
  const rows = (head) => `${head}
    <row r="2">${text('A2', 'Weight')}${text('B2', 'USA')}</row>
    <row r="3"><c r="A3"><v>1</v></c><c r="B3"><v>200000</v></c></row>
    <row r="4"><c r="A4"><v>2</v></c><c r="B4"><v>300000</v></c></row>`;
  z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="AIR US" r:id="rId1"/><sheet name="AIR UK" r:id="rId2"/></sheets></workbook>'));
  z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>${rows(`<row r="1">${text('A1', 'GIÁ ÁP DỤNG TỪ NGÀY 05/03/2026')}</row>`)}</sheetData></worksheet>`));
  z.addFile('xl/worksheets/sheet2.xml', Buffer.from(`<worksheet><sheetData>${rows(`<row r="1">${text('A1', 'BẢNG GIÁ AIR UK')}</row>`)}</sheetData></worksheet>`));
  const result = new ExcelParserStrategy().parseWorkbook(z.toBuffer(), 'P', 'P');
  assert.deepEqual([...new Set(result.items.map((i) => i.sheetName))].sort(), ['AIR UK', 'AIR US']);
  assert.equal(result.effectiveFromHint, undefined);
  assert.match(result.effectiveNote, /05\/03\/2026/);
});

test('F57: tên dịch vụ dính gạch nối ("AIR-CAD") không phải đơn vị tiền của số tiền trong câu', () => {
  const { detectSurchargeCurrency } = dist('modules/parser/strategies/excel/money-detect');
  assert.equal(detectSurchargeCurrency('Giao hàng lại đối với dịch vụ AIR-CAD sẽ phát sinh chi phí là 123,000/1 kiện hàng'), 'VND');
  assert.equal(detectSurchargeCurrency('Hàng CAD-YEN SAO BH phụ thu 500.000'), 'VND');
  // Mã tiền đứng riêng vẫn nhận như cũ
  assert.equal(detectSurchargeCurrency('Phí kiểm hóa CAD $100 /1 kiện'), 'CAD');
  assert.equal(detectSurchargeCurrency('Phí 35cad/kiện'), 'CAD');
  assert.equal(detectSurchargeCurrency('Phí 5 USD - kiện'), 'USD');
});

test('F60: câu máy tự chốt từ file ghi rõ giá trị đã chốt để người duyệt đối chiếu', () => {
  const { resolvedFromFileText } = dist('modules/skill/lib/clarification-sync');
  const vatOptions = [
    { label: 'Chưa gồm VAT — cộng 8%', value: 'VAT_EXCL_8', action: 'SET_VAT', payload: { vat_status: 'EXCL', vat_rate_percent: 8 } },
    { label: 'Đã bao gồm VAT (INCLUDED)', value: 'VAT_INCLUDED', action: 'SET_VAT', payload: { vat_status: 'INCLUDED', vat_rate_percent: 0 } },
  ];
  assert.equal(
    resolvedFromFileText({ questionKey: 'SHEET_VAT:A', suggestedOptions: vatOptions, filePayload: { vat_status: 'EXCL', vat_rate_percent: 8 } }, null),
    'Theo file: Chưa gồm VAT — cộng 8%',
  );
  assert.equal(resolvedFromFileText({ questionKey: 'BATCH_EFFECTIVE_FROM', suggestedOptions: [] }, '2026-05-01'), 'Theo file: áp dụng từ 01/05/2026');
  // Không khớp phương án nào thì giữ câu chung, không bịa giá trị
  assert.equal(
    resolvedFromFileText({ questionKey: 'SHEET_VAT:A', suggestedOptions: vatOptions, filePayload: { vat_status: 'EXCL', vat_rate_percent: 7 } }, null),
    'Đã xác định sẵn từ file gốc',
  );
});

test('F62: thẻ "thiếu đơn vị tiền tệ" ghi số của chính sheet, không dùng ví dụ cố định của file khác', () => {
  const { RateTableValidator } = dist('modules/parser/validators/rate-table.validator');
  const item = (cell, rate, row) => ({
    sheetName: 'SEA CANADA', serviceCode: 'C_I', destZone: 'Vancouver', weightFrom: 100, weightTo: 299, baseRate: rate,
    rateUnit: 'PER_KG', rowIndex: row, cellAddress: cell, currency: 'UNKNOWN',
  });
  const items = [item('I12', 77000, 12), item('J12', 71500, 12)];
  const { findings } = new RateTableValidator().validateWorkbook({ items, specialCellMarkers: [], sheetCatalog: [], surcharges: [], countryZones: [], fixedFxHints: [] });
  const f = findings.find((x) => x.code === 'MISSING_CURRENCY');
  assert.ok(f);
  assert.doesNotMatch(f.detailVi, /260\.\.4090/);
  assert.match(f.detailVi, /71\.500–77\.000/);
});

test('F63: ô chỉ ghi số tiền ngoại tệ ("123 C$", "456 $") mà không đọc vào bảng giá thì phải được báo, "C$" là đô Canada', () => {
  const { analyzeMoneyText } = dist('modules/parser/money-text');
  const { findUncapturedMoneyText } = dist('modules/parser/unread-cells');
  const { detectSurchargeCurrency } = dist('modules/parser/strategies/excel/money-detect');
  assert.equal(analyzeMoneyText('123 C$').amounts[0].currency, 'CAD');
  assert.equal(analyzeMoneyText('A$ 40').amounts[0].currency, 'AUD');
  assert.equal(detectSurchargeCurrency('Phí trucking 123 C$ / lô'), 'CAD');
  const cell = (ref, val) => ({ ref, val });
  const grid = {
    10: { 11: cell('K10', 'Tối đa 1 Pallet') },
    12: { 9: cell('I12', '75000'), 11: cell('K12', '123 C$'), 12: cell('L12', '456 $') },
    13: { 11: cell('K13', 'Zone 3') },
  };
  const found = findUncapturedMoneyText({ sheetName: 'SEA CANADA', grid, usedCells: new Set(['I12']), rules: [] });
  assert.deepEqual(found.sample.map((s) => s.cellAddress), ['K12', 'L12']);
  // Ô giá đã đọc vào bảng thì không báo lại
  assert.equal(findUncapturedMoneyText({ sheetName: 'X', grid, usedCells: new Set(['I12', 'K12', 'L12']), rules: [] }), null);
});

test('F64: sheet danh bạ số điện thoại nhân viên không sinh câu "xác nhận áp dụng quy tắc"', () => {
  const { isContactSheet } = dist('modules/skill/lib/clarification-sync');
  for (const name of ['DANH SÁCH SDT NV VẬN HÀNH', 'Danh bạ liên hệ', 'SĐT HỖ TRỢ', 'HOTLINE']) assert.equal(isContactSheet(name), true, name);
  // Sheet giá, phụ thu, chính sách vẫn hỏi như cũ
  for (const name of ['DS MẶT HÀNG PHỤ THU HQ&AN', 'CHÍNH SÁCH ĐỀN BÙ CHUYÊN TUYẾN', 'SEA US - TRUCKING', 'DASHBOARD', 'BSDT', '']) assert.equal(isContactSheet(name), false, name);
});

test('F171: tra nước → zone chỉ lấy zone của bảng đang áp dụng và ghi tên đại lý', async () => {
  const { CatalogService } = dist('modules/catalog/catalog.service');
  const zone = (batchId, zoneCode) => prisma.countryZoneMapping.create({ data: {
    id: `z-${batchId}`, receiptId: `r-${batchId}`, partnerId: 'P', carrierCode: 'F171', countryName: 'Testland',
    zoneCode, sourceSheetName: 'UPS', sourceRowIndex: 1,
  } });
  const active = await seed('ACTIVE');
  const pending = await seed('PENDING_REVIEW');
  const superseded = await seed('SUPERSEDED');
  await zone(active.id, 'Zone 1');
  await zone(pending.id, 'Zone 2');
  await zone(superseded.id, 'Zone 3');
  const rows = await new CatalogService(prisma).getCountryZones('Testland', 'F171');
  assert.deepEqual(rows.map((r) => [r.zoneCode, r.partnerName]), [['Zone 1', 'P']]);
  assert.equal(rows[0].receipt, undefined);
});

test('F172: đáp án gửi bằng ô nhập PPXD/VAT/tỷ giá ghi bằng chữ, không JSON, không trùng nhãn lựa chọn', () => {
  const { payloadAnswerText } = dist('modules/skill/lib/clarification-answer');
  assert.equal(payloadAnswerText({ fuel_status: 'INCLUDED', fuel_rate_percent: 0 }), 'Đã nhập: giá đã gồm PPXD');
  assert.equal(payloadAnswerText({ vat_status: 'EXCL', vat_rate_percent: 8 }), 'Đã nhập: cộng VAT 8%');
  assert.equal(payloadAnswerText({ fuel_status: 'EXCL', fuel_rate_percent: 12.5 }), 'Đã nhập: cộng PPXD 12,5%');
  assert.equal(payloadAnswerText({ vat_status: 'UNKNOWN' }), 'Đã nhập: chưa biết VAT, giữ khóa');
  assert.equal(payloadAnswerText({ rates: { USD: 25400 } }), 'Đã nhập tỷ giá: 1 USD = 25.400 VND');
  assert.equal(payloadAnswerText({ other: 1 }), '{"other":1}');
  // Nhãn lựa chọn có sẵn ("Chưa gồm VAT — cộng 8%"...) dùng để nhận câu đã nhớ; chữ ô nhập không được trùng
  for (const label of ['Đã bao gồm PPXD (INCLUDED)', 'Miễn PPXD (0%)', 'Chưa gồm VAT — cộng 8%', 'Đã bao gồm VAT (INCLUDED)']) {
    assert.ok(!payloadAnswerText({ vat_status: 'EXCL', vat_rate_percent: 8 }).includes(label));
  }
});

test('F176: câu hỏi ô chưa đọc không hiện số dạng máy 0.55000000000000004', () => {
  const { shownCellValue } = dist('modules/skill/lib/clarification-sync');
  assert.equal(shownCellValue('0.55000000000000004'), '0.55');
  assert.equal(shownCellValue('1.05'), '1.05');
  assert.equal(shownCellValue('950,000 Vnđ'), '950,000 Vnđ');
  assert.equal(shownCellValue('AUD $20'), 'AUD $20');
  assert.equal(shownCellValue('2.123456789012345'), '2.12345678901');
});
