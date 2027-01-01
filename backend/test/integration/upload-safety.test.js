// Đợt 0: số chưa ai kiểm không được đi vào báo giá. Dùng SQLite tạm, không đụng dữ liệu thật.
const { test, before, after } = require('node:test');
const { needsRealFiles, HAS_REAL_FILES, SKIP_REASON } = require('../support/real-files');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const root = path.resolve(__dirname, '../..');
require('ts-node').register({ project: path.join(root, 'tsconfig.json'), transpileOnly: true });
require('tsconfig-paths').register({ baseUrl: root, paths: {
  '@domain/*': ['src/domain/*'], '@modules/*': ['src/modules/*'],
  '@infrastructure/*': ['src/infrastructure/*'],
} });
const { analyzeMoneyText, uncertainAmountReason } = require('../../src/modules/parser/money-text');
const { verifyAiQuote } = require('../../src/modules/parser/verify-ai-quote');
const { ExcelParserStrategy } = require('../../src/modules/parser/strategies/excel-parser.strategy');
const { PrismaService } = require('../../src/infrastructure/prisma/prisma.service');
const { CandidateService } = require('../../src/modules/candidate/candidate.service');
const { QuoteService } = require('../../src/modules/quote/quote.service');
const { RatesService } = require('../../src/modules/rates/rates.service');
const { SkillService } = require('../../src/modules/skill/skill.service');
const { ParserDispatcher } = require('../../src/modules/parser/parser.dispatcher');
const { AiVisionParserStrategy } = require('../../src/modules/parser/strategies/ai-vision.strategy');
const { CsvParserStrategy } = require('../../src/modules/parser/strategies/csv-parser.strategy');
let IntakeService, toPartnerCode, storageDir;

const values = (text) => analyzeMoneyText(text).amounts.map((a) => a.value);

// ---------- 0.2 Đọc số tiền trong câu chữ (các câu lấy từ file thật) ----------
const SENTENCES = [
  ['THCN 1 : 800.000/Kiện nếu GW hoặc Dim/5000 > 30kg', [800000]],
  ['THCD 6 : 9.500.000/Kiện nếu Có 1 chiều dài > 301cm - 400cm +35Aud/Kiện', [9500000, 35]],
  ['Dim vượt(60x60x60), trọng lượng vượt( 29.5kg ) phí quá khổ 2.500.000 VND / Kiện', [2500000]],
  ['Phí phát hàng lại là 60USD/kiện', [60]],
  ['Cước Dim/6000 - Quy Cách /5000Bảng Phí Quá Khổ', []],
  ['2 kiện/Bill thì mỗi kiện phải >12kg', []],
  ['GW hoặc DW (chia 4000) dưới 35kgs', []],
  ['Kiện hàng nào đóng gói >25 kg bị AHC 456.000 /1 kiện', [456000]],
  ['Phí phạt cấm nhập :7.050.000+/1 kiện', [7050000]],
  ['Phí Thuốc cấm:23,500,000 VNĐ+/kiện', [23500000]],
  ['Giá đã bao gồm PPXD và VAT áp dụng 0.5 kg - 20kg', []],
  ['Min dưới 5kg là 200k', [200000]],
  ['Từ ngày 19.10.2026 phụ thu 1,5tr/lô', [1500000]],
  ['Chi phí khi hàng bị return: 80 bảng/kiện', [80]],
];
for (const [sentence, expected] of SENTENCES) {
  test(`0.2 đọc tiền: ${sentence.slice(0, 55)}`, () => assert.deepEqual(values(sentence), expected));
}

test('0.2 chỉ câu có đúng một số tiền, đơn vị rõ, không số khác mới được coi là chắc', () => {
  assert.equal(uncertainAmountReason('Hàng đông lạnh: Phụ thu: 300,000/Bill', 300000), null);
  assert.equal(uncertainAmountReason('GIÁ CHƯA GỒM PHÍ GO GREEN 4,752 VNĐ/KG', 4752), null);
  assert.equal(uncertainAmountReason('Phạt 7,050,000đ+/1 kiện', 7050000), null);
  for (const [sentence, amount] of [
    ['800.000/Kiện nếu GW > 30kg', 800000],
    ['646.720/lô hoặc 10.340/kg, mức nào cao hơn', 646720],
    ['500.000 - 1.000.000/Loa', 500000],
    ['Phí xử lý 500.000', 500000],
    ['Phí 800.000/kiện', 30000],
  ]) {
    assert.notEqual(uncertainAmountReason(sentence, amount), null, sentence);
  }
});

// ---------- 0.1 + 0.2 trên 4 file thật ----------
const parsed = new Map();
function parseSample(prefix) {
  if (!parsed.has(prefix)) {
    const tn = path.resolve(root, '../tn');
    const file = fs.readdirSync(tn).find((n) => n.startsWith(prefix) && n.endsWith('.xlsx') && !n.includes('CHUYENTUYEN'));
    parsed.set(prefix, new ExcelParserStrategy().parseWorkbook(fs.readFileSync(path.join(tn, file)), prefix, prefix));
  }
  return parsed.get(prefix);
}
for (const prefix of ['MKLOG', 'KANGO', 'SPT', 'PARCEL']) {
  test(`0.1 ${prefix}: bộ đọc không tự duyệt quy tắc nào`, needsRealFiles, () => {
    const rules = parseSample(prefix).surcharges;
    assert(rules.length > 0);
    assert(rules.every((r) => [undefined, 'NEED_REVIEW', 'HOLD'].includes(r.ruleStatusOverride)));
  });
}
test('0.2 MKLOG: phí quá khổ lấy đúng tiền và bị giữ lại', needsRealFiles, () => {
  const rule = parseSample('MKLOG').surcharges.find((r) => /THCN\s*1\s*:\s*800\.000/.test((r.notes || '').normalize('NFC')));
  assert.equal(rule.surchargeAmount, 800000);
  assert.equal(rule.ruleStatusOverride, 'NEED_REVIEW');
});
test('0.2 MKLOG: "/ Kg", "/1kg", "/ Cái" không bị hiểu thành theo lô', needsRealFiles, () => {
  const rules = parseSample('MKLOG').surcharges;
  for (const [pattern, unit] of [[/^30\.000\/ Kg/, 'PER_KG'], [/^10\.000\/1kg/, 'PER_KG'], [/^50\.000\/ Cái/, 'PER_ITEM']]) {
    const found = rules.filter((r) => pattern.test(r.notes || ''));
    assert(found.length > 0, String(pattern));
    assert(found.every((r) => r.surchargeUnit === unit), String(pattern));
  }
});
test('0.2 SPT: "237.717/đơn hàng hoặc 3.862/kg" không gán /kg cho số đầu', needsRealFiles, () => {
  const rule = parseSample('SPT').surcharges.find((r) => /237\.717/.test(r.notes || ''));
  assert.equal(rule.surchargeUnit, 'PER_SHIPMENT');
  assert.equal(rule.ruleStatusOverride, 'NEED_REVIEW');
});

// ---------- 0.7 Trích dẫn của AI ----------
test('0.7 trích dẫn bịa hoặc không chứng minh được thì bị loại', () => {
  const sheet = 'A1: Bảng giá | A9: Giá đã bao gồm VAT 8% | A10: Hàng giao tại kho';
  const pattern = /đã\s*(?:bao\s*)?gồm.*?\bvat\b/i;
  assert.equal(verifyAiQuote(sheet, 'A9: Giá đã bao gồm VAT 8%', pattern), true);
  assert.equal(verifyAiQuote(sheet, 'Giá đã bao gồm VAT 10% toàn bộ', pattern), false);
  assert.equal(verifyAiQuote(sheet, 'Hàng giao tại kho', pattern), false);
  assert.equal(verifyAiQuote(sheet, null, pattern), false);
});

// ---------- Phần cần database ----------
let temp, prisma, quote, candidate, rates, skill;
before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-upload-'));
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').replace(/\\/g, '/')}` } } });
  await prisma.$connect();
  quote = new QuoteService(prisma, {});
  candidate = new CandidateService(prisma);
  rates = new RatesService(prisma);
  skill = new SkillService(prisma, {});
  storageDir = path.join(temp, 'raw');
  process.env.K33_STORAGE_DIR = storageDir;
  ({ IntakeService, toPartnerCode } = require('../../src/modules/intake/intake.service'));
});
function intakeService() {
  const gateway = { isConfigured: () => false, trackRun: async (_model, work) => ({ result: await work(), usage: { calls: 0 } }) };
  return new IntakeService(prisma, new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway), skill, new (require('../../src/modules/guidance/guidance.service').GuidanceService)(prisma, gateway));
}
const AdmZip = require('adm-zip');
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

async function seedBatch(status = 'ACTIVE') {
  const id = randomUUID();
  await prisma.sourceReceipt.create({ data: { id, receiptCode: id, partnerId: id, partnerName: 'TEST',
    channel: 'TEST', receivedAt: '2026-12-05', sourceFilename: 'test.xlsx', fileSha256: id,
    fileSizeBytes: 1, intakeStatus: 'PARSED' } });
  await prisma.candidateBatch.create({ data: { id, receiptId: id, batchCode: id, parserVersion: 'test',
    batchStatus: status, totalRowsExtracted: 1, effectiveFrom: '2026-01-01' } });
  await addItem(id, {});
  return id;
}
async function addItem(batchId, overrides) {
  const id = randomUUID();
  await prisma.candidateItem.create({ data: { id, batchId, rowSequence: 1, partnerId: batchId,
    carrierCode: 'DHL', serviceCode: batchId, serviceName: 'TEST', serviceType: 'FLAT', regionCode: 'USA',
    destZone: 'USA', weightFrom: 0.5, weightTo: 30, baseRate: 100000, fuelStatus: 'INCLUDED', vatStatus: 'INCLUDED',
    sourceSheetIndex: 0, sourceSheetName: 'TEST', sourceCellAddress: 'B2', sourceRowIndex: 2, sourceColIndex: 2,
    ...overrides } });
  return id;
}
async function addRule(receiptId, overrides) {
  return prisma.surchargeRule.create({ data: { id: randomUUID(), receiptId, partnerId: receiptId,
    ruleCategory: 'CONDITION_NOTE', chargeScope: 'SHIPMENT_CONDITIONAL', targetRegion: 'ALL',
    commodityCode: 'COND', commodityNameVi: 'Phí thử', surchargeAmount: 20000,
    surchargeUnit: 'PER_SHIPMENT', ruleStatus: 'ACTIVE', sourceSheetName: 'TEST', ...overrides } });
}
async function addQuestion(batchId, overrides = {}) {
  const id = randomUUID();
  await prisma.clarificationQuestion.create({ data: { id, batchId, questionKey: id, category: 'VAT',
    severity: 'BLOCKER', questionVi: 'VAT?', status: 'OPEN', createdAt: '2026-12-09',
    suggestedOptionsJson: JSON.stringify([{ value: 'incl', label: 'Đã gồm VAT', action: 'SET_VAT', payload: { vat_status: 'INCLUDED' } }]),
    ...overrides } });
  return id;
}
const simulate = (id, extra = {}) =>
  quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 1, requireVat: false, ...extra });

test('0.3 quy tắc chưa duyệt không hiện số tiền; đã ACTIVE mới hiện', async () => {
  const id = await seedBatch();
  await addRule(id, { ruleStatus: 'NEED_REVIEW', commodityCode: 'UNCHECKED' });
  await addRule(id, { ruleStatus: 'ACTIVE', commodityCode: 'CHECKED' });
  const r = await simulate(id);
  assert.equal(r.may_incur.find((m) => m.code === 'UNCHECKED').amount, null);
  assert.equal(r.may_incur.find((m) => m.code === 'CHECKED').amount, 20000);
  assert(r.excel_notes.filter((n) => n.amount !== null).length === 1);
});

test('0.4 server từ chối duyệt khi còn câu hỏi bắt buộc', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const q = await addQuestion(id);
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), /câu hỏi bắt buộc/);
  await prisma.clarificationQuestion.update({ where: { id: q }, data: { status: 'ANSWERED' } });
  assert.equal((await candidate.approveBatch(id, 'QA')).status, 'APPROVED');
});

test('0.5 "áp cho tất cả" chỉ điền dòng thiếu và chỉ đóng câu của sheet được điền', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const source = await addItem(id, { sourceSheetName: 'ASKED', vatStatus: 'UNKNOWN' });
  const keep = await addItem(id, { sourceSheetName: 'HAS_VALUE', vatStatus: 'EXCL', vatRatePercent: 10 });
  const missing = await addItem(id, { sourceSheetName: 'MISSING', vatStatus: 'UNKNOWN' });
  const asked = await addQuestion(id, { targetSheet: 'ASKED' });
  const other = await addQuestion(id, { targetSheet: 'MISSING' });
  const untouched = await addQuestion(id, { targetSheet: 'HAS_VALUE' });
  await skill.answerClarification(id, asked, { selected_option_value: 'incl', apply_to_all_same_category: true });
  const item = (x) => prisma.candidateItem.findUnique({ where: { id: x } });
  const question = (x) => prisma.clarificationQuestion.findUnique({ where: { id: x } });
  assert.equal((await item(source)).vatStatus, 'INCLUDED');
  assert.equal((await item(missing)).vatStatus, 'INCLUDED');
  assert.equal((await item(keep)).vatStatus, 'EXCL');
  assert.equal((await item(keep)).vatRatePercent, 10);
  assert.equal((await question(other)).status, 'ANSWERED');
  assert.equal((await question(untouched)).status, 'OPEN');
});

test('0.6 hồ sơ đại lý không chép số tiền, trạng thái duyệt, PPXD/VAT sang mục khác', async () => {
  const partnerId = randomUUID();
  const skillId = randomUUID();
  await prisma.partnerSkill.create({ data: { id: skillId, partnerId, partnerName: 'TEST', skillCode: skillId,
    sheetSignatureJson: '[]', skillMarkdown: '', createdAt: '2026-12-09', updatedAt: '2026-12-09',
    defaultsJson: JSON.stringify({ fuelStatus: 'INCLUDED', vatStatus: 'INCLUDED' }),
    sheetOverridesJson: JSON.stringify([{ sheetName: 'OLD', fuelStatus: 'INCLUDED', fuelRatePercent: 0, vatStatus: 'INCLUDED', vatRatePercent: 0 }]),
    surchargeTemplatesJson: JSON.stringify([{ ruleCategory: 'COMMODITY', commodityCode: 'FEE_5', commodityNameVi: 'Pin',
      surchargeAmount: 300000, surchargeUnit: 'PER_SHIPMENT', ruleStatus: 'APPROVED', sourceSheetName: 'PHU PHI' }]),
    qaHistoryJson: JSON.stringify([{ questionKey: 'BATCH_FOREIGN_CURRENCY', category: 'FX', answerRaw: 'ok' }]),
  } });
  const output = {
    items: [{ sourceSheetOrPage: 'NEW SHEET', fuelStatus: 'UNKNOWN', vatStatus: 'UNKNOWN' }],
    surcharges: [
      { ruleCategory: 'COMMODITY', commodityCode: 'FEE_5', commodityNameVi: 'Nước hoa', sourceSheetName: 'PHU PHI', surchargeAmount: 0, surchargeUnit: 'UNKNOWN_AMOUNT' },
      { ruleCategory: 'COMMODITY', commodityCode: 'FEE_9', commodityNameVi: 'Pin', sourceSheetName: 'PHU PHI', surchargeAmount: 0, surchargeUnit: 'UNKNOWN_AMOUNT' },
    ],
  };
  const result = await skill.applySkillToParsedData(skillId, output);
  assert.equal(output.items[0].fuelStatus, 'UNKNOWN');
  assert.equal(output.items[0].vatStatus, 'UNKNOWN');
  assert(output.surcharges.every((s) => s.surchargeAmount === 0 && s.ruleStatusOverride === undefined));
  assert.equal(output.surcharges[0].notes, undefined);
  assert.match(output.surcharges[1].notes, /Lần trước: 300000/);
  assert.equal(result.autoResolvedEntries.length, 0);
});

test('0.8 không có bảng đang áp dụng thì báo rõ, không tự lấy bảng chưa duyệt', async () => {
  await prisma.candidateBatch.updateMany({ where: { batchStatus: 'ACTIVE' }, data: { batchStatus: 'SUPERSEDED' } });
  const id = await seedBatch('PENDING_REVIEW');
  await addRule(id, { ruleCategory: 'COMMODITY', ruleStatus: 'PENDING_REVIEW' });
  await assert.rejects(() => simulate(id), /Không có bảng cước đang áp dụng/);
  assert.equal((await quote.compareQuotes({ region: 'USA', weightKg: 1, requireVat: false })).options.length, 0);
  assert.deepEqual((await rates.getRegionsAndServices()).regions, []);
  assert.equal((await rates.getCommodities()).length, 0);
  // Chủ động chọn đúng bảng nháp thì được tính thử và bị đánh dấu là nháp
  assert.equal((await simulate(id, { batchId: id })).is_preview_unconfirmed, true);
  assert.equal((await rates.getRegionsAndServices(id)).is_preview, true);
});

// ---------- Đầu vào upload ----------
test('CSV kiểu số Việt Nam và vùng không rõ', () => {
  const csv = 'weight;rate;service\n0,5;1.250.000;Tuyến lạ\n1;1,400,000;Tuyến lạ\n';
  const rows = new CsvParserStrategy().parseBuffer(Buffer.from(csv), 'T', 'T');
  assert.deepEqual(rows.map((r) => [r.weightFrom, r.baseRate]), [[0.5, 1250000], [1, 1400000]]);
  assert(rows.every((r) => r.regionCode === 'MULTI_ZONE'));
});
// F120: "4.125 USD/kg" trong câu ghi chú có thể là 4,125 hoặc 4125 USD: phải để người kiểm. Số giả TEST.
test('F120 số ngoại tệ một nhóm 3 chữ số trong câu phụ phí cần người kiểm; tiền đồng và số lẻ rõ thì không', () => {
  assert.match(uncertainAmountReason('Phụ phí pin: 4.125 USD/kg', 4125, 'PER_KG') ?? '', /số lẻ hoặc số nghìn/);
  assert.match(uncertainAmountReason('Phí xử lý AUD 1,250 mỗi lô', 1250, 'PER_SHIPMENT') ?? '', /số lẻ hoặc số nghìn/);
  assert.equal(uncertainAmountReason('Phụ thu 12.500đ/kg', 12500, 'PER_KG'), null);
  assert.equal(uncertainAmountReason('Phí 0,75 USD/kg', 0.75, 'PER_KG'), null);
  assert.equal(uncertainAmountReason('Remote: AUD 13.5/shipment', 13.5, 'PER_SHIPMENT'), null);
});
// F118: CSV ghi tiền ngoại tệ không được lưu thành tiền đồng. Số giả TEST.
test('F118 CSV đọc loại tiền ở ô và ở tiêu đề cột; "4.125 USD" mơ hồ không thành 4125', () => {
  const read = (csv) => new CsvParserStrategy().parseBuffer(Buffer.from(csv), 'T', 'T').map((r) => [r.weightFrom, r.baseRate, r.currency]);
  assert.deepEqual(read('weight,rate\n1,12.5 USD\n2,$15.25\n3,EUR 9\n4,4.125 USD\n'), [[1, 12.5, 'USD'], [2, 15.25, 'USD'], [3, 9, 'EUR']]);
  assert.deepEqual(read('weight,rate_usd\n1,12.5\n2,"1,250.50"\n'), [[1, 12.5, 'USD'], [2, 1250.5, 'USD']]);
  assert.deepEqual(read('weight;rate\n0,5;1.250.000\n1;125.000 đ\n'), [[0.5, 1250000, 'VND'], [1, 125000, 'VND']]);
  assert.deepEqual(read('weight,Zone 1 (USD),Zone 2\n1,12.5,250000\n'), [[1, 12.5, 'USD'], [1, 250000, 'VND']]);
});
test('F118 nạp CSV giá USD thì dòng giá lưu USD', async () => {
  const created = await intakeService().processUpload(Buffer.from('weight,rate\n2,12.5 USD\n5,11.75 USD\n'), 'gia-usd.csv', 'text/csv', 'CSV TEST USD');
  const items = await prisma.candidateItem.findMany({ where: { batchId: created.batchId }, orderBy: { weightFrom: 'asc' } });
  assert.deepEqual(items.map((i) => [i.baseRate, i.currency]), [[12.5, 'USD'], [11.75, 'USD']]);
});
test('F132 CSV không phải UTF-8 (bảng mã ANSI, UTF-16) bị từ chối kèm cách lưu lại, không lưu gì; CSV UTF-8 có/không BOM vẫn nạp', async () => {
  const { isUtf8Csv } = require('../../src/modules/intake/intake.service');
  const text = 'weight,Zone Pháp\n2,150000\n';
  const ansi = Buffer.from(text, 'latin1');
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  const utf16NoBom = Buffer.from('weight,rate\n2,150000\n', 'utf16le');
  assert.equal(isUtf8Csv(ansi), false);
  assert.equal(isUtf8Csv(utf16), false);
  assert.equal(isUtf8Csv(utf16NoBom), false);
  assert.equal(isUtf8Csv(Buffer.from(text, 'utf8')), true);
  assert.equal(isUtf8Csv(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')])), true);
  const before = await prisma.sourceReceipt.count();
  for (const [buf, name] of [[ansi, 'ansi.csv'], [utf16, 'utf16.csv']]) {
    await assert.rejects(() => intakeService().processUpload(buf, name, 'text/csv', 'CSV TEST MA'), /không lưu dạng UTF-8.*CSV UTF-8/);
  }
  assert.equal(await prisma.sourceReceipt.count(), before);
  const ok = await intakeService().processUpload(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]), 'bom.csv', 'text/csv', 'CSV TEST MA');
  const items = await prisma.candidateItem.findMany({ where: { batchId: ok.batchId } });
  assert.deepEqual(items.map((i) => [i.destZone, i.baseRate]), [['Zone Pháp', 150000]]);
});
test('F133 CSV: ô tiêu đề nhiều dòng, "" và dòng trống không làm lệch tên vùng hay số dòng', () => {
  const { readCsvRecords, CsvParserStrategy } = require('../../src/modules/parser/strategies/csv-parser.strategy');
  const { records, delimiter } = readCsvRecords('\uFEFFweight,"Zone 1\r\nHà Nội",Zone 2\r\n\r\n1,150000,"160,000"\r\n2,"ghi ""chú""",180000\r\n');
  assert.equal(delimiter, ',');
  assert.deepEqual(records.map((r) => r.line), [1, 4, 5]);
  assert.deepEqual(records[0].cells, ['weight', 'Zone 1\nHà Nội', 'Zone 2']);
  assert.deepEqual(records[2].cells, ['2', 'ghi "chú"', '180000']);
  const items = new CsvParserStrategy().parseBuffer(Buffer.from('weight;Zone 1;"Zone\nPháp"\n\n1;150000;160000\n2;170000;180000\n'), 'TEST', 'TEST');
  assert.deepEqual(items.map((i) => [i.destZone, i.weightFrom, i.baseRate, i.rowIndex, i.cellAddress]), [
    ['Zone 1', 1, 150000, 4, 'R4C2'], ['Zone\nPháp', 1, 160000, 4, 'R4C3'],
    ['Zone 1', 2, 170000, 5, 'R5C2'], ['Zone\nPháp', 2, 180000, 5, 'R5C3'],
  ]);
});
test('F133 xem ô gốc của giá đọc từ CSV tô đúng ô chứa giá (bảng phẳng và bảng ma trận dấu ;)', async () => {
  for (const [name, text] of [
    ['phang.csv', 'weight,rate\n1,150000\n2,170000\n'],
    ['ma-tran.csv', 'weight;Zone 1;Zone 2\n\n1;150000;160000\n2;170000;180000\n'],
    ['tab.csv', 'weight\tZone 1\tZone 2\n1\t150000\t160000\n2\t170000\t180000\n'],
  ]) {
    const up = await intakeService().processUpload(Buffer.from(text), name, 'text/csv', 'CSV TEST O GOC');
    const items = await prisma.candidateItem.findMany({ where: { batchId: up.batchId } });
    assert.ok(items.length >= 2, name);
    for (const it of items) {
      const p = await intakeService().getSheetPreview(up.batchId, it.sourceSheetName || '', it.sourceCellAddress, it.sourceRowIndex || 0, it.sourceColIndex || 0);
      const target = p.rows.flatMap((r) => r.cells).find((c) => c.isTarget);
      assert.equal(target?.value, String(it.baseRate), `${name} ${it.sourceCellAddress}`);
    }
  }
});
// D24 (phần tab): CSV lưu kiểu "phân cách bằng tab" đọc được như dấu phẩy/chấm phẩy. Số giả TEST.
test('D24 CSV phân cách bằng tab đọc đủ giá; dấu phẩy trong ô chữ không làm đổi dấu phân cách', () => {
  const { readCsvRecords } = require('../../src/modules/parser/strategies/csv-parser.strategy');
  const read = (csv) => new CsvParserStrategy().parseBuffer(Buffer.from(csv), 'TEST', 'TEST').map((r) => [r.destZone, r.weightFrom, r.baseRate]);
  assert.deepEqual(read('weight\trate\tservice\n1\t150000\tTEST Úc\n2\t170000\tTEST Úc\n'), [['TEST Úc', 1, 150000], ['TEST Úc', 2, 170000]]);
  assert.deepEqual(read('weight\tZone 1\tZone 2\n1\t150.000\t160.000\n'), [['Zone 1', 1, 150000], ['Zone 2', 1, 160000]]);
  assert.equal(readCsvRecords('weight\trate\tghi chú, phụ\n1\t150000\ta, b\n').delimiter, '\t');
  assert.equal(readCsvRecords('weight,rate\n1,150000\n').delimiter, ',');
  assert.equal(readCsvRecords('weight;rate\n1;150000\n').delimiter, ';');
});
// D27: dòng ghi chú PPXD/VAT trong CSV được đọc như ở Excel; chỉ đọc dòng ghi chú đứng riêng (một ô chữ). Số giả TEST.
test('D27 CSV đọc dòng ghi chú PPXD/VAT đứng riêng; không đè cột PPXD của từng dòng; ghi chú một cột không áp cả bảng', () => {
  const read = (csv) => new CsvParserStrategy().parseBuffer(Buffer.from(csv), 'TEST', 'TEST');
  const incl = read('weight,rate\n1,150000\n2,170000\n"Giá đã bao gồm phụ phí xăng dầu và VAT.",\n');
  assert.deepEqual(incl.map((i) => [i.fuelStatus, i.vatStatus]), [['INCLUDED', 'INCLUDED'], ['INCLUDED', 'INCLUDED']]);
  assert.match(incl[0].fuelSource ?? '', /R4C1/);
  assert.match(incl[0].vatSource ?? '', /R4C1/);
  const excl = read('weight;Zone 1;Zone 2\n1;150000;160000\nGiá chưa bao gồm PPXD và VAT 8%\n');
  assert.deepEqual(excl.map((i) => [i.fuelStatus, i.vatStatus, i.vatRatePercent]), [['EXCL', 'EXCL', 8], ['EXCL', 'EXCL', 8]]);
  // Cột PPXD ghi rõ ở từng dòng thì giữ, ghi chú chỉ điền chỗ còn chưa rõ
  const perRow = read('weight,rate,fuel\n1,150000,EXCL\n2,170000,\nĐã bao gồm PPXD\n');
  assert.deepEqual(perRow.map((i) => i.fuelStatus), ['EXCL', 'INCLUDED']);
  // "đã gồm PPXD" ở tiêu đề một cột chỉ là của cột đó; câu "phụ phí cho các mặt hàng" không phải PPXD
  const header = read('weight;Zone 1 (đã gồm PPXD);Zone 2\n1;150000;160000\n');
  assert.deepEqual(header.map((i) => [i.fuelStatus, i.vatStatus ?? 'UNKNOWN']), [['INCLUDED', 'UNKNOWN'], ['UNKNOWN', 'UNKNOWN']]);
  const trap = read('weight,rate\n1,150000\nĐã bao gồm phụ phí cho các mặt hàng thực phẩm\n');
  assert.deepEqual(trap.map((i) => [i.fuelStatus, i.vatStatus ?? 'UNKNOWN']), [['UNKNOWN', 'UNKNOWN']]);
  // Dòng không có ghi chú: như cũ, chưa rõ
  assert.deepEqual(read('weight,rate\n1,150000\n').map((i) => [i.fuelStatus, i.vatStatus ?? 'UNKNOWN']), [['UNKNOWN', 'UNKNOWN']]);
});
test('D27 nạp CSV có dòng ghi chú PPXD/VAT: dòng giá lưu đã gồm, không còn lý do "chưa rõ PPXD/VAT", có ô chứng cứ', async () => {
  const up = await intakeService().processUpload(Buffer.from('weight,rate\n1,150000\n2,170000\n"Giá đã bao gồm phụ phí xăng dầu và VAT.",\n'), 'ghi-chu.csv', 'text/csv', 'CSV TEST GHI CHU');
  const items = await prisma.candidateItem.findMany({ where: { batchId: up.batchId }, orderBy: { weightFrom: 'asc' } });
  assert.deepEqual(items.map((i) => [i.fuelStatus, i.vatStatus]), [['INCLUDED', 'INCLUDED'], ['INCLUDED', 'INCLUDED']]);
  for (const it of items) {
    assert.ok(!/UNKNOWN_FUEL|UNKNOWN_VAT/.test(it.ruleViolationReasons || ''), it.ruleViolationReasons);
    assert.match(it.footnoteText || '', /FUEL_SRC:.*R4C1/);
  }
});
test('F135 ảnh/PDF đổi đuôi (chữ, file Excel đổi thành .png) bị từ chối, không lưu chờ AI; ảnh/PDF thật vẫn nhận', async () => {
  const { documentKindProblem } = require('../../src/modules/intake/intake.service');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(32)]);
  const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(32)]);
  assert.equal(documentKindProblem('a.png', png), null);
  assert.equal(documentKindProblem('a.JPG', jpg), null);
  assert.equal(documentKindProblem('a.jpg', png), null, 'ảnh PNG đặt đuôi .jpg vẫn là ảnh');
  assert.equal(documentKindProblem('a.jpg', webp), null, 'ảnh WebP đặt đuôi .jpg vẫn là ảnh');
  assert.equal(documentKindProblem('a.pdf', Buffer.from('%PDF-1.7\n')), null);
  assert.equal(documentKindProblem('a.pdf', Buffer.concat([Buffer.alloc(100, 0x20), Buffer.from('%PDF-1.4')])), null);
  assert.equal(documentKindProblem('a.xlsx', zip), null);
  assert.match(documentKindProblem('a.png', zip), /không phải ảnh thật/);
  assert.match(documentKindProblem('a.jpeg', Buffer.from('TEST chữ')), /không phải ảnh thật/);
  assert.match(documentKindProblem('a.pdf', Buffer.from('TEST chữ')), /không phải PDF thật/);
  const before = await prisma.sourceReceipt.count();
  await assert.rejects(() => intakeService().processUpload(zip, 'bang-gia.png', 'image/png', 'ANH TEST DOI DUOI'), /không phải ảnh thật/);
  await assert.rejects(() => intakeService().processUpload(Buffer.from('TEST'), 'bang-gia.pdf', 'application/pdf', 'ANH TEST DOI DUOI'), /không phải PDF thật/);
  assert.equal(await prisma.sourceReceipt.count(), before);
});
test('upload .xls cũ báo rõ và không lưu gì', async () => {
  const before = await prisma.sourceReceipt.count();
  const xls = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  await assert.rejects(() => intakeService().processUpload(xls, 'MKLOG.xls', 'application/vnd.ms-excel'), /\.xlsx/);
  assert.equal(await prisma.sourceReceipt.count(), before);
});
test('Excel nén hỏng (khai sai kích thước giải nén) báo file hỏng, 400, không tạo bảng giá', async () => {
  const z = new AdmZip();
  z.addFile('[Content_Types].xml', Buffer.from('<Types/>'));
  z.addFile('xl/workbook.xml', Buffer.from('<workbook><sheets><sheet name="S" sheetId="1"/></sheets></workbook>'));
  z.addFile('xl/worksheets/sheet1.xml', Buffer.alloc(2 * 1024 * 1024, 0x20));
  const b = z.toBuffer();
  // Sửa kích thước khai báo của sheet1 thành 100 byte (local header + central directory): giải nén thật ra 2 MB
  const name = Buffer.from('xl/worksheets/sheet1.xml');
  for (let o = 0; (o = b.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), o)) >= 0; o += 4) {
    if (b.subarray(o + 30, o + 30 + b.readUInt16LE(o + 26)).equals(name)) b.writeUInt32LE(100, o + 22);
  }
  for (let o = 0; (o = b.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), o)) >= 0; o += 4) {
    if (b.subarray(o + 46, o + 46 + b.readUInt16LE(o + 28)).equals(name)) b.writeUInt32LE(100, o + 24);
  }
  // Phiếu nhận file gốc vẫn được lưu như mọi lần nạp (lưu trữ bất biến); chỉ không được có bảng giá
  const before = await prisma.candidateBatch.count();
  await assert.rejects(
    () => intakeService().processUpload(b, 'hong.xlsx', XLSX, 'MKLOG'),
    (e) => e.getStatus?.() === 400 && /bị hỏng/.test(e.message),
  );
  assert.equal(await prisma.candidateBatch.count(), before);
});
test('đại lý không nhận ra thì bị hỏi lại; "VIETNAM" không bị nhận là Nam Đế', async () => {
  const csv = Buffer.from('weight,rate\n1,100000\n');
  await assert.rejects(() => intakeService().processUpload(csv, 'VIETNAM DELIVERY.csv', 'text/csv'), /Không nhận ra nhà cung cấp/);
  assert.equal(toPartnerCode('Đại Phát Express'), 'DAI_PHAT_EXPRESS');
  const created = await intakeService().processUpload(Buffer.from('weight,rate\n2,200000\n'), 'gia.csv', 'text/csv', 'Đại Phát Express');
  const receipt = await prisma.sourceReceipt.findFirst({ where: { partnerId: 'DAI_PHAT_EXPRESS' } });
  assert.equal(receipt.partnerName, 'Đại Phát Express');
  assert(created.batchId);
});
test('F144: tên nhà cung cấp gõ tay không có chữ Latin/số thì hỏi lại, không đoán từ tên file', async () => {
  const before = await prisma.sourceReceipt.count();
  // Tên file có "SPT" nhưng người dùng đã gõ tên nhà cung cấp khác (chữ Hán, dữ liệu TEST)
  await assert.rejects(
    () => intakeService().processUpload(Buffer.from('weight,rate\n3,300000\n'), 'SPT gia.csv', 'text/csv', '测试物流'),
    (e) => e.getStatus?.() === 400 && /测试物流/.test(e.message) && /A–Z/.test(e.message),
  );
  assert.equal(await prisma.sourceReceipt.count(), before);
});
test('F79 hai tên dài chỉ giống phần đầu không bị gộp làm một nhà cung cấp', async () => {
  const first = 'Công ty TNHH Giao nhận Quốc tế Thử Nghiệm Một';
  const other = 'Công ty TNHH Giao nhận Quốc tế Thử Nghiệm Hai';
  assert.equal(toPartnerCode(first), toPartnerCode(other), 'mã cắt 32 ký tự trùng nhau');
  const code = toPartnerCode(first);
  await intakeService().processUpload(Buffer.from('weight,rate\n2,210000\n'), 'mot.csv', 'text/csv', first);
  await assert.rejects(
    () => intakeService().processUpload(Buffer.from('weight,rate\n2,220000\n'), 'hai.csv', 'text/csv', other),
    (e) => e.getStatus?.() === 400 && e.message.includes(first) && /trùng mã/.test(e.message),
  );
  assert.equal(await prisma.sourceReceipt.count({ where: { partnerId: code } }), 1);
  // Chọn lại từ danh sách (gửi mã) hoặc gõ lại đúng tên cũ thì vẫn là nhà cung cấp đó
  await intakeService().processUpload(Buffer.from('weight,rate\n2,230000\n'), 'ba.csv', 'text/csv', code);
  await intakeService().processUpload(Buffer.from('weight,rate\n2,240000\n'), 'bon.csv', 'text/csv', first.toUpperCase());
  const names = await prisma.sourceReceipt.findMany({ where: { partnerId: code }, select: { partnerName: true } });
  assert.deepEqual([...new Set(names.map((n) => n.partnerName))], [first]);

  // Tài liệu hướng dẫn chọn nhà cung cấp theo tên cũng không gộp; gõ mã thường vẫn khớp
  const { resolvePartnerCode } = require('../../src/domain/partner-code');
  const known = [{ id: code, name: first }];
  assert.equal(resolvePartnerCode(other, known).similar, first);
  assert.deepEqual(resolvePartnerCode(first, known), { code, name: first });
  assert.equal(resolvePartnerCode(code.toLowerCase(), known).code, code);
  assert.equal(resolvePartnerCode('dhl', []).similar, undefined);
});
test('F80 tên nhà cung cấp gửi kèm file quá 120 ký tự bị từ chối', () => {
  const { assertPartnerParam } = require('../../src/modules/intake/intake.controller');
  assert.throws(() => assertPartnerParam('X'.repeat(121)), (e) => e.getStatus?.() === 400 && /tối đa 120/.test(e.message));
  assert.doesNotThrow(() => assertPartnerParam('X'.repeat(120)));
  assert.doesNotThrow(() => assertPartnerParam(undefined));
});
test('file không có dòng giá nào thì báo rõ, không tạo bảng giá rỗng', async () => {
  const batches = await prisma.candidateBatch.count();
  await assert.rejects(
    () => intakeService().processUpload(Buffer.from('ghi chu\nxin chao\n'), 'khong-co-gia.csv', 'text/csv', 'MKLOG'),
    /Không đọc được dòng giá nào/,
  );
  assert.equal(await prisma.candidateBatch.count(), batches);
});
test('upload thật: câu hỏi bắt buộc có ngay, ô chưa đọc bị hỏi, duyệt thẳng bị chặn', needsRealFiles, async () => {
  const tn = path.resolve(root, '../tn');
  const buffer = fs.readFileSync(path.join(tn, 'MKLOG.xlsx'));
  const result = await intakeService().processUpload(buffer, 'MKLOG.xlsx', XLSX);
  const questions = await prisma.clarificationQuestion.findMany({ where: { batchId: result.batchId, status: 'OPEN' } });
  assert(questions.some((q) => q.severity === 'BLOCKER'));
  // Câu quy tắc phải có ngay lúc nạp, để skill của đại lý kịp trả lời hộ
  assert(questions.some((q) => q.questionKey.startsWith('RULE_')), 'câu quy tắc tính giá phải có ngay sau khi nạp');
  const unread = questions.find((q) => q.questionKey === 'UNREAD_CELLS:YẾN BẢO HIỂM');
  assert.equal(unread.severity, 'BLOCKER');
  assert.match(unread.contextVi, /N4=1000000/);
  const rules = await prisma.surchargeRule.findMany({ where: { receipt: { batches: { some: { id: result.batchId } } } } });
  assert(rules.length > 0 && rules.every((r) => ['PENDING_REVIEW', 'NEED_REVIEW', 'HOLD'].includes(r.ruleStatus)));
  await assert.rejects(() => candidate.approveBatch(result.batchId, 'QA'));
  assert(fs.existsSync(storageDir));

  // Quy tắc tính giá theo sheet: bảng đầu tiên của đại lý nên mọi sheet có giá đều mới và khóa
  const view = await skill.listSheetRules(result.batchId);
  assert(view.editable && view.total > 1 && view.done === 0);
  assert(view.locked > 1 && view.sheets.every((s) => s.locked === s.is_new));
  const [first, second] = view.sheets.filter((s) => s.locked);
  const pick = (q) => q.options.find((o) => o.value !== 'ASK_SUPPLIER').value;
  const res = await skill.answerMany(result.batchId, [
    ...first.questions.map((q) => ({ question_id: q.id, selected_option_value: pick(q) })),
    { question_id: 'khong-co', selected_option_value: 'STEP_1' },
  ]);
  assert.equal(res.answered, first.questions.length);
  assert.equal(res.failed.length, 1, 'câu sai không làm hỏng các câu khác');
  const after = await skill.listSheetRules(result.batchId);
  const done = after.sheets.find((s) => s.sheet === first.sheet);
  assert.equal(done.status, 'DONE');
  assert.equal(done.locked, false);
  assert.equal(after.locked, view.locked - 1);
  assert(done.questions.every((q) => q.chosen_value === pick(q)), 'nhớ lựa chọn để hiện lại');
  assert.notEqual(after.sheets.find((s) => s.sheet === second.sheet).status, 'DONE');
});
test('đối soát báo dòng "Envelope" của SPT và các ô bỏ sót của KANGO', needsRealFiles, () => {
  const spt = parseSample('SPT').unreadCells.find((u) => u.sheetName === 'UPS - Duoi 21kg');
  assert(spt.sample.some((c) => c.cellAddress === 'B12'));
  const kango = parseSample('KANGO').unreadCells;
  assert(kango.find((u) => u.sheetName === 'UPS VN - CÒN LẠI').sample.some((c) => c.cellAddress === 'P53'));
  // Sheet mã vùng xa mà không đọc được dòng nào không được im lặng: phải thành câu hỏi
  assert(kango.some((u) => u.sheetName === 'CHECK VSVX UPS VN' && u.kind === 'ZONE' && u.count > 1000));
});

test('dữ liệu cũ: quy tắc "APPROVED" không có người duyệt phải được xem lại', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const legacy = await addRule(id, { ruleStatus: 'APPROVED', ruleCategory: 'MANDATORY_FEE', commodityCode: 'LEGACY' });
  const spare = await addRule(id, { ruleStatus: 'APPROVED', ruleCategory: 'COMMODITY', commodityCode: 'SPARE' });
  const preview = await simulate(id, { batchId: id });
  assert.equal(preview.level3_final_allin, 100000);
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), /cần kiểm/);
  await candidate.reviewSurchargeRule(legacy.id, { rule_status: 'APPROVED', reviewer_name: 'QA' });
  await candidate.approveBatch(id, 'QA');
  await candidate.activateBatch(id, 'QA');
  assert.equal((await prisma.surchargeRule.findUnique({ where: { id: legacy.id } })).ruleStatus, 'ACTIVE');
  // Khoản duyệt khi cần không ai duyệt thì không được theo bảng lên dùng
  assert.equal((await ruleOf(spare.id)).ruleStatus, 'PENDING_REVIEW');
});

// ---------- Luồng duyệt ----------
test('bảng tra mã vùng cũ không chặn duyệt; vùng xa có tiền chưa ai duyệt thì chặn và phải hiện ra', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const legacy = { ruleStatus: 'APPROVED', surchargeUnit: 'ZONE_MAP', surchargeAmount: 0 };
  await addRule(id, { ...legacy, ruleCategory: 'ZIP_ZONE_MAP', commodityCode: 'MAP' });
  const remote = await addRule(id, {
    ruleStatus: 'APPROVED', ruleCategory: 'REMOTE_ZIPCODE', commodityCode: 'REMOTE', surchargeAmount: 500000,
  });
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), /Còn 1 mã vùng xa/);
  // Hiện ra thành câu hỏi theo nhóm, không liệt kê từng mã
  const summary = await intakeService().getBatchSummary(id);
  assert.equal(summary.mandatory_surcharges.filter((r) => r.rule_status === 'NEED_REVIEW').length, 0);
  const { questions } = await skill.syncAndListClarifications(id);
  assert.equal(questions.filter((q) => q.category === 'REMOTE_ZIP' && q.status === 'OPEN').length, 1);
  const clone = await candidate.cloneRevision(id);
  // F256: bản chỉnh sửa sửa được mọi ô, câu báo không nói riêng PPXD
  assert.match(clone.message, /^Đã tạo Bản v\d+ \(Chờ duyệt\) với \d+ dòng để chỉnh sửa\.$/);
  const batch = await prisma.candidateBatch.findUnique({ where: { id: clone.id } });
  const copied = await prisma.surchargeRule.findFirst({ where: { receiptId: batch.receiptId, commodityCode: 'MAP' } });
  assert.equal(copied.ruleStatus, 'PENDING_REVIEW');
  await answer(id, questions.find((q) => q.category === 'REMOTE_ZIP').id, 'APPROVE_AS_READ');
  await candidate.approveBatch(id, 'QA');
});

const ruleOf = (id) => prisma.surchargeRule.findUnique({ where: { id } });

test('còn khoản cần kiểm thì không chốt duyệt; giữ lại (HOLD) thì được', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const rule = await addRule(id, { ruleStatus: 'NEED_REVIEW', ruleCategory: 'MANDATORY_FEE', commodityCode: 'FLOW1' });
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), /cần kiểm/);
  await candidate.reviewSurchargeRule(rule.id, { rule_status: 'HOLD', reviewer_name: 'QA' });
  await candidate.approveBatch(id, 'QA');
});

test('bảng đã chốt duyệt thì không sửa được quy tắc', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const rule = await addRule(id, { ruleStatus: 'HOLD', ruleCategory: 'MANDATORY_FEE', commodityCode: 'FLOW2' });
  await candidate.approveBatch(id, 'QA');
  await assert.rejects(() => candidate.reviewSurchargeRule(rule.id, { rule_status: 'APPROVED' }), /Nhân bản/);
});

test('nhân bản giữ nguyên HOLD, cần kiểm và các câu hỏi', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const held = await addRule(id, { ruleStatus: 'HOLD', commodityCode: 'HELD' });
  await addRule(id, { ruleStatus: 'NEED_REVIEW', commodityCode: 'UNSEEN' });
  await addRule(id, { ruleStatus: 'APPROVED', verifiedBy: 'QA', commodityCode: 'SEEN' });
  await addQuestion(id);
  const clone = await candidate.cloneRevision(id);
  const cloneId = clone.new_batch_id || clone.batch_id || clone.id;
  const batch = await prisma.candidateBatch.findUnique({ where: { id: cloneId } });
  const rules = await prisma.surchargeRule.findMany({ where: { receiptId: batch.receiptId } });
  const statusOf = (code) => rules.find((r) => r.commodityCode === code).ruleStatus;
  assert.deepEqual([statusOf('HELD'), statusOf('UNSEEN'), statusOf('SEEN')], ['HOLD', 'NEED_REVIEW', 'APPROVED']);
  assert.equal(rules.find((r) => r.commodityCode === 'SEEN').verifiedBy, 'QA');
  assert.equal(await prisma.clarificationQuestion.count({ where: { batchId: cloneId } }), 1);
  await assert.rejects(() => candidate.approveBatch(cloneId, 'QA'));
  assert.equal((await ruleOf(held.id)).ruleStatus, 'HOLD');
});

test('F274: bảng đã có bản chỉnh sửa đang chờ duyệt thì không tạo thêm bản song song', async () => {
  const id = await seedBatch('ACTIVE');
  const first = await candidate.cloneRevision(id);
  const counts = async () => ({ receipts: await prisma.sourceReceipt.count(), batches: await prisma.candidateBatch.count(),
    rules: await prisma.surchargeRule.count() });
  const before = await counts();
  await assert.rejects(() => candidate.cloneRevision(id), /đã có bản v2 đang sửa, chưa duyệt/);
  assert.deepEqual(await counts(), before, 'bị chặn thì không để lại phiếu nhận hay bảng nào');
  // Bản nạp mới cùng file (mã không theo dạng <gốc>-REV<n>-<6 ký tự>) không chặn
  const upload = randomUUID();
  await prisma.sourceReceipt.create({ data: { id: upload, receiptCode: upload, partnerId: id, partnerName: 'TEST',
    channel: 'TEST', receivedAt: '2026-12-06', sourceFilename: 'test.xlsx', fileSha256: upload, fileSizeBytes: 1, intakeStatus: 'PARSED' } });
  await prisma.candidateBatch.create({ data: { id: upload, receiptId: upload, batchCode: `${id}-REVIEW-TEST`, parserVersion: 'test',
    batchStatus: 'PENDING_REVIEW', totalRowsExtracted: 1, versionNumber: 9 } });
  // Bản sửa AI chưa đọc được vẫn là bản nháp (từ chối được): vẫn chặn
  await prisma.candidateBatch.update({ where: { id: first.id }, data: { batchStatus: 'AI_UNAVAILABLE' } });
  await assert.rejects(() => candidate.cloneRevision(id), /đã có bản v2 đang sửa, chưa duyệt/);
  // Bản kẹt ở INGESTING (đọc lại bị đứt) không từ chối được: không chặn, kẻo bảng không bao giờ tạo được bản sửa
  await prisma.candidateBatch.update({ where: { id: first.id }, data: { batchStatus: 'INGESTING' } });
  await assert.rejects(() => candidate.rejectBatch(first.id, 'QA'), /không thể từ chối/);
  const unstuck = await candidate.cloneRevision(id);
  assert.match((await prisma.candidateBatch.findUnique({ where: { id: unstuck.id } })).batchCode, new RegExp(`^${id}-REV10-[A-Z0-9]{6}$`));
  await prisma.candidateBatch.update({ where: { id: unstuck.id }, data: { batchStatus: 'REJECTED' } });
  await prisma.candidateBatch.update({ where: { id: first.id }, data: { batchStatus: 'REJECTED' } });
  const again = await candidate.cloneRevision(id);
  const made = await prisma.candidateBatch.findUnique({ where: { id: again.id } });
  assert.match(made.batchCode, new RegExp(`^${id}-REV11-[A-Z0-9]{6}$`));
  // Hai người bấm cùng lúc: người sau thấy bản người trước vừa tạo trong giao dịch cuối thì dừng và dọn phần đã chép
  await prisma.candidateBatch.update({ where: { id: again.id }, data: { batchStatus: 'REJECTED' } });
  const racer = randomUUID();
  const original = prisma.$transaction;
  prisma.$transaction = async (fn, opts) => {
    await prisma.sourceReceipt.create({ data: { id: racer, receiptCode: racer, partnerId: id, partnerName: 'TEST', channel: 'TEST',
      receivedAt: '2026-12-06', sourceFilename: 'test.xlsx', fileSha256: racer, fileSizeBytes: 1, intakeStatus: 'PARSED' } });
    await prisma.candidateBatch.create({ data: { id: racer, receiptId: racer, batchCode: `${id}-REV12-RACE01`, parserVersion: 'test',
      batchStatus: 'PENDING_REVIEW', totalRowsExtracted: 1, versionNumber: 12 } });
    return original.call(prisma, fn, opts);
  };
  const beforeRace = await counts();
  try {
    await assert.rejects(() => candidate.cloneRevision(id), /đã có bản v12 đang sửa, chưa duyệt/);
  } finally {
    prisma.$transaction = original;
  }
  const after = await counts();
  assert.deepEqual(after, { ...beforeRace, receipts: beforeRace.receipts + 1, batches: beforeRace.batches + 1 }, 'chỉ còn bản của người trước');
});

test('F274: không nhân bản chính bản sửa đang chờ duyệt; đại lý mã có chữ REV: file này không chặn file kia', async () => {
  const id = await seedBatch('ACTIVE');
  const draft = await candidate.cloneRevision(id);
  await assert.rejects(() => candidate.cloneRevision(draft.id), /Bản v2 chưa duyệt: làm tiếp trên bản này/);
  // Mã đại lý bắt đầu bằng REV: mã gốc vẫn là cả mã bảng, không cắt còn "BAT"
  const table = async (file) => {
    const t = randomUUID();
    await prisma.sourceReceipt.create({ data: { id: t, receiptCode: t, partnerId: 'REVO_TEST', partnerName: 'TEST',
      channel: 'TEST', receivedAt: '2026-12-05', sourceFilename: file, fileSha256: t, fileSizeBytes: 1, intakeStatus: 'PARSED' } });
    await prisma.candidateBatch.create({ data: { id: t, receiptId: t, batchCode: `BAT-REVO_TEST-V1-${file}`, parserVersion: 'test',
      batchStatus: 'ACTIVE', totalRowsExtracted: 1, versionNumber: 1 } });
    await addItem(t, {});
    return t;
  };
  const a = await table('TEST-a.xlsx');
  const b = await table('TEST-b.xlsx');
  const ra = await candidate.cloneRevision(a);
  const rb = await candidate.cloneRevision(b);
  const codeOf = async (x) => (await prisma.candidateBatch.findUnique({ where: { id: x } })).batchCode;
  assert.match(await codeOf(ra.id), /^BAT-REVO_TEST-V1-TEST-a\.xlsx-REV2-[A-Z0-9]{6}$/);
  assert.match(await codeOf(rb.id), /^BAT-REVO_TEST-V1-TEST-b\.xlsx-REV2-[A-Z0-9]{6}$/);
  await assert.rejects(() => candidate.cloneRevision(a), /đã có bản v2 đang sửa, chưa duyệt/);
});

test('phụ phí nhiều bậc: chặn sửa một số đơn, sửa đúng từng bậc thì có tác dụng', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const rule = await addRule(id, {
    ruleStatus: 'NEED_REVIEW',
    commodityCode: 'TIER',
    surchargeAmount: 300000,
    tiersJson: JSON.stringify({ weightTiers: [{ minKg: 0, maxKg: 20, amount: 300000 }, { minKg: 20, maxKg: null, amount: 500000 }] }),
  });
  await assert.rejects(
    () => candidate.reviewSurchargeRule(rule.id, { rule_status: 'APPROVED', surcharge_amount: 450000 }),
    /nhiều bậc/,
  );
  await assert.rejects(
    () => candidate.reviewSurchargeRule(rule.id, { rule_status: 'APPROVED', tier_amounts: { weight: [1] } }),
    /không khớp/,
  );
  await candidate.reviewSurchargeRule(rule.id, { rule_status: 'APPROVED', tier_amounts: { weight: [450000, 600000] }, reviewer_name: 'QA' });
  const saved = await ruleOf(rule.id);
  assert.deepEqual(JSON.parse(saved.tiersJson).weightTiers.map((t) => t.amount), [450000, 600000]);
  assert.equal(saved.surchargeAmount, 450000);
});

test('sửa được đơn vị, tiền tệ, mức tối thiểu và có ghi vết', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const rule = await addRule(id, { ruleStatus: 'NEED_REVIEW', commodityCode: 'EDIT' });
  await candidate.reviewSurchargeRule(rule.id, {
    rule_status: 'APPROVED', surcharge_unit: 'PER_KG', currency: 'USD', min_surcharge_amount: 10, reviewer_name: 'QA',
  });
  const saved = await ruleOf(rule.id);
  assert.deepEqual([saved.surchargeUnit, saved.currency, saved.minSurchargeAmount], ['PER_KG', 'USD', 10]);
  assert.match(saved.evidenceNotes, /QA .*đơn vị/);
});

test('báo giá nháp được đánh dấu trong bản lưu', async () => {
  const draftId = await seedBatch('PENDING_REVIEW');
  const result = await simulate(draftId, { batchId: draftId });
  const list = await quote.listSnapshots();
  const rows = Array.isArray(list) ? list : list.items || list.snapshots || list.data;
  const drafts = rows.filter((r) => r.is_preview);
  assert(drafts.length > 0, JSON.stringify(result).slice(0, 200));
  assert(drafts.every((r) => r.snapshot_code.startsWith('NHAP-')));
});

test('tên đại lý gần giống đại lý đã có bị hỏi lại', async () => {
  const buffer = Buffer.from('service,zone,weight,price\nX,A,1,100000\n');
  for (const name of ['KANGO EXPRESS', 'M K Log']) {
    await assert.rejects(
      () => intakeService().processUpload(buffer, 'a.csv', 'text/csv', name),
      /gần giống/,
    );
  }
});
test('F82 câu "gần giống" ghi tên nhà cung cấp như trong danh sách, không ghi mã', async () => {
  await intakeService().processUpload(Buffer.from('weight,rate\n2,250000\n'), 'f82.csv', 'text/csv', 'Hàng Thử Gần Giống');
  await assert.rejects(
    () => intakeService().processUpload(Buffer.from('weight,rate\n2,260000\n'), 'f82b.csv', 'text/csv', 'Hàng Thử Gần Giống 2'),
    (e) => /gần giống nhà cung cấp đã có \(Hàng Thử Gần Giống\)/.test(e.message),
  );
});

test('ô giá đơn lẻ: chọn "không phải giá cước" thì bỏ đúng ô đó; payload tự gửi không xóa được gì', needsRealFiles, async () => {
  const batch = await prisma.candidateBatch.findFirst({
    where: { batchStatus: 'PENDING_REVIEW', items: { some: { sourceSheetName: 'UPS', sourceCellAddress: 'R47' } } },
  });
  const question = await prisma.clarificationQuestion.findFirst({
    where: { batchId: batch.id, questionKey: 'VAL:SINGLE_PRICE_CELL:UPS:R47' },
  });
  assert.equal(question.severity, 'BLOCKER');
  const service = new SkillService(prisma, { interpretClarificationAnswer: async () => ({ action: 'UNRESOLVED' }) });
  const count = () => prisma.candidateItem.count({ where: { batchId: batch.id } });
  const before = await count();
  await service.answerClarification(batch.id, question.id, { payload: { sheet_name: 'UPS', cell_address: 'F47' } });
  assert.equal(await count(), before);
  await service.answerClarification(batch.id, question.id, { selected_option_value: 'DROP_PRICE_CELL' });
  assert.equal(await count(), before - 1);
});

test('giá thiếu tiền tệ: chọn USD thì đổi đúng các dòng chưa rõ của sheet đó, có ghi vết; payload tự gửi không đổi được gì', needsRealFiles, async () => {
  const question = await prisma.clarificationQuestion.findFirst({
    where: { questionKey: { startsWith: 'VAL:MISSING_CURRENCY:SEA US:' }, status: 'OPEN' },
  });
  assert(question, 'MKLOG có sheet SEA US thiếu tiền tệ');
  const values = question.suggestedOptionsJson ? JSON.parse(question.suggestedOptionsJson).map((o) => o.value) : [];
  assert(values.includes('CCY_USD') && values.includes('ACK_VAL_OK'), `thiếu đáp án chọn tiền tệ: ${values}`);
  const where = { batchId: question.batchId, sourceSheetName: 'SEA US', currency: 'UNKNOWN' };
  const unknown = await prisma.candidateItem.count({ where });
  assert(unknown > 0);
  const otherSheetsUnknown = await prisma.candidateItem.count({
    where: { batchId: question.batchId, sourceSheetName: { not: 'SEA US' }, currency: 'UNKNOWN' },
  });
  const service = new SkillService(prisma, { interpretClarificationAnswer: async () => ({ action: 'UNRESOLVED' }) });
  await service.answerClarification(question.batchId, question.id, { payload: { sheet_name: 'SEA US', currency: 'USD' } }).catch(() => undefined);
  assert.equal(await prisma.candidateItem.count({ where }), unknown);
  await service.answerClarification(question.batchId, question.id, { selected_option_value: 'CCY_USD' });
  assert.equal(await prisma.candidateItem.count({ where }), 0);
  assert.equal(await prisma.candidateItem.count({ where: { batchId: question.batchId, sourceSheetName: 'SEA US', currency: 'USD' } }), unknown);
  assert.equal(
    await prisma.candidateItem.count({ where: { batchId: question.batchId, sourceSheetName: { not: 'SEA US' }, currency: 'UNKNOWN' } }),
    otherSheetsUnknown,
    'không đụng sheet khác',
  );
  assert.equal(await prisma.candidateEditLog.count({ where: { batchId: question.batchId, fieldName: 'currency', newValue: 'USD' } }), unknown);
});

test('hệ số DIM chưa ghi trong file: có câu hỏi riêng cho từng sheet; chọn 5500 chỉ đổi dòng của sheet đó, có ghi vết; không chọn 5000 thì không đổi gì', needsRealFiles, async () => {
  const question = await prisma.clarificationQuestion.findFirst({
    where: { questionKey: { startsWith: 'VAL:DIM_DIVISOR_UNKNOWN:UPS:' }, status: 'OPEN' },
  });
  assert(question, 'sheet UPS của MKLOG không ghi hệ số DIM nên phải có câu hỏi');
  assert.equal(question.severity, 'RECOMMENDED');
  const values = JSON.parse(question.suggestedOptionsJson).map((o) => o.value);
  assert(['DIM_5000', 'DIM_5500', 'DIM_6000', 'ACK_VAL_OK'].every((v) => values.includes(v)), `thiếu đáp án DIM: ${values}`);
  const seaSheetQuestions = await prisma.clarificationQuestion.count({
    where: { batchId: question.batchId, questionKey: { startsWith: 'VAL:DIM_DIVISOR_UNKNOWN:SEA' } },
  });
  assert.equal(seaSheetQuestions, 0, 'sheet đường biển không hỏi DIM');
  const sheetWhere = { batchId: question.batchId, sourceSheetName: 'UPS' };
  const total = await prisma.candidateItem.count({ where: { ...sheetWhere, dimDivisor: 5000 } });
  const otherDim = await prisma.candidateItem.count({ where: { batchId: question.batchId, sourceSheetName: { not: 'UPS' }, dimDivisor: 5500 } });
  assert(total > 0);
  const service = new SkillService(prisma, { interpretClarificationAnswer: async () => ({ action: 'UNRESOLVED' }) });
  await service.answerClarification(question.batchId, question.id, { payload: { sheet_name: 'UPS', dim_divisor: 5500 } }).catch(() => undefined);
  assert.equal(await prisma.candidateItem.count({ where: { ...sheetWhere, dimDivisor: 5500 } }), 0, 'payload tự gửi không đổi được');
  await service.answerClarification(question.batchId, question.id, { selected_option_value: 'DIM_5500' });
  assert.equal(await prisma.candidateItem.count({ where: { ...sheetWhere, dimDivisor: 5500 } }), total);
  assert.equal(await prisma.candidateItem.count({ where: { batchId: question.batchId, sourceSheetName: { not: 'UPS' }, dimDivisor: 5500 } }), otherDim, 'không đụng sheet khác');
  assert.equal(await prisma.candidateEditLog.count({ where: { batchId: question.batchId, fieldName: 'dim_divisor', newValue: '5500' } }), total);
});

test('câu gõ tay: xem trước không ghi gì; ghi dùng đúng cách hiểu đã xem (không hỏi AI lại); mã sai bị từ chối', async () => {
  const question = await prisma.clarificationQuestion.findFirst({
    where: { category: 'FUEL', status: 'OPEN', targetSheet: { not: null } },
  });
  assert(question, 'có câu hỏi PPXD đang mở');
  let calls = 0;
  const answers = [
    { action: 'SET_FUEL', fuel_status: 'EXCL', fuel_rate_percent: 18, summary_vi: 'PPXD thu thêm 18%' },
    { action: 'SET_FUEL', fuel_status: 'INCLUDED', fuel_rate_percent: 0, summary_vi: 'PPXD đã gồm' },
  ];
  const service = new SkillService(prisma, { interpretClarificationAnswer: async () => answers[calls++ < 2 ? 0 : 1] });
  const where = { batchId: question.batchId, sourceSheetName: question.targetSheet };
  const snapshot = async () => JSON.stringify(await prisma.candidateItem.findMany({ where, select: { id: true, fuelStatus: true, fuelRatePercent: true }, orderBy: { id: 'asc' } }));
  const before = await snapshot();
  const view = await service.answerClarification(question.batchId, question.id, { free_text_answer: 'thu thêm 18%', preview: true });
  assert.equal(view.preview, true);
  assert.match(view.summary_vi, /18%/);
  assert.equal(await snapshot(), before, 'xem trước không được ghi gì');
  assert.equal((await prisma.clarificationQuestion.findUnique({ where: { id: question.id } })).status, 'OPEN');
  await assert.rejects(
    () => service.answerClarification(question.batchId, question.id, { free_text_answer: 'thu thêm 18%', preview_token: 'khong-co-that' }),
    /hết hạn hoặc không khớp/,
  );
  await assert.rejects(
    () => service.answerClarification(question.batchId, question.id, { free_text_answer: 'câu khác', preview_token: view.preview_token }),
    /hết hạn hoặc không khớp/,
  );
  const view2 = await service.answerClarification(question.batchId, question.id, { free_text_answer: 'thu thêm 18%', preview: true });
  await service.answerClarification(question.batchId, question.id, { free_text_answer: 'thu thêm 18%', preview_token: view2.preview_token });
  assert.equal(calls, 2, 'chỉ hai lần xem trước gọi AI; lần ghi không gọi thêm');
  const rows = await prisma.candidateItem.findMany({ where });
  assert(rows.some((r) => r.fuelStatus === 'EXCL' && r.fuelRatePercent === 18), 'ghi đúng cách hiểu đã xem (EXCL 18%)');
  assert(!rows.some((r) => r.fuelStatus === 'INCLUDED' && r.fuelRatePercent === 0 && !before.includes(r.id)), 'không dùng câu trả lời thứ hai của AI');
});

test('báo giá từ bảng đã áp dụng ra đúng giá trong bảng (mẫu mỗi sheet của MKLOG), kèm nguồn ô', needsRealFiles, async () => {
  const batch = await prisma.candidateBatch.findFirst({
    where: { items: { some: { sourceSheetName: 'UPS', sourceCellAddress: 'I7' } } },
  });
  assert(batch, 'có đợt MKLOG');
  // Giả định người duyệt đã trả lời hết PPXD/VAT và duyệt phụ phí: chỉ để thử đường báo giá
  await prisma.candidateItem.updateMany({
    where: { batchId: batch.id, fuelStatus: 'UNKNOWN' },
    data: { fuelStatus: 'INCLUDED', fuelRatePercent: 0 },
  });
  await prisma.candidateItem.updateMany({
    where: { batchId: batch.id, vatStatus: { in: ['UNKNOWN'] } },
    data: { vatStatus: 'INCLUDED' },
  });
  const zipKinds = ['ZIP_ZONE_MAP', 'REMOTE_ZIPCODE'];
  await prisma.surchargeRule.updateMany({
    where: { receiptId: batch.receiptId, ruleCategory: { notIn: zipKinds }, ruleStatus: { in: ['PENDING_REVIEW', 'NEED_REVIEW', 'APPROVED'] } },
    data: { ruleStatus: 'HOLD' },
  });
  await prisma.surchargeRule.updateMany({
    where: { receiptId: batch.receiptId, ruleCategory: { in: zipKinds } },
    data: { ruleStatus: 'ACTIVE' },
  });
  // Sheet mới còn câu quy tắc tính giá chưa chốt thì bị khóa: coi như đã chốt giữ cách tính của file
  await prisma.clarificationQuestion.updateMany({
    where: { batchId: batch.id, questionKey: { startsWith: 'RULE_' } },
    data: { status: 'ANSWERED', answerPayloadJson: '{}' },
  });
  await prisma.candidateBatch.update({ where: { id: batch.id }, data: { batchStatus: 'ACTIVE', effectiveFrom: '2020-01-01' } });
  const items = await prisma.candidateItem.findMany({
    where: { batchId: batch.id, currency: 'VND', rateUnit: 'PER_SHIPMENT', weightFrom: { gt: 0 } },
  });
  const bySheet = new Map();
  for (const item of items) bySheet.set(item.sourceSheetName, [...(bySheet.get(item.sourceSheetName) || []), item]);
  assert(bySheet.size >= 3, 'có nhiều sheet cước theo kiện');
  let checked = 0;
  const wrong = [];
  const reasons = new Set();
  for (const [sheet, list] of bySheet) {
    const step = Math.max(1, Math.floor(list.length / 6));
    for (let k = 0; k < list.length; k += step) {
      const item = list[k];
      const q = await quote.simulateQuote({
        partnerId: 'MKLOG', batchId: batch.id, serviceCode: item.serviceCode, region: item.regionCode, weightKg: item.weightFrom,
        destinationZip: '90001',
      });
      if (!q.is_quotable) { reasons.add(String(q.unquotable_reason || q.quote_status).slice(0, 140)); continue; } // bị chặn vì lý do khác (ZIP, bậc giá...) thì không phải giá sai
      checked++;
      const base = (q.breakdown || []).find((b) => b.code === 'BASE_FREIGHT');
      assert(base && /Ô [A-Z]+\d+/.test(base.source_ref || ''), `${sheet}!${item.sourceCellAddress} thiếu nguồn ô trong báo giá`);
      // Sheet chia vùng theo ZIP: engine có thể chọn cột vùng khác với cột đã yêu cầu → so với đúng ô mà báo giá dẫn nguồn
      const cited = /Ô ([A-Z]+\d+)/.exec(base.source_ref)[1];
      const src = list.find((x) => x.sourceCellAddress === cited) || (await prisma.candidateItem.findFirst({ where: { batchId: batch.id, sourceSheetName: sheet, sourceCellAddress: cited } }));
      assert(src, `${sheet}!${cited} (ô nguồn của báo giá) không có trong bảng giá`);
      if (q.level1_raw_rate !== src.baseRate && !(q.breakdown || []).some((b) => b.code === 'PRICE_DROP_FLOOR')) {
        wrong.push(`${sheet}!${cited} bảng=${src.baseRate} báo=${q.level1_raw_rate}`);
      }
    }
  }
  assert(checked >= 15, `quá ít báo giá kiểm được (${checked}); lý do bị chặn: ${[...reasons].join(' | ')}`);
  assert.deepEqual(wrong, [], `báo giá lệch bảng giá: ${wrong.slice(0, 5).join(' ; ')}`);

  // Bảng đã áp dụng: không sinh câu quy tắc mới (không tự khóa lại), nhưng câu đang có vẫn chốt được
  const ruleKeys = async () => (await prisma.clarificationQuestion.findMany({ where: { batchId: batch.id, questionKey: { startsWith: 'RULE_' } } })).length;
  const before = await ruleKeys();
  await prisma.clarificationQuestion.deleteMany({ where: { batchId: batch.id, questionKey: 'RULE_WEIGHT_STEP:UPS' } });
  await skill.syncAndListClarifications(batch.id);
  assert.equal(await ruleKeys(), before - 1);
  const late = await prisma.clarificationQuestion.findFirst({ where: { batchId: batch.id, questionKey: 'RULE_WEIGHT_STEP:AIR US' } });
  await skill.answerClarification(batch.id, late.id, { selected_option_value: 'STEP_1', editor_name: 'QA' });
  const usBand = await prisma.candidateItem.findFirst({ where: { batchId: batch.id, sourceSheetName: 'AIR US', rateUnit: 'PER_KG', weightFrom: { gte: 20 } } });
  assert.equal(usBand.weightStep, 1);
});

// ---------- Ba ràng buộc giữ liệu chính xác ----------
const answer = (batchId, questionId, value) =>
  skill.answerClarification(batchId, questionId, { selected_option_value: value, editor_name: 'QA' });

test('không tự duyệt thay: khoản có tiền phải có người chốt, ghi chú không tiền không được gắn tên người duyệt', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const money = await addRule(id, { ruleStatus: 'PENDING_REVIEW', ruleCategory: 'MANDATORY_FEE', commodityCode: 'MONEY' });
  const note = await addRule(id, { ruleStatus: 'PENDING_REVIEW', ruleCategory: 'CONDITION_NOTE', commodityCode: 'NOTE', surchargeAmount: 0 });
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), /Còn 1 phụ phí/);
  await candidate.reviewSurchargeRule(money.id, { rule_status: 'APPROVED', reviewer_name: 'QA' });
  await candidate.approveBatch(id, 'QA');
  const noted = await ruleOf(note.id);
  assert.deepEqual([noted.ruleStatus, noted.verifiedBy], ['APPROVED', null]);
});

test('chưa biết PPXD: chọn giữ khóa thì dữ liệu giữ UNKNOWN, không ra báo giá và chưa duyệt được tới khi đại lý trả lời', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { fuelStatus: 'UNKNOWN' } });
  const questions = await skill.syncAndListClarifications(id);
  for (const q of questions.questions.filter((x) => x.status === 'OPEN' && x.question_key !== 'SHEET_FUEL:TEST')) {
    await prisma.clarificationQuestion.update({ where: { id: q.id }, data: { status: 'SKIPPED' } });
  }
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), /câu hỏi bắt buộc|chưa xác minh/);
  const fuel = questions.questions.find((x) => x.question_key === 'SHEET_FUEL:TEST');
  assert(fuel.suggested_options.some((o) => o.value === 'FUEL_HOLD'));
  await answer(id, fuel.id, 'FUEL_HOLD');
  const item = await prisma.candidateItem.findFirst({ where: { batchId: id } });
  assert.equal(item.fuelStatus, 'UNKNOWN');
  const result = await simulate(id, { batchId: id });
  assert.equal(result.is_quotable, false);
  assert.match(result.unquotable_reason, /PPXD/);
  // Chưa rõ thì không duyệt; đại lý trả lời rồi sửa câu đó thì duyệt được
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), /chờ đại lý trả lời PPXD/);
  await answer(id, fuel.id, 'FUEL_INCLUDED');
  await candidate.approveBatch(id, 'QA');
});

test('chưa rõ VAT: chọn hỏi đại lý thì dữ liệu giữ UNKNOWN, không ra báo giá và chưa duyệt được', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { vatStatus: 'UNKNOWN', vatRatePercent: null } });
  const questions = await skill.syncAndListClarifications(id);
  for (const q of questions.questions.filter((x) => x.status === 'OPEN' && x.question_key !== 'SHEET_VAT:TEST')) {
    await prisma.clarificationQuestion.update({ where: { id: q.id }, data: { status: 'SKIPPED' } });
  }
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), /câu hỏi bắt buộc|chưa xác minh/);
  const vat = questions.questions.find((x) => x.question_key === 'SHEET_VAT:TEST');
  assert(vat.suggested_options.some((o) => o.value === 'VAT_HOLD'));
  await answer(id, vat.id, 'VAT_HOLD');
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), /chờ đại lý trả lời VAT/);
  const item = await prisma.candidateItem.findFirst({ where: { batchId: id } });
  assert.equal(item.vatStatus, 'UNKNOWN');
  const result = await simulate(id, { batchId: id });
  assert.equal(result.is_quotable, false);
  assert.match(result.unquotable_reason, /VAT/);
});

for (const [tax, key, holdValue, setTo, field] of [
  ['PPXD', 'SHEET_FUEL:TEST', 'FUEL_HOLD', 'FUEL_INCLUDED', 'fuelStatus'],
  ['VAT', 'SHEET_VAT:TEST', 'VAT_HOLD', 'VAT_INCLUDED', 'vatStatus'],
]) {
  test(`F43: đổi câu ${tax} từ "đã gồm" sang "chưa rõ – giữ khóa" thì dòng giá quay về chưa rõ và không ra báo giá`, async () => {
    const id = await seedBatch('PENDING_REVIEW');
    await prisma.candidateItem.updateMany({
      where: { batchId: id },
      data: field === 'fuelStatus' ? { fuelStatus: 'UNKNOWN', fuelRatePercent: null } : { vatStatus: 'UNKNOWN', vatRatePercent: null },
    });
    const questions = await skill.syncAndListClarifications(id);
    for (const q of questions.questions.filter((x) => x.status === 'OPEN' && x.question_key !== key)) {
      await prisma.clarificationQuestion.update({ where: { id: q.id }, data: { status: 'SKIPPED' } });
    }
    const q = questions.questions.find((x) => x.question_key === key);
    await answer(id, q.id, setTo);
    assert.equal((await prisma.candidateItem.findFirst({ where: { batchId: id } }))[field], 'INCLUDED');
    await answer(id, q.id, holdValue);
    const item = await prisma.candidateItem.findFirst({ where: { batchId: id } });
    assert.equal(item[field], 'UNKNOWN');
    await assert.rejects(() => candidate.approveBatch(id, 'QA'), /chờ đại lý trả lời/);
    const result = await simulate(id, { batchId: id });
    assert.equal(result.is_quotable, false);
    assert.match(result.unquotable_reason, new RegExp(tax));
  });
}

test('F47: câu VAT hệ thống đã xác định từ file, sửa sang "chưa rõ – giữ khóa" thì sheet bị khóa, không ra báo giá', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { vatStatus: 'EXCL', vatRatePercent: 8 } });
  const questions = await skill.syncAndListClarifications(id);
  const vat = questions.questions.find((x) => x.question_key === 'SHEET_VAT:TEST');
  assert.equal(vat.status, 'ANSWERED');
  // F42: câu tự chốt từ file mang luôn câu trả lời của file, để màn sửa chọn sẵn đúng đáp án
  assert.deepEqual(vat.answer_payload, { vat_status: 'EXCL', vat_rate_percent: 8 });
  assert.match(vat.question_vi, /file đã ghi rõ VAT/, 'câu đã chốt từ file không được ghi là chưa rõ');
  for (const q of questions.questions.filter((x) => x.status === 'OPEN')) {
    await prisma.clarificationQuestion.update({ where: { id: q.id }, data: { status: 'SKIPPED' } });
  }
  await answer(id, vat.id, 'VAT_HOLD');
  assert.equal((await prisma.candidateItem.findFirst({ where: { batchId: id } })).vatStatus, 'UNKNOWN');
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), /chờ đại lý trả lời VAT/);
  const result = await simulate(id, { batchId: id });
  assert.equal(result.is_quotable, false);
  assert.match(result.unquotable_reason, /VAT/);
});

test('Basic All-in: chỉ cộng phụ phí bắt buộc đã duyệt, phí có điều kiện và phí chưa duyệt không cộng; thiếu VAT thì ghi lý do', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  // VAT 10%, không dùng 8%: mức giảm 8% hết hạn 31/12/2026, từ 01/01/2027 giá cộng 8% bị khóa theo ngày chạy test
  await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { vatStatus: 'EXCL', vatRatePercent: 10 } });
  await addRule(id, { ruleCategory: 'MANDATORY_FEE', chargeScope: 'SHIPMENT', ruleStatus: 'APPROVED', commodityCode: 'DOC', commodityNameVi: 'Phí chứng từ', surchargeAmount: 30000 });
  await addRule(id, { ruleCategory: 'MANDATORY_FEE', chargeScope: 'SHIPMENT', ruleStatus: 'PENDING_REVIEW', commodityCode: 'NEW', surchargeAmount: 50000 });
  await addRule(id, { ruleCategory: 'COMMODITY', ruleStatus: 'APPROVED', commodityCode: 'BATTERY', surchargeAmount: 90000 });
  const r = await quote.basicAllin(id);
  assert.equal(r.selected, id);
  const [row] = r.rows;
  assert.deepEqual([row.base, row.fuel, row.other], [100000, 0, 30000]);
  assert.equal(row.vat, 13000);
  assert.equal(row.allin, 143000);
  assert.deepEqual(r.fees_used, ['Phí chứng từ']);
  assert.equal(r.fees_pending, 1);
  await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { vatStatus: 'UNKNOWN', vatRatePercent: null } });
  const locked = (await quote.basicAllin(id)).rows[0];
  assert.equal(locked.allin, null);
  assert.match(locked.lock_reason, /VAT/);
});

test('F294: Basic All-in quy đổi phụ phí bắt buộc ghi USD, không coi là VND', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { vatStatus: 'EXCL', vatRatePercent: 10 } });
  const before = await prisma.fxRateConfig.findUnique({ where: { currency: 'USD' } });
  await prisma.fxRateConfig.upsert({
    where: { currency: 'USD' },
    create: { id: randomUUID(), currency: 'USD', rateToVnd: 25000, isActive: 1, updatedBy: 'TEST' },
    update: { rateToVnd: 25000, isActive: 1 },
  });
  try {
    await addRule(id, { ruleCategory: 'MANDATORY_FEE', chargeScope: 'SHIPMENT', ruleStatus: 'APPROVED', commodityCode: 'DOC', commodityNameVi: 'Phí chứng từ TEST', surchargeAmount: 2, currency: 'USD' });
    const [row] = (await quote.basicAllin(id)).rows;
    assert.equal(row.other, 50000, '2 USD × 25.000 = 50.000 đ, không phải 2 đ');
    assert.equal(row.allin, Math.round((100000 + 50000) * 1.1));
  } finally {
    if (before) await prisma.fxRateConfig.update({ where: { currency: 'USD' }, data: { rateToVnd: before.rateToVnd, isActive: before.isActive } });
    else await prisma.fxRateConfig.delete({ where: { currency: 'USD' } });
  }
});

test('vùng xa đọc được tiền vẫn phải có người duyệt cả nhóm', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const remote = await addRule(id, { ruleStatus: 'PENDING_REVIEW', ruleCategory: 'REMOTE_ZIPCODE', commodityCode: 'ZIP', surchargeAmount: 200000, zoneType: 'DAS', sourceSheetName: 'TEST' });
  const { questions } = await skill.syncAndListClarifications(id);
  const group = questions.find((q) => q.question_key === 'REMOTE_ZIP_GROUP:TEST:DAS');
  assert.equal(group.status, 'OPEN');
  assert.deepEqual(group.suggested_options.map((o) => o.value), ['HOLD_RULE', 'APPROVE_AS_READ']);
  await answer(id, group.id, 'APPROVE_AS_READ');
  const done = await ruleOf(remote.id);
  assert.deepEqual([done.ruleStatus, done.surchargeAmount, done.verifiedBy], ['APPROVED', 200000, 'QA']);
});

test('skill tạo ở dạng Nháp, không thay skill đang chạy, chỉ học đáp án thật', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { vatStatus: 'UNKNOWN' } });
  await addRule(id, { ruleStatus: 'APPROVED', verifiedBy: 'QA', ruleCategory: 'REMOTE_ZIPCODE', commodityCode: 'ZIP' });
  const { questions } = await skill.syncAndListClarifications(id);
  const vat = questions.questions
    ? questions.questions.find((q) => q.question_key === 'SHEET_VAT:TEST')
    : questions.find((q) => q.question_key === 'SHEET_VAT:TEST');
  await answer(id, vat.id, 'VAT_EXCL_8');
  const partnerId = id;
  await prisma.partnerSkill.create({ data: { id: randomUUID(), partnerId, partnerName: 'TEST', skillCode: 'OLD', version: 1,
    status: 'ACTIVE', sheetSignatureJson: '[]', defaultsJson: '{}', sheetOverridesJson: '[]', surchargeTemplatesJson: '[]',
    qaHistoryJson: '[]', skillMarkdown: '', createdBy: 'QA', createdAt: '2026-01-01', updatedAt: '2026-01-01' } });
  const created = await skill.generatePartnerSkillFromBatch(id, 'QA');
  const row = await prisma.partnerSkill.findUnique({ where: { id: created.id } });
  assert.equal(row.status, 'DRAFT');
  assert.equal((await prisma.partnerSkill.findFirst({ where: { partnerId, skillCode: 'OLD' } })).status, 'ACTIVE');
  const [override] = JSON.parse(row.sheetOverridesJson);
  assert.deepEqual([override.vatStatus, override.vatRatePercent], ['EXCL', 8]);
  // PPXD đọc sẵn từ file, không phải người trả lời: skill không được nhớ
  assert.equal(override.fuelStatus, 'UNKNOWN');
  assert.deepEqual(JSON.parse(row.surchargeTemplatesJson), []);
});

test('chọn "Dùng câu trả lời này cho file sau" lúc duyệt: ghi nhớ thành Đang dùng, bản đang dùng cũ lưu trữ; bảng chưa duyệt thì từ chối', async () => {
  const pending = await seedBatch('PENDING_REVIEW');
  await assert.rejects(() => skill.generatePartnerSkillFromBatch(pending, 'QA', true), /chưa được duyệt/);
  assert.equal(await prisma.partnerSkill.count({ where: { partnerId: pending } }), 0, 'bị từ chối thì không tạo ghi nhớ nào');

  const id = await seedBatch('APPROVED');
  const partnerId = id;
  const oldId = randomUUID();
  await prisma.partnerSkill.create({ data: { id: oldId, partnerId, partnerName: 'TEST', skillCode: `OLD_${id}`, version: 1,
    status: 'ACTIVE', sheetSignatureJson: '[]', defaultsJson: '{}', sheetOverridesJson: '[]', surchargeTemplatesJson: '[]',
    qaHistoryJson: '[]', skillMarkdown: '', createdBy: 'QA', createdAt: '2026-01-01', updatedAt: '2026-01-01' } });
  const created = await skill.generatePartnerSkillFromBatch(id, 'QA', true);
  assert.equal((await prisma.partnerSkill.findUnique({ where: { id: created.id } })).status, 'ACTIVE');
  assert.equal((await prisma.partnerSkill.findUnique({ where: { id: oldId } })).status, 'ARCHIVED');
  assert.equal(await prisma.partnerSkill.count({ where: { partnerId, status: 'ACTIVE' } }), 1);

  // Bỏ chọn ô đó thì vẫn như cũ: Nháp, không đụng bản đang dùng
  const draft = await skill.generatePartnerSkillFromBatch(id, 'QA');
  assert.equal((await prisma.partnerSkill.findUnique({ where: { id: draft.id } })).status, 'DRAFT');
  assert.equal((await prisma.partnerSkill.findUnique({ where: { id: created.id } })).status, 'ACTIVE');
});

test('N63: duyệt file sau của cùng đại lý (ô ghi nhớ bật) thì giữ phần của các sheet không có trong file đó', async () => {
  const id = await seedBatch('APPROVED');
  const partnerId = id;
  const oldCode = `OLD_${id.slice(0, 8)}`;
  const qa = (targetSheet, memoryKey) => ({ questionKey: memoryKey || 'X', category: 'VAT', targetSheet, questionVi: 'Câu thử', answerRaw: 'Đã gồm VAT',
    answeredAt: '2026-12-01', ...(memoryKey ? { memoryKey, optionLabel: 'Đã gồm VAT', answeredBy: 'QA' } : {}) });
  const template = (sourceSheetName, sourceKey) => ({ ruleCategory: 'COMMODITY', chargeScope: 'PER_KG', targetRegion: 'ALL', commodityCode: 'PIN',
    commodityNameVi: 'Phụ thu hàng pin', surchargeAmount: 50000, surchargeUnit: 'PER_KG', ruleStatus: 'APPROVED', sourceSheetName, sourceKey, verifiedBy: 'QA' });
  await prisma.partnerSkill.create({ data: { id: randomUUID(), partnerId, partnerName: 'TEST', skillCode: oldCode, version: 1, status: 'ACTIVE',
    sheetSignatureJson: JSON.stringify(['HCM AIR', 'TEST']), defaultsJson: '{}',
    sheetOverridesJson: JSON.stringify([
      { sheetName: 'HCM AIR', carrierCode: 'DHL', fuelStatus: 'EXCL', fuelRatePercent: 25, vatStatus: 'EXCL', vatRatePercent: 8 },
      { sheetName: 'test', carrierCode: 'DHL', fuelStatus: 'INCLUDED', fuelRatePercent: 0, vatStatus: 'INCLUDED', vatRatePercent: 0 },
    ]),
    surchargeTemplatesJson: JSON.stringify([template('HCM AIR', 'K_HCM'), template('TEST', 'K_TEST_OLD')]),
    qaHistoryJson: JSON.stringify([qa(null, 'BATCH_FOREIGN_CURRENCY'), qa('HCM AIR', 'VAL:hcm#1'), qa('TEST', 'VAL:test#2'), qa(null, undefined)]),
    skillMarkdown: '', createdBy: 'QA', createdAt: '2026-01-01', updatedAt: '2026-01-01' } });

  // Bỏ chọn ô ghi nhớ: Nháp, không gộp (như trước)
  const draft = await prisma.partnerSkill.findUnique({ where: { id: (await skill.generatePartnerSkillFromBatch(id, 'QA')).id } });
  assert.deepEqual(JSON.parse(draft.sheetOverridesJson).map((o) => o.sheetName), ['TEST']);

  const created = await skill.generatePartnerSkillFromBatch(id, 'QA', true);
  const row = await prisma.partnerSkill.findUnique({ where: { id: created.id } });
  assert.equal(row.status, 'ACTIVE');
  const overrides = JSON.parse(row.sheetOverridesJson);
  // Sheet TEST có trong bảng vừa duyệt: lấy theo bảng này (chưa ai trả lời nên chưa rõ), không lấy bản cũ dù tên viết khác hoa thường
  assert.deepEqual(overrides.map((o) => [o.sheetName, o.fuelStatus, o.keptFrom]), [['TEST', 'UNKNOWN', undefined], ['HCM AIR', 'EXCL', oldCode]]);
  assert.deepEqual(JSON.parse(row.surchargeTemplatesJson).map((t) => [t.sourceKey, t.keptFrom]), [['K_HCM', oldCode]]);
  assert.deepEqual(JSON.parse(row.qaHistoryJson).map((q) => q.memoryKey), ['BATCH_FOREIGN_CURRENCY', 'VAL:hcm#1'],
    'câu của sheet TEST cũ và câu không có khóa nhớ thì bỏ');
  assert.deepEqual(JSON.parse(row.sheetSignatureJson), ['TEST', 'HCM AIR']);
  assert.match(row.skillMarkdown, new RegExp(`Giữ lại từ \`${oldCode}\` các sheet không có trong file này: \`HCM AIR\``));
  assert.equal(await prisma.partnerSkill.count({ where: { partnerId, status: 'ACTIVE' } }), 1);

  // File HCM gửi lại sau đó vẫn được điền PPXD/VAT từ ghi nhớ
  const output = { items: [{ sourceSheetOrPage: 'HCM AIR', fuelStatus: 'UNKNOWN', fuelRatePercent: null, vatStatus: 'UNKNOWN', vatRatePercent: null }], surcharges: [] };
  await skill.applySkillToParsedData(created.id, output);
  assert.deepEqual([output.items[0].fuelStatus, output.items[0].fuelRatePercent, output.items[0].vatStatus, output.items[0].vatRatePercent], ['EXCL', 25, 'EXCL', 8]);
});

test('N63: bản Nháp bấm "Kích hoạt" sau cũng gộp; bản Đã lưu trữ kích hoạt lại thì dùng đúng bản đó', async () => {
  const id = await seedBatch('APPROVED');
  const partnerId = id;
  const oldId = randomUUID();
  const oldCode = `OLD_${id.slice(0, 8)}`;
  const oldOverrides = [{ sheetName: 'HCM AIR', carrierCode: 'DHL', fuelStatus: 'EXCL', fuelRatePercent: 25, vatStatus: 'EXCL', vatRatePercent: 8 }];
  await prisma.partnerSkill.create({ data: { id: oldId, partnerId, partnerName: 'TEST', skillCode: oldCode, version: 1, status: 'ACTIVE',
    sheetSignatureJson: JSON.stringify(['HCM AIR']), defaultsJson: '{}', sheetOverridesJson: JSON.stringify(oldOverrides),
    surchargeTemplatesJson: '[]', qaHistoryJson: '[]', skillMarkdown: '', createdBy: 'QA', createdAt: '2026-01-01', updatedAt: '2026-01-01' } });

  const draft = await skill.generatePartnerSkillFromBatch(id, 'QA');
  await skill.updateSkillStatus(draft.id, 'ACTIVE');
  const row = await prisma.partnerSkill.findUnique({ where: { id: draft.id } });
  assert.equal(row.status, 'ACTIVE');
  assert.deepEqual(JSON.parse(row.sheetOverridesJson).map((o) => [o.sheetName, o.keptFrom]), [['TEST', undefined], ['HCM AIR', oldCode]]);
  assert.match(row.skillMarkdown, new RegExp(`Giữ lại từ \`${oldCode}\` các sheet không có trong file này: \`HCM AIR\``));
  assert.match(row.skillMarkdown, /Sinh tự động từ file mẫu `test\.xlsx`/);
  assert.equal((await prisma.partnerSkill.findUnique({ where: { id: oldId } })).status, 'ARCHIVED');

  // Dùng lại bản cũ đã lưu trữ: đúng nội dung bản đó, không gộp thêm
  await skill.updateSkillStatus(oldId, 'ACTIVE');
  const back = await prisma.partnerSkill.findUnique({ where: { id: oldId } });
  assert.equal(back.status, 'ACTIVE');
  assert.deepEqual(JSON.parse(back.sheetOverridesJson), oldOverrides);
  assert.equal((await prisma.partnerSkill.findUnique({ where: { id: draft.id } })).status, 'ARCHIVED');
});

test('N63: hai file của cùng đại lý duyệt cùng lúc (ô ghi nhớ bật): một bản Đang dùng, số bản khác nhau, bản sau có đủ sheet của hai file', async () => {
  const a = await seedBatch('APPROVED');
  const b = await seedBatch('APPROVED');
  // File B cùng đại lý với file A, sheet khác (VD bảng HCM và bảng HN)
  await prisma.sourceReceipt.update({ where: { id: b }, data: { partnerId: a } });
  await prisma.candidateItem.updateMany({ where: { batchId: b }, data: { partnerId: a, sourceSheetName: 'HN AIR' } });
  await Promise.all([skill.generatePartnerSkillFromBatch(a, 'QA', true), skill.generatePartnerSkillFromBatch(b, 'QA', true)]);
  const rows = await prisma.partnerSkill.findMany({ where: { partnerId: a }, orderBy: { version: 'asc' } });
  assert.deepEqual(rows.map((r) => [r.version, r.status]), [[1, 'ARCHIVED'], [2, 'ACTIVE']]);
  assert.deepEqual(JSON.parse(rows[1].sheetOverridesJson).map((o) => o.sheetName).sort(), ['HN AIR', 'TEST']);
});

test('N63: bản Nháp tạo trước bản đang dùng thì không kích hoạt được (sẽ đè câu trả lời mới hơn), hai bản giữ nguyên', async () => {
  const partnerId = `P_${randomUUID().slice(0, 8)}`;
  const row = (version, status, vat) => ({ id: randomUUID(), partnerId, partnerName: 'TEST', skillCode: `${partnerId}_V${version}`, version, status,
    sheetSignatureJson: JSON.stringify(['HCM AIR']), defaultsJson: '{}',
    sheetOverridesJson: JSON.stringify([{ sheetName: 'HCM AIR', carrierCode: 'DHL', vatStatus: 'EXCL', vatRatePercent: vat }]),
    surchargeTemplatesJson: '[]', qaHistoryJson: '[]', skillMarkdown: '', createdBy: 'QA', createdAt: '2026-01-01', updatedAt: '2026-01-01' });
  const oldDraft = row(3, 'DRAFT', 8);
  const active = row(4, 'ACTIVE', 10);
  await prisma.partnerSkill.create({ data: oldDraft });
  await prisma.partnerSkill.create({ data: active });
  await assert.rejects(skill.updateSkillStatus(oldDraft.id, 'ACTIVE'), (e) => e.status === 409 && /tạo trước bản đang dùng/.test(e.message));
  const after = await prisma.partnerSkill.findMany({ where: { partnerId }, orderBy: { version: 'asc' } });
  assert.deepEqual(after.map((r) => [r.version, r.status, JSON.parse(r.sheetOverridesJson)[0].vatRatePercent]), [[3, 'DRAFT', 8], [4, 'ACTIVE', 10]]);
});

// ---------- Báo giá phải nói ra phần còn thiếu ----------
test('cân vượt mức tối đa ghi trong file thì báo giá phải cảnh báo', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await addRule(id, { ruleStatus: 'PENDING_REVIEW', ruleCategory: 'LIMIT', surchargeAmount: 0, sourceSheetName: 'TEST',
    notes: 'Ô B51: Trọng Lượng Tối Đa / Kiện : 22Kg/Kiện' });
  const over = (r) => r.assumptions.some((a) => a.code === 'OVER_FILE_LIMIT');
  assert.equal(over(await simulate(id, { batchId: id, weightKg: 20 })), false);
  assert.equal(over(await simulate(id, { batchId: id, weightKg: 30 })), true);
  // 30kg chia hai kiện thì mỗi kiện 15kg
  assert.equal(over(await simulate(id, { batchId: id, weightKg: 30, packageCount: 2 })), false);
  assert.equal((await simulate(id, { batchId: id, weightKg: 30 })).is_quotable, false);
  // Câu do AI ghi chú chỉ cảnh báo, không khóa
  await addRule(id, { ruleStatus: 'HOLD', ruleCategory: 'CONDITION_NOTE', surchargeAmount: 0, sourceSheetName: 'TEST',
    notes: 'Chiều dài không quá 105 cm và tổng dài + rộng + cao không quá 180 cm' });
  const long = await simulate(id, { batchId: id, weightKg: 10, lengthCm: 120, widthCm: 20, heightCm: 20 });
  assert(over(long));
  assert(!/105cm/.test(long.unquotable_reason || ''));
});

test('phụ phí đang giữ và số tiền đọc sót phải hiện thành cảnh báo trên báo giá', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await addRule(id, { ruleStatus: 'HOLD', commodityCode: 'OVERSIZE', commodityNameVi: 'Phí quá khổ' });
  await prisma.candidateBatch.update({ where: { id }, data: { parserVersion: JSON.stringify({
    unreadCells: [{ kind: 'TEXT', sheetName: 'TEST', count: 1, sample: [{ cellAddress: 'E21', value: 'Vùng xa 1.200.000/kiện' }] }],
  }) } });
  const result = await simulate(id, { batchId: id });
  const codes = result.assumptions.map((a) => a.code);
  assert(codes.includes('HELD_SURCHARGES_NOT_CHARGED'));
  assert.match(result.assumptions.find((a) => a.code === 'UNREAD_FEE_TEXT').message_vi, /E21/);
  assert.equal(result.quote_status, 'QUOTABLE_WITH_ASSUMPTIONS');
});

test('F177/F178: danh sách ZIP vùng xa đang giữ nêu một dòng mỗi danh sách, đúng nước, không đếm từng mã', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const zip = (sheet, region, code) => addRule(id, { ruleStatus: 'HOLD', ruleCategory: 'REMOTE_ZIPCODE', sourceSheetName: sheet,
    targetRegion: region, zipcodePattern: code, zoneType: 'REMOTE_NEEDS_FEE', surchargeAmount: 0, commodityCode: null, commodityNameVi: null });
  for (const code of ['10001', '10002', '10003']) await zip('VSVX US', 'USA', code);
  for (const code of ['V5K', 'V5L']) await zip('ZONE CA', 'CANADA', code);
  const result = await simulate(id, { batchId: id });
  const held = result.assumptions.filter((a) => a.code === 'HELD_SURCHARGES_NOT_CHARGED').map((a) => a.message_vi);
  assert.equal(held.length, 1, JSON.stringify(held));
  assert.match(held[0], /Danh sách vùng xa "VSVX US" \(3 mã\)/);
  assert.ok(!held.some((m) => /ZONE CA|phụ phí\/quy tắc/.test(m)), 'danh sách của nước khác không được nêu, mã ZIP không đếm là phụ phí');
  // F178: có ZIP mà danh sách vùng xa chỉ đang giữ: không nói là đại lý chưa gửi danh sách
  const withZip = await simulate(id, { batchId: id, destinationZip: '10009' });
  const unchecked = withZip.assumptions.find((a) => a.code === 'REMOTE_AREA_UNCHECKED');
  assert.match(unchecked?.message_vi ?? '', /đang giữ chờ duyệt/, JSON.stringify(withZip.assumptions.map((a) => a.code)));
});

test('F179: đồng bộ câu hỏi gộp dòng ZIP theo nhóm, vẫn thấy mã ZIP có hai mức phí', async () => {
  const { loadRulesForQuestions } = require('../../src/modules/skill/lib/clarification-sync');
  const { pricingRuleQuestions } = require('../../src/modules/skill/lib/pricing-rules');
  const id = await seedBatch('PENDING_REVIEW');
  const zip = (code, amount, zoneType = 'DAS') => addRule(id, { ruleCategory: 'REMOTE_ZIPCODE', ruleStatus: 'PENDING_REVIEW', sourceSheetName: 'VX',
    targetRegion: 'USA', zipcodePattern: code, zoneType, surchargeAmount: amount, commodityCode: null, commodityNameVi: null });
  for (const code of ['10001', '10002', '10003']) await zip(code, 150000);
  await zip('10001', 650000, 'REMOTE');
  await addRule(id, { ruleCategory: 'ZIP_ZONE_MAP', sourceSheetName: 'MAP', zipcodePattern: '2000', surchargeAmount: 0, currency: 'AUD' });
  await addRule(id, { ruleCategory: 'ZIP_ZONE_MAP', sourceSheetName: 'MAP', zipcodePattern: '2001', surchargeAmount: 0, currency: 'AUD' });
  const rules = await loadRulesForQuestions(prisma, id);
  const das = rules.filter((r) => r.ruleCategory === 'REMOTE_ZIPCODE' && r.zoneType === 'DAS');
  // Một dòng gộp đếm 3 mã + một dòng chi tiết (count 0) cho mã 10001 có hai mức phí
  assert.equal(das.reduce((n, r) => n + r.count, 0), 3);
  assert.deepEqual(das.filter((r) => r.count === 0).map((r) => r.zipcodePattern), ['10001']);
  const map = rules.filter((r) => r.ruleCategory === 'ZIP_ZONE_MAP');
  assert.equal(map.length, 1);
  assert.equal(map[0].count, 2);
  assert.equal(map[0].currency, 'AUD');
  const dup = pricingRuleQuestions([], rules, null).find((q) => q.questionKey.endsWith('VX'));
  assert.match(dup?.questionVi ?? '', /1 mã ZIP có hai mức phí/);
});

test('chưa rõ hệ số DIM: kiện cồng kềnh bị khóa, kiện đặc vẫn báo, chọn hệ số xong thì mở', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateBatch.update({ where: { id }, data: { parserVersion: JSON.stringify({
    validatorFindings: [{ code: 'DIM_DIVISOR_UNKNOWN', severity: 'WARNING', sheetName: 'TEST', cellAddress: 'B2', titleVi: 'DIM', detailVi: 'DIM' }],
  }) } });
  const noSize = await simulate(id, { batchId: id });
  assert(noSize.assumptions.some((a) => a.code === 'DIM_NOT_CHECKED'));
  const dense = await simulate(id, { batchId: id, weightKg: 10, lengthCm: 20, widthCm: 20, heightCm: 20 });
  assert.equal(dense.is_quotable, true);
  const bulky = await simulate(id, { batchId: id, lengthCm: 60, widthCm: 50, heightCm: 40 });
  assert.equal(bulky.is_quotable, false);
  assert.match(bulky.unquotable_reason, /DIM/);
  await addQuestion(id, { questionKey: 'VAL:DIM_DIVISOR_UNKNOWN:TEST:B2', status: 'ANSWERED', targetSheet: 'TEST',
    answerPayloadJson: JSON.stringify({ action: 'SET_SHEET_DIM', dim_divisor: 5000 }) });
  const confirmed = await simulate(id, { batchId: id, lengthCm: 60, widthCm: 50, heightCm: 40 });
  assert(!/DIM/.test(confirmed.unquotable_reason || ''));
  // Hai kiện cùng cỡ: 60x50x40 x2 / 5000 = 48kg, gấp đôi một kiện
  const one = await simulate(id, { batchId: id, lengthCm: 60, widthCm: 50, heightCm: 40 });
  const two = await simulate(id, { batchId: id, lengthCm: 60, widthCm: 50, heightCm: 40, packageCount: 2 });
  assert.deepEqual([one.dim_weight_kg, two.dim_weight_kg], [24, 48]);
});

test('tìm theo nước nhận: loại sheet của nước khác, tuyến vùng chưa chắc thì đánh dấu', () => {
  const { destinationMatch } = require('../../src/domain/destination');
  const match = (country, regionCode, destZone) => destinationMatch(country, { regionCode, destZone });
  assert.equal(match('United Kingdom', 'UK', 'UK / DPD'), 'OK');
  assert.equal(match('United Kingdom', 'USA', 'Cali'), 'OTHER_COUNTRY');
  assert.equal(match('United Kingdom', 'EU', 'Đức · HUB'), 'UNCONFIRMED');
  assert.equal(match('Canada', 'USA', 'USA + CANADA'), 'OK');
  assert.equal(match('Japan', 'AU', 'Sydney'), 'OTHER_COUNTRY');
  assert.equal(match('', 'AU', 'Sydney'), 'OK');
});

test('sheet đứng tên nước thì tìm được bằng tên Việt hoặc Anh', () => {
  const { sheetNamesCountry } = require('../../src/domain/destination');
  assert.equal(sheetNamesCountry('CAMPUCHIA-TRUCK', 'Cambodia'), true);
  assert.equal(sheetNamesCountry('LAOS-TRUCK', 'Lào'), true);
  assert.equal(sheetNamesCountry('THAILAND - SEA', 'Thái Lan'), true);
  assert.equal(sheetNamesCountry('MALAYSIA - AIR', 'Lào'), false);
  assert.equal(sheetNamesCountry('CAMPUCHIA-TRUCK', 'Nhật'), false);
});

test('vùng xa UK: đọc dải mã quận, BT1 không lẫn sang BT14, sheet chưa đọc phải cảnh báo', () => {
  const { readUkRemoteBlock, expandUkDistricts } = require('../../src/modules/parser/strategies/uk-remote-block');
  const { buildRemoteZipLookupKeys, isUkPostcode } = require('../../src/domain/pricing-engine.service');
  const { quoteCoverage } = require('../../src/domain/quote-coverage');

  assert.deepEqual(expandUkDistricts('AB36-38'), ['AB36', 'AB37', 'AB38']);
  assert.equal(expandUkDistricts('1.200.000/Kiện'), null);

  const cell = (val, ref) => ({ val, ref });
  const grid = {
    3: { 5: cell('REMOTE', 'E3') },
    5: { 5: cell('Northern Ireland', 'E5'), 6: cell('Isle Of Man', 'F5') },
    6: { 5: cell('BT1-14', 'E6'), 6: cell('IM1-2', 'F6') },
    7: { 5: cell('1.200.000/Kiện', 'E7') },
  };
  const block = readUkRemoteBlock(grid);
  assert.equal(block.amount, 1200000);
  assert.equal(block.districts.length, 16);
  assert.deepEqual(block.unreadCellRefs, []);
  // Không thấy mức phí thì để 0 cho engine khóa, không đoán
  delete grid[7];
  assert.equal(readUkRemoteBlock(grid).amount, 0);

  const codes = new Set(block.districts.map((d) => d.code));
  const hits = (zip) => buildRemoteZipLookupKeys(zip, 'UK').filter((k) => codes.has(k));
  for (const zip of ['BT1 4AA', 'bt14aa']) assert.deepEqual(hits(zip), ['BT1']);
  assert.deepEqual(hits('BT14 1AA'), ['BT14']);
  assert.deepEqual(hits('SW1A 1AA'), []);
  assert(isUkPostcode('SW1A 1AA') && isUkPostcode('BT47'));
  assert(!isUkPostcode('12345'));

  const warned = quoteCoverage(
    { heldRules: [], priceSheets: ['UPS VN'], dimUnknownSheets: [], unread: [{ sheetName: 'CHECK VSVX', count: 9, sample: [{ cellAddress: 'A18' }] }] },
    'UPS VN', { weightKg: 1 },
  );
  assert.match(warned.assumptions[0].messageVi, /CHECK VSVX/);
});

test('phụ phí theo kiện: nhân đúng số kiện; không nhập thì tính 1 và nói rõ', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  const batch = await prisma.candidateBatch.findUnique({ where: { id } });
  const item = await prisma.candidateItem.findFirst({ where: { batchId: id } });
  await prisma.surchargeRule.create({ data: {
    id: randomUUID(), receiptId: batch.receiptId, partnerId: item.partnerId, ruleCategory: 'REMOTE_ZIPCODE',
    chargeScope: 'SHIPMENT_CONDITIONAL', targetRegion: 'USA', zipcodePattern: '00501', zoneType: 'REMOTE',
    surchargeAmount: 1000, surchargeUnit: 'PER_PACKAGE', currency: item.currency, ruleStatus: 'PENDING_REVIEW',
  } });
  const fee = (res) => res.breakdown ?? res.price_breakdown ?? [];
  const one = await simulate(id, { batchId: id, destinationZip: '00501' });
  const three = await simulate(id, { batchId: id, destinationZip: '00501', packageCount: 3 });
  assert.equal(three.sell_price - one.sell_price, 2000, JSON.stringify(fee(three)));
  assert(one.assumptions.some((a) => a.code === 'PACKAGE_COUNT_ASSUMED'));
  assert(!three.assumptions.some((a) => a.code === 'PACKAGE_COUNT_ASSUMED'));
});

test('danh sách phải duyệt do code lập: AI trả lời khác nhau vẫn ra cùng danh sách, thứ chỉ AI thấy không chặn', needsRealFiles, async () => {
  const dispatch = (aiRules) => {
    const gateway = {
      isConfigured: () => true,
      analyzeExcelSheets: async () => ({ status: 'SUCCESS', insights: [{ sheet_name: 'AIR UK', carrier_detected: 'UNKNOWN', extracted_rules: aiRules }] }),
      generateCrossSheetAuditQuestions: async () => [],
    };
    const tn = path.resolve(root, '../tn');
    const file = fs.readdirSync(tn).find((name) => name.startsWith('MKLOG'));
    return new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway)
      .parseFileWithMetadata(fs.readFileSync(path.join(tn, file)), file, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'MKLOG', 'MKLOG');
  };
  const rule = (name, amount) => ({ name_vi: name, amount, currency: 'VND', unit: 'PER_SHIPMENT', rule_category: 'COMMODITY',
    charge_scope: 'SHIPMENT_CONDITIONAL', target_region: 'UK', source_cell_or_row: 'A99', condition_summary: name });
  const required = (out) => out.surcharges
    .filter((s) => s.ruleStatusOverride === 'NEED_REVIEW')
    .map((s) => `${s.sourceSheetName}|${s.sourceRowIndex}|${s.surchargeAmount}|${s.notes}`);

  const first = await dispatch([rule('Phí AI bịa một', 123456)]);
  const second = await dispatch([rule('Tên khác hẳn', 654321), rule('Thêm một dòng', 777000)]);
  assert.deepEqual(required(first), required(second));
  assert(required(first).some((line) => line.includes('Ô ')), 'câu có số tiền phải thành mục duyệt gắn ô');
  assert(!(first.unreadCells ?? []).some((u) => u.kind === 'TEXT'));
  const suggestion = first.surcharges.find((s) => s.surchargeAmount === 123456);
  assert.equal(suggestion.ruleStatusOverride, 'HOLD');
});

test('bộ nhớ AI: cùng nội dung dùng lại, câu trả lời JSON hỏng không được nhớ', () => {
  const { readCachedReply, writeCachedReply } = require('../../src/infrastructure/ai-gateway/ai-cache');
  const previous = process.env.K33_AI_CACHE_DIR;
  process.env.K33_AI_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-ai-cache-'));
  try {
    const input = { provider: 'openai', model: 'm', prompt: 'p', json: true };
    writeCachedReply(input, 'không phải json');
    assert.equal(readCachedReply(input), null);
    writeCachedReply(input, '[1]');
    assert.equal(readCachedReply(input), '[1]');
    assert.equal(readCachedReply({ ...input, model: 'khác' }), null);
  } finally {
    fs.rmSync(process.env.K33_AI_CACHE_DIR, { recursive: true, force: true });
    if (previous === undefined) delete process.env.K33_AI_CACHE_DIR;
    else process.env.K33_AI_CACHE_DIR = previous;
  }
});

test('skill nhớ theo nguyên văn: giống hệt thì áp lại, đổi một số hay một mã thì hỏi lại', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateBatch.update({ where: { id }, data: { batchStatus: 'ACTIVE' } });
  const text = (value) => ({ ruleCategory: 'CONDITION_NOTE', targetRegion: 'USA', commodityCode: 'LINE_A', commodityNameVi: null,
    surchargeAmount: value, surchargeUnit: 'PER_SHIPMENT', sourceSheetName: 'TEST', notes: `Ô A9: Phí giao lại ${value} VND` });
  const zip = (code) => ({ ruleCategory: 'REMOTE_ZIPCODE', targetRegion: 'USA', zipcodePattern: code, zoneType: 'DAS',
    surchargeAmount: 200000, surchargeUnit: 'PER_SHIPMENT', sourceSheetName: 'Remote' });
  await addRule(id, { ...text(50000), ruleStatus: 'APPROVED', verifiedBy: 'QA' });
  await addRule(id, { ...text(70000), commodityCode: 'LINE_B', notes: 'Ô A10: Phí đổi địa chỉ 70000 VND', ruleStatus: 'HOLD', verifiedBy: 'QA' });
  for (const code of ['00501', '00502']) await addRule(id, { ...zip(code), ruleStatus: 'APPROVED', verifiedBy: 'QA' });
  const created = await skill.generatePartnerSkillFromBatch(id, 'QA');
  await prisma.partnerSkill.update({ where: { id: created.id }, data: { status: 'ACTIVE' } });
  const apply = async (surcharges) => { await skill.applySkillToParsedData(created.id, { items: [], surcharges }); return surcharges; };

  const same = await apply([
    // Dòng khác (ô đổi chỗ) và tên do AI đặt khác không làm đổi khóa
    { ...text(50000), notes: 'Ô B20: Phí giao lại 50000 VND', commodityNameVi: 'AI đặt tên' },
    { ...text(70000), commodityCode: 'LINE_C', notes: 'Ô A10: Phí đổi địa chỉ 70000 VND' },
    zip('00502'), zip('00501'),
  ]);
  assert.deepEqual(same.map((s) => s.carriedDecision?.ruleStatus), ['APPROVED', 'HOLD', 'APPROVED', 'APPROVED']);
  assert.match(same[0].carriedDecision.verifiedBy, /^QA · theo /);
  assert.match(same[0].notes, /Áp từ/);

  const changed = await apply([
    text(55000),
    { ...text(50000), notes: 'Ô A9: Phí giao lại 50000 VND mỗi kiện' },
    { ...text(70000), surchargeAmount: 90000, notes: 'Ô A10: Phí đổi địa chỉ 90000 VND' },
    zip('00501'), zip('00502'), zip('00503'),
  ]);
  assert(changed.every((s) => !s.carriedDecision && s.ruleStatusOverride === undefined));
});

test('N64: phí ảnh đã đổi thành "cộng cho mọi lô" được nhớ cho file sau của đại lý, vẫn cộng mọi lô; phí ảnh chọn như loại hàng vẫn là loại hàng', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateBatch.update({ where: { id }, data: { batchStatus: 'ACTIVE' } });
  const fee = (name, amount) => ({ targetRegion: 'USA', commodityCode: `IMG_A1B2C3D4_${amount}`, commodityNameVi: name,
    surchargeAmount: amount, surchargeUnit: 'PER_KG', sourceSheetName: 'Ảnh 1', sourceRowIndex: 1,
    notes: `AI đọc từ ảnh, cần đối chiếu với file: ${name}: ${amount}đ/kg` });
  await addRule(id, { ...fee('Phí an ninh', 2000), ruleCategory: 'MANDATORY_FEE', chargeScope: 'MANDATORY_BASELINE', ruleStatus: 'APPROVED', verifiedBy: 'QA' });
  await addRule(id, { ...fee('Phí soi chiếu', 5000), ruleCategory: 'COMMODITY', ruleStatus: 'APPROVED', verifiedBy: 'QA' });
  const created = await skill.generatePartnerSkillFromBatch(id, 'QA');
  await prisma.partnerSkill.update({ where: { id: created.id }, data: { status: 'ACTIVE' } });

  // File sau: máy đọc lại ra loại hàng chờ duyệt như mọi phí ảnh
  const read = (name, amount) => ({ ...fee(name, amount), ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', ruleStatusOverride: 'NEED_REVIEW' });
  const next = [read('Phí an ninh', 2000), read('Phí soi chiếu', 5000)];
  await skill.applySkillToParsedData(created.id, { items: [], surcharges: next });
  assert.deepEqual(next.map((s) => [s.carriedDecision?.ruleStatus, s.ruleCategory, s.chargeScope]), [
    ['APPROVED', 'MANDATORY_FEE', 'MANDATORY_BASELINE'],
    ['APPROVED', 'COMMODITY', 'SHIPMENT_CONDITIONAL'],
  ]);
  assert.match(next[0].notes, /cộng cho mọi lô của bảng/);
  assert.doesNotMatch(next[1].notes, /cộng cho mọi lô/);

  // Đổi số thì là khoản mới: không nhớ, vẫn là loại hàng chờ duyệt
  const changed = [read('Phí an ninh', 2500)];
  changed[0].notes = 'AI đọc từ ảnh, cần đối chiếu với file: Phí an ninh: 2000đ/kg';
  changed[0].commodityCode = 'IMG_A1B2C3D4_2000';
  await skill.applySkillToParsedData(created.id, { items: [], surcharges: changed });
  assert.equal(changed[0].carriedDecision, undefined);
  assert.equal(changed[0].ruleCategory, 'COMMODITY');
});

test('so sánh phiên bản: hai dịch vụ cùng vùng cùng mốc cân không bị so nhầm với nhau', async () => {
  const oldId = await seedBatch('PENDING_REVIEW');
  const newId = await seedBatch('PENDING_REVIEW');
  const partnerId = randomUUID();
  for (const id of [oldId, newId]) {
    const batch = await prisma.candidateBatch.findUnique({ where: { id } });
    await prisma.sourceReceipt.update({ where: { id: batch.receiptId }, data: { partnerId } });
  }
  await prisma.candidateBatch.update({ where: { id: oldId }, data: { batchStatus: 'ACTIVE' } });
  const [base] = await prisma.candidateItem.findMany({ where: { batchId: oldId } });
  const [next] = await prisma.candidateItem.findMany({ where: { batchId: newId } });
  const twin = (row, serviceCode, baseRate) => ({ ...row, id: randomUUID(), serviceCode, baseRate, rowSequence: row.rowSequence + 1 });
  await prisma.candidateItem.update({ where: { id: next.id }, data: { serviceCode: base.serviceCode, destZone: base.destZone, baseRate: base.baseRate } });
  await prisma.candidateItem.create({ data: twin(base, 'OTHER', base.baseRate * 3) });
  await prisma.candidateItem.create({ data: twin({ ...next, serviceCode: base.serviceCode, destZone: base.destZone }, 'OTHER', base.baseRate * 3) });
  const { diffs } = await intakeService().getBatchDiff(newId);
  assert(Object.values(diffs).every((d) => d.changeType === 'SAME'), JSON.stringify(diffs));
});

test('giá đổi, dòng mới, dòng mất so với bản đang dùng đều phải xác nhận mới duyệt được', () => {
  const { priceChangeFindings } = require('../../src/modules/candidate/price-change');
  const { mustConfirm } = require('../../src/domain/finding-key');
  const row = (cell, weight, rate) => ({ sourceSheetName: 'UK', serviceCode: 'S', regionCode: 'UK', destZone: 'Z', weightFrom: weight,
    weightTo: weight, rateUnit: 'PER_SHIPMENT', baseRate: rate, currency: 'VND', sourceCellAddress: cell });
  const old = [row('B1', 1, 100), row('B2', 2, 200), row('B3', 3, 300)];
  assert.deepEqual(priceChangeFindings(old, old, 'V1'), []);
  const [finding] = priceChangeFindings([row('B1', 1, 110), row('B2', 2, 200), row('B4', 4, 400)], old, 'V1');
  assert(mustConfirm(finding));
  assert.match(finding.detailVi, /B1 .*100 VND → 110 VND/);
  assert.match(finding.detailVi, /B3 KHÔNG CÒN/);
  assert.match(finding.detailVi, /B4 dòng mới/);
});

test('câu trả lời cũ chỉ dùng lại khi trùng khít; ngày hiệu lực luôn hỏi lại', () => {
  const { answerMemoryKey } = require('../../src/modules/skill/answer-memory');
  const q = (questionKey, contextVi) => ({ questionKey, questionVi: 'Hỏi?', contextVi });
  assert.equal(answerMemoryKey(q('SHEET_FUEL:UK', 'a'), 'FUEL_HOLD'), answerMemoryKey(q('SHEET_FUEL:UK', 'b'), 'FUEL_HOLD'));
  assert.equal(answerMemoryKey(q('SHEET_FUEL:UK', 'a'), 'FUEL_INCLUDED'), null);
  assert.notEqual(answerMemoryKey(q('UNREAD_CELLS:UK', 'A1=5'), 'ACK'), answerMemoryKey(q('UNREAD_CELLS:UK', 'A1=6'), 'ACK'));
  assert.equal(answerMemoryKey(q('UNREAD_CELLS:UK', 'A1=5, … và 3 mục khác'), 'ACK'), null);
  assert.equal(answerMemoryKey(q('BATCH_EFFECTIVE_FROM', 'a'), 'DATE'), null);
});

test('nút duyệt bị chặn tới khi giá thay đổi được xác nhận', async () => {
  const oldId = await seedBatch('PENDING_REVIEW');
  const newId = await seedBatch('PENDING_REVIEW');
  const partnerId = randomUUID();
  for (const id of [oldId, newId]) {
    const batch = await prisma.candidateBatch.findUnique({ where: { id } });
    await prisma.sourceReceipt.update({ where: { id: batch.receiptId }, data: { partnerId } });
  }
  await prisma.candidateBatch.update({ where: { id: oldId }, data: { batchStatus: 'ACTIVE' } });
  const [base] = await prisma.candidateItem.findMany({ where: { batchId: oldId } });
  const [next] = await prisma.candidateItem.findMany({ where: { batchId: newId } });
  await prisma.candidateItem.update({ where: { id: next.id }, data: { serviceCode: base.serviceCode, destZone: base.destZone, baseRate: base.baseRate + 1000 } });

  await assert.rejects(() => candidate.approveBatch(newId, 'QA'), /chưa xác nhận/);
  const summary = await intakeService().getBatchSummary(newId);
  const finding = summary.validator_findings.find((f) => f.code === 'PRICE_CHANGED');
  assert(finding.must_confirm && !finding.reviewed);
  await candidate.setFindingReviews(newId, [finding.key], true, 'QA');
  await candidate.approveBatch(newId, 'QA');
});

test('"Đọc lại file" dùng đúng model đã chọn lúc nạp', async () => {
  const choices = [];
  const gateway = {
    isConfigured: () => false,
    trackRun: async (choice, work) => { choices.push(choice); return { result: await work(), usage: { calls: 0 } }; },
  };
  const intake = new IntakeService(prisma, new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway), skill,
    { resolveForPartner: async () => ({ text: '', used: [] }) });
  const uploaded = await intake.processUpload(Buffer.from('weight;rate;service\n1;125000;Tuyến đọc lại\n'), 'doc-lai.csv', 'text/csv', 'MKLOG', 'gpt-6-luna');
  await intake.reparseBatch(uploaded.batchId);
  await intake.reparseBatch(uploaded.batchId);
  assert.deepEqual(choices, ['gpt-6-luna', 'gpt-6-luna', 'gpt-6-luna']);
});

test('nạp file bị đứt giữa chừng: không để lại bảng ghi dở, nạp lại là đọc lại', async () => {
  const file = Buffer.from('weight;rate;service\n1;125000;Tuyến đứt\n');
  const upload = (intake) => intake.processUpload(file, 'dut.csv', 'text/csv', 'Hàng Đứt Quãng');
  const batches = () => prisma.candidateBatch.findMany({ where: { receipt: { sourceFilename: 'dut.csv' } } });

  // Đứt khi đang ghi: giao dịch hủy toàn bộ
  const broken = intakeService();
  broken.buildSurchargeRows = () => { throw new Error('đứt khi ghi'); };
  await assert.rejects(() => upload(broken), /đứt khi ghi/);
  assert.equal((await batches()).length, 0);

  // Đứt sau khi ghi, trước khi có câu hỏi cần duyệt: bảng chưa được mở để duyệt
  const halfway = intakeService();
  halfway.skillService = Object.create(halfway.skillService);
  halfway.skillService.syncAndListClarifications = async () => { throw new Error('đứt khi tạo câu hỏi'); };
  await assert.rejects(() => upload(halfway), /đứt khi tạo câu hỏi/);
  assert.deepEqual((await batches()).map((b) => b.batchStatus), ['INGESTING']);

  const again = await upload(intakeService());
  assert.equal(again.batchStatus, 'PENDING_REVIEW');
  const [batch] = await batches();
  assert.equal(await prisma.candidateItem.count({ where: { batchId: batch.id } }), 1);
});

test('hàng đợi nạp: nạp trùng chỉ đọc một lần, lỗi máy thử lại, tắt máy thì đọc tiếp', async () => {
  const { UploadQueueService } = require('../../src/modules/intake/upload-queue.service');
  const file = (text) => ({ buffer: Buffer.from(`weight;rate;service\n1;125000;${text}\n`), filename: `${text}.csv`,
    mimeType: 'text/csv', partnerId: 'Hàng Chờ Đọc' });
  const count = (name) => prisma.candidateBatch.count({ where: { receipt: { sourceFilename: name } } });

  const queue = new UploadQueueService(intakeService());
  const first = queue.submit(file('trung'));
  assert.equal(queue.submit(file('trung')).id, first.id);
  await queue.idle();
  assert.deepEqual([first.status, first.attempts, await count('trung.csv')], ['DONE', 1, 1]);

  // Lỗi máy một lần rồi chạy được; file sai thì báo lỗi ngay, không thử lại
  const flaky = intakeService();
  const real = flaky.processUpload.bind(flaky);
  let calls = 0;
  flaky.processUpload = (...args) => (++calls === 1 ? Promise.reject(new Error('database bận')) : real(...args));
  const retried = new UploadQueueService(flaky).submit(file('thu-lai'));
  const xls = queue.submit({ buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0]), filename: 'cu.xls', mimeType: 'x' });
  await queue.idle();
  while (retried.status !== 'DONE' && retried.status !== 'FAILED') await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([retried.status, retried.attempts], ['DONE', 2]);
  assert.deepEqual([xls.status, xls.attempts], ['FAILED', 1]);
  assert.match(xls.error, /\.xlsx/);

  // Máy chủ tắt khi file còn chờ: hàng đợi mới đọc tiếp từ đĩa
  const stuck = new UploadQueueService({ processUpload: () => new Promise(() => {}) });
  stuck.submit(file('tat-may'));
  assert.equal(await count('tat-may.csv'), 0);
  const restarted = new UploadQueueService(intakeService());
  restarted.onModuleInit();
  await restarted.idle();
  assert.equal(await count('tat-may.csv'), 1);

  // Phiếu hàng đợi ghi dở (tắt máy đúng lúc ghi): máy chủ vẫn khởi động, phiếu hỏng được giữ lại dạng .bad
  const { storageDir } = require('../../src/modules/intake/intake.service');
  const queueDir = path.join(storageDir(), '_queue');
  const broken = path.join(queueDir, `${'f'.repeat(64)}.json`);
  fs.writeFileSync(broken, '{"id":"ab');
  const afterCrash = new UploadQueueService(intakeService());
  assert.doesNotThrow(() => afterCrash.onModuleInit());
  assert.equal(fs.existsSync(broken), false);
  assert.equal(fs.existsSync(`${broken}.bad`), true);
  fs.rmSync(`${broken}.bad`, { force: true });
});

test('khung xem ô gốc hiện đúng chữ trong file: "400.000" và "06" không bị đổi thành 400 hay bỏ trống', async () => {
  const z = new AdmZip();
  const shared = ['Weight', 'USA', '400.000', '06'];
  z.addFile('xl/sharedStrings.xml', Buffer.from(`<sst>${shared.map((v) => `<si><t>${v}</t></si>`).join('')}</sst>`));
  z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="AIR US" r:id="rId1"/></sheets></workbook>'));
  z.addFile('xl/_rels/workbook.xml.rels', Buffer.from('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'));
  const sc = (ref, i) => `<c r="${ref}" t="s"><v>${i}</v></c>`;
  z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>
    <row r="1">${sc('A1', 0)}${sc('B1', 1)}${sc('C1', 3)}</row>
    <row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>200000</v></c></row>
    <row r="3"><c r="A3"><v>2</v></c><c r="B3"><v>300000</v></c></row>
    <row r="4"><c r="A4"><v>3</v></c>${sc('B4', 2)}</row></sheetData></worksheet>`));
  const intake = intakeService();
  const up = await intake.processUpload(z.toBuffer(), 'xem-o-goc.xlsx', XLSX, 'Đại lý xem ô');
  const view = await intake.getSheetPreview(up.batchId, 'AIR US', 'B4', 3, 1);
  const cell = (address) => view.rows.flatMap((r) => r.cells).find((c) => c.address === address)?.value;
  assert.equal(cell('B4'), '400.000');
  assert.equal(cell('C1'), '06');
  assert.equal(cell('B2'), '200000');
});

test('nhà cung cấp mới được thêm vào danh sách; chọn lại bằng mã vẫn giữ tên đã đặt', async () => {
  const csv = (rate) => Buffer.from(`weight;rate;service\n1;${rate};Tuyến thử\n`);
  const intake = intakeService();
  await intake.processUpload(csv(125000), 'moi-1.csv', 'text/csv', 'Hàng Bay Nhanh');
  const { GuidanceService } = require('../../src/modules/guidance/guidance.service');
  const added = (await new GuidanceService(prisma, {}).partners()).find((p) => p.name === 'Hàng Bay Nhanh');
  assert(added, 'chưa thấy nhà cung cấp mới trong danh sách');
  await intake.processUpload(csv(130000), 'moi-2.csv', 'text/csv', added.id);
  const receipts = await prisma.sourceReceipt.findMany({ where: { partnerId: added.id } });
  assert.deepEqual(receipts.map((r) => r.partnerName), ['Hàng Bay Nhanh', 'Hàng Bay Nhanh']);
});

test('câu VAT nói đúng cái còn thiếu và gợi ý đáp án lần trước của đúng sheet, không tự áp', async () => {
  const partnerId = randomUUID();
  const seed = async (sheet) => {
    const id = await seedBatch('PENDING_REVIEW');
    await prisma.sourceReceipt.update({ where: { id }, data: { partnerId } });
    await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { sourceSheetName: sheet, vatStatus: 'EXCL', vatRatePercent: null } });
    return id;
  };
  const vatOf = async (id, sheet) =>
    (await skill.syncAndListClarifications(id)).questions.find((q) => q.question_key === `SHEET_VAT:${sheet}`);

  const first = await seed('LOG_AU');
  const asked = await vatOf(first, 'LOG_AU');
  assert.match(asked.question_vi, /chưa gồm VAT nhưng không chốt một mức/);
  await answer(first, asked.id, 'VAT_EXCL_10');

  const second = await seed('LOG_AU');
  const again = await vatOf(second, 'LOG_AU');
  assert.equal(again.status, 'OPEN');
  assert.equal(again.suggested_options[0].value, 'VAT_EXCL_10');
  assert.match(again.suggested_options[0].label, /giống lần trước: test\.xlsx/);
  assert.equal((await prisma.candidateItem.findFirst({ where: { batchId: second } })).vatRatePercent, null);

  const otherSheet = await vatOf(await seed('LOG_US'), 'LOG_US');
  assert.doesNotMatch(otherSheet.suggested_options[0].label, /giống lần trước/);
});

test('tách câu nhiều sheet: bỏ sheet lạ và con số người dùng không gõ', () => {
  const { keepTypedRates } = require('../../src/modules/skill/lib/tax-sentence');
  const raw = { rows: [
    { sheet: 'LOG_US', status: 'EXCL', rate_percent: 10 },
    { sheet: 'LOG_AU', status: 'EXCL', rate_percent: 8 },
    { sheet: 'KHONG_CO', status: 'EXCL', rate_percent: 10 },
    { sheet: 'LOG_UK', status: 'INCLUDED' },
  ] };
  assert.deepEqual(keepTypedRates(raw, ['LOG_US', 'LOG_AU', 'LOG_UK'], 'US 10%, UK đã gồm'), [
    { sheet: 'LOG_US', status: 'EXCL', rate_percent: 10 },
    { sheet: 'LOG_UK', status: 'INCLUDED', rate_percent: 0 },
  ]);
});

test('tỷ giá nhập ở file này thì file khác không hỏi lại', async () => {
  const seed = async () => {
    const id = await seedBatch('PENDING_REVIEW');
    await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { currency: 'NZD' } });
    return id;
  };
  const fxOf = async (id) =>
    (await skill.syncAndListClarifications(id)).questions.find((q) => q.question_key === 'BATCH_FOREIGN_CURRENCY');
  const [first, second] = [await seed(), await seed()];
  const asked = await fxOf(first);
  assert.equal((await fxOf(second)).status, 'OPEN');
  await skill.answerClarification(first, asked.id, { payload: { rates: { NZD: 15000 } }, editor_name: 'QA' });
  assert.equal((await fxOf(second)).status, 'ANSWERED');
  // Tỷ giá đã có trong cấu hình chung: không cho chọn 'giữ ngoại tệ, khóa' (bảng vẫn quy đổi), và không tự xoá tỷ giá chung
  await assert.rejects(
    () => skill.answerClarification(first, asked.id, { selected_option_value: 'FX_KEEP_FOREIGN', editor_name: 'QA' }),
    /cấu hình chung/,
  );
  assert.equal((await prisma.fxRateConfig.findUnique({ where: { currency: 'NZD' } })).isActive, 1);
});

test('F321: câu tỷ giá đã trả lời "giữ ngoại tệ" cũng bỏ loại tiền vừa có tỷ giá chung, ô sửa không ghi đè tỷ giá chung', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { currency: 'DKK' } });
  await addItem(id, { currency: 'NOK', rowSequence: 2 });
  const fxOf = async () =>
    (await skill.syncAndListClarifications(id)).questions.find((q) => q.question_key === 'BATCH_FOREIGN_CURRENCY');
  const first = await fxOf();
  await skill.answerClarification(id, first.id, { selected_option_value: 'FX_KEEP_FOREIGN', editor_name: 'QA' });
  await prisma.fxRateConfig.create({ data: { id: randomUUID(), currency: 'DKK', rateToVnd: 3600, isActive: 1, updatedBy: 'TEST' } });
  try {
    const after = await fxOf();
    assert.equal(after.status, 'ANSWERED');
    assert.equal(after.target_cell_or_ref, 'NOK', 'ô sửa tỷ giá chỉ còn loại chưa có tỷ giá chung');
    // Chọn lại "giữ ngoại tệ" không bị từ chối vì DKK
    await skill.answerClarification(id, after.id, { selected_option_value: 'FX_KEEP_FOREIGN', editor_name: 'QA', expected_answered_at: after.answered_at });
  } finally {
    await prisma.fxRateConfig.deleteMany({ where: { currency: 'DKK' } });
  }
});

test('F310: tỷ giá một loại tiền nhập ở bảng khác thì vẫn chọn được "giữ ngoại tệ" cho các loại còn thiếu', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { currency: 'CHF' } });
  await addItem(id, { currency: 'SEK', rowSequence: 2 });
  const fxOf = async () =>
    (await skill.syncAndListClarifications(id)).questions.find((q) => q.question_key === 'BATCH_FOREIGN_CURRENCY');
  const before = await fxOf();
  assert.match(before.question_vi, /CHF/);
  assert.match(before.question_vi, /SEK/);
  // Ops nhập tỷ giá CHF ở một bảng khác (cấu hình chung): câu của bảng này chỉ còn hỏi SEK
  await prisma.fxRateConfig.create({ data: { id: randomUUID(), currency: 'CHF', rateToVnd: 30000, isActive: 1, updatedBy: 'TEST' } });
  try {
    const after = await fxOf();
    assert.equal(after.status, 'OPEN');
    assert.doesNotMatch(after.question_vi, /CHF/);
    assert.equal(after.target_cell_or_ref, 'SEK', 'danh sách loại tiền phải theo câu hỏi mới, không còn CHF');
    await skill.answerClarification(id, after.id, { selected_option_value: 'FX_KEEP_FOREIGN', editor_name: 'QA' });
    assert.equal((await fxOf()).status, 'ANSWERED');
  } finally {
    await prisma.fxRateConfig.deleteMany({ where: { currency: 'CHF' } });
  }
});

test('N52: màn chưa tải lại thì không đè tỷ giá chung người khác vừa nhập; cùng số thì cho qua; loại tiền câu không hỏi thì từ chối', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { currency: 'PLN' } });
  await addItem(id, { currency: 'HUF', rowSequence: 2 });
  const fxOf = async () =>
    (await skill.syncAndListClarifications(id)).questions.find((q) => q.question_key === 'BATCH_FOREIGN_CURRENCY');
  const asked = await fxOf();
  assert.match(asked.target_cell_or_ref, /PLN/);
  assert.match(asked.target_cell_or_ref, /HUF/);
  await assert.rejects(
    () => skill.answerClarification(id, asked.id, { payload: { rates: { PLN: 6400, HUF: 70, EUR: 27000 } }, editor_name: 'A' }),
    /chỉ hỏi tỷ giá/,
  );
  // Người B vừa nhập PLN ở bảng khác; màn của A chưa tải lại nên vẫn gửi PLN
  await prisma.fxRateConfig.create({
    data: { id: randomUUID(), currency: 'PLN', rateToVnd: 6500, isActive: 1, updatedBy: 'Người B', updatedAt: '2027-01-01 03:00:00' },
  });
  try {
    await assert.rejects(
      () => skill.answerClarification(id, asked.id, { payload: { rates: { PLN: 6400, HUF: 70 } }, editor_name: 'A' }),
      (e) => e.getStatus?.() === 409 && /1 PLN = 6\.500 VND/.test(e.message) && /Người B lúc 10:00 01\/01/.test(e.message),
    );
    // Gõ tay thì báo ngay lúc xem trước
    await assert.rejects(
      () => skill.answerClarification(id, asked.id, { free_text_answer: 'PLN 6.400, HUF 70', preview: true, editor_name: 'A' }),
      /Chưa lưu tỷ giá của bạn/,
    );
    assert.equal((await prisma.fxRateConfig.findUnique({ where: { currency: 'PLN' } })).rateToVnd, 6500);
    assert.equal(await prisma.fxRateConfig.findUnique({ where: { currency: 'HUF' } }), null, 'không lưu nửa chừng');
    // Cùng số với tỷ giá chung thì cho qua
    await skill.answerClarification(id, asked.id, { payload: { rates: { PLN: 6500, HUF: 70 } }, editor_name: 'A' });
    assert.equal((await prisma.fxRateConfig.findUnique({ where: { currency: 'HUF' } })).rateToVnd, 70);
    assert.equal((await prisma.fxRateConfig.findUnique({ where: { currency: 'PLN' } })).updatedBy, 'Người B', 'trùng số thì không ghi lại tên người nhập');
    // Sửa lại câu trả lời của chính mình (gõ nhầm): tỷ giá chung còn đúng số câu này đặt thì cho sửa
    const answered = await fxOf();
    // PLN do người B đặt, câu này chỉ trùng số: sửa PLN ở đây vẫn bị từ chối
    await assert.rejects(
      () => skill.answerClarification(id, answered.id, { payload: { rates: { PLN: 6600, HUF: 70 } }, editor_name: 'A', expected_answered_at: answered.answered_at }),
      (e) => e.getStatus?.() === 409 && /Người B/.test(e.message),
    );
    assert.equal((await prisma.fxRateConfig.findUnique({ where: { currency: 'PLN' } })).rateToVnd, 6500);
    await skill.answerClarification(id, answered.id, { payload: { rates: { PLN: 6500, HUF: 72 } }, editor_name: 'A', expected_answered_at: answered.answered_at });
    assert.equal((await prisma.fxRateConfig.findUnique({ where: { currency: 'HUF' } })).rateToVnd, 72);
    // Trả lời lại mà giữ nguyên số HUF (không ghi lại) thì câu vẫn sửa được HUF lần sau
    const same = await fxOf();
    await skill.answerClarification(id, same.id, { payload: { rates: { PLN: 6500, HUF: 72 } }, editor_name: 'A', expected_answered_at: same.answered_at });
    const sameNow = await fxOf();
    await skill.answerClarification(id, sameNow.id, { payload: { rates: { PLN: 6500, HUF: 72.5 } }, editor_name: 'A', expected_answered_at: sameNow.answered_at });
    assert.equal((await prisma.fxRateConfig.findUnique({ where: { currency: 'HUF' } })).rateToVnd, 72.5);
    await skill.answerClarification(id, (await fxOf()).id, { payload: { rates: { PLN: 6500, HUF: 72 } }, editor_name: 'A', expected_answered_at: (await fxOf()).answered_at });
    // Admin lưu đúng số đó ở trang tỷ giá trong cùng giây (lúc ghi trùng tới giây): không còn là tỷ giá câu này đặt
    await prisma.fxRateConfig.update({ where: { currency: 'HUF' }, data: { updatedBy: 'Ops Admin' } });
    const stamped = await fxOf();
    await assert.rejects(
      () => skill.answerClarification(id, stamped.id, { payload: { rates: { PLN: 6500, HUF: 73 } }, editor_name: 'A', expected_answered_at: stamped.answered_at }),
      (e) => e.getStatus?.() === 409 && /Ops Admin/.test(e.message),
    );
    // Đọc lại file: câu được trả lời lại tự động (tên kèm "giữ từ lần đọc trước"); tỷ giá câu cũ đặt vẫn sửa lại được ở câu mới
    const previous = await skill.previousAnswers(id);
    const reopened = await fxOf();
    await prisma.clarificationQuestion.update({
      where: { id: reopened.id },
      data: { status: 'OPEN', answerRaw: null, answerPayloadJson: null, answeredBy: null, answeredAt: null },
    });
    // HUF đang tắt lúc đọc lại: lần trả lời lại ghi tỷ giá dưới tên kèm "giữ từ lần đọc trước"
    await prisma.fxRateConfig.update({ where: { currency: 'HUF' }, data: { isActive: 0 } });
    assert.ok((await skill.replayPreviousAnswers(id, previous)) >= 1);
    assert.match((await prisma.fxRateConfig.findUnique({ where: { currency: 'HUF' } })).updatedBy, /giữ từ lần đọc trước/);
    const replayed = await fxOf();
    assert.match(replayed.answered_by, /giữ từ lần đọc trước/);
    await skill.answerClarification(id, replayed.id, { payload: { rates: { PLN: 6500, HUF: 71 } }, editor_name: 'A', expected_answered_at: replayed.answered_at });
    assert.equal((await prisma.fxRateConfig.findUnique({ where: { currency: 'HUF' } })).rateToVnd, 71);
    assert.equal((await prisma.fxRateConfig.findUnique({ where: { currency: 'PLN' } })).rateToVnd, 6500);
    // Người khác đổi HUF sau đó thì câu cũ không đè được
    await prisma.fxRateConfig.update({ where: { currency: 'HUF' }, data: { rateToVnd: 75, updatedBy: 'Người C' } });
    const again = await fxOf();
    await assert.rejects(
      () => skill.answerClarification(id, again.id, { payload: { rates: { PLN: 6500, HUF: 73 } }, editor_name: 'A', expected_answered_at: again.answered_at }),
      /Người C/,
    );
    // Hai người cùng không ghi tên (đều thành "Ops Manager"): trùng số với tỷ giá người kia đặt thì vẫn không sửa đè được
    await prisma.fxRateConfig.update({ where: { currency: 'PLN' }, data: { updatedBy: 'Ops Manager' } });
    const anon = await fxOf();
    await skill.answerClarification(id, anon.id, { payload: { rates: { PLN: 6500, HUF: 75 } }, expected_answered_at: anon.answered_at });
    const anonNow = await fxOf();
    await assert.rejects(
      () => skill.answerClarification(id, anonNow.id, { payload: { rates: { PLN: 6600, HUF: 75 } }, expected_answered_at: anonNow.answered_at }),
      (e) => e.getStatus?.() === 409,
    );
    assert.equal((await prisma.fxRateConfig.findUnique({ where: { currency: 'PLN' } })).rateToVnd, 6500);
  } finally {
    await prisma.fxRateConfig.deleteMany({ where: { currency: { in: ['PLN', 'HUF', 'EUR'] } } });
  }
});

// ---------- Khoản "duyệt khi cần" ----------
test('phụ thu mặt hàng chưa duyệt không chặn chốt bảng, nhưng không bao giờ được tự dùng tiền', async () => {
  const { CatalogService } = require('../../src/modules/catalog/catalog.service');
  const catalog = new CatalogService(prisma);
  const id = await seedBatch('PENDING_REVIEW');
  const rule = await addRule(id, { ruleStatus: 'PENDING_REVIEW', ruleCategory: 'COMMODITY', commodityCode: 'LATE' });
  await candidate.approveBatch(id, 'QA');
  await candidate.activateBatch(id, 'QA');
  assert.deepEqual([(await ruleOf(rule.id)).ruleStatus, (await ruleOf(rule.id)).verifiedBy], ['PENDING_REVIEW', null]);

  // Vẫn chọn được loại hàng (có nhãn), và chọn thì bị khóa chứ không báo thiếu phí
  const listed = (await catalog.getCommodities()).find((c) => c.commodity_code === 'LATE' && c.partner_id === id);
  assert.match(listed.commodity_name_vi, /chưa duyệt/);
  assert.equal(listed.surcharge_amount, 0);
  const locked = await simulate(id, { commodityCode: 'LATE' });
  assert.equal(locked.is_quotable, false);
  assert.match(locked.unquotable_reason, /chưa được duyệt, nên chưa báo giá được/);
  assert.equal((await simulate(id)).level3_final_allin, 100000);

  // Duyệt sau khi đã áp dụng: có hiệu lực ngay, và chỉ duyệt được lần đầu
  await candidate.reviewSurchargeRule(rule.id, { rule_status: 'APPROVED', reviewer_name: 'QA' });
  assert.equal((await ruleOf(rule.id)).ruleStatus, 'ACTIVE');
  assert.equal((await simulate(id, { commodityCode: 'LATE' })).level3_final_allin, 120000);
  await assert.rejects(() => candidate.reviewSurchargeRule(rule.id, { rule_status: 'HOLD' }), /Nhân bản/);
  await assert.rejects(() => candidate.bulkReviewSurchargeRules(id, [rule.id], 'HOLD'), /đã khóa/);
});

test('quy tắc bắt buộc chưa tự tính được vẫn chặn chốt bảng', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await addRule(id, { ruleStatus: 'NEED_REVIEW', ruleCategory: 'UNSUPPORTED_RULE', chargeScope: 'MANDATORY_BASELINE' });
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), /cần kiểm/);
});

test('ZIP thuộc nhóm vùng xa đang giữ lại: khóa báo giá, không kết luận là nội thành', async () => {
  const id = await seedBatch('ACTIVE');
  const zip = (code, ruleStatus, zoneType) => addRule(id, { ruleCategory: 'REMOTE_ZIPCODE', ruleStatus, zoneType,
    commodityCode: zoneType, targetRegion: 'USA', zipcodePattern: code, surchargeAmount: 50000, sourceSheetName: 'REMOTE' });
  await zip('99501', 'ACTIVE', 'REMOTE');
  await zip('10001', 'HOLD', 'DAS');
  const held = await simulate(id, { destinationZip: '10001', countryHint: 'USA' });
  assert.equal(held.is_quotable, false);
  assert.match(held.unquotable_reason, /DAS đang giữ lại/);
  assert.equal((await simulate(id, { destinationZip: '99501', countryHint: 'USA' })).level3_final_allin, 150000);
  assert.equal((await simulate(id, { destinationZip: '30301', countryHint: 'USA' })).level3_final_allin, 100000);
});

test('đại lý chưa gửi danh sách vùng xa: vẫn ra giá, kèm cảnh báo chưa kiểm được', async () => {
  await prisma.candidateBatch.updateMany({ where: { batchStatus: 'ACTIVE' }, data: { batchStatus: 'SUPERSEDED' } });
  const id = await seedBatch('ACTIVE');
  await prisma.surchargeRule.deleteMany({ where: { ruleCategory: 'REMOTE_ZIPCODE' } });
  const result = await simulate(id, { destinationZip: '10001', countryHint: 'USA' });
  assert.equal(result.is_quotable, true);
  assert.equal(result.level3_final_allin, 100000);
  assert.ok(result.assumptions.some((a) => a.code === 'REMOTE_AREA_UNCHECKED' && a.price_impact === 'RAISES'));
  assert.ok(result.breakdown.some((b) => b.code === 'SURCHARGE_REMOTE_CHECK' && b.status === 'UNKNOWN'));
});

test('AIR US chưa nhập ZIP: bảng so sánh cũng khóa như báo giá chi tiết', async () => {
  await prisma.candidateBatch.updateMany({ where: { batchStatus: 'ACTIVE' }, data: { batchStatus: 'SUPERSEDED' } });
  const id = await seedBatch('ACTIVE');
  await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { sourceSheetName: 'AIR US' } });
  const compared = await quote.compareQuotes({ region: 'USA', weightKg: 1, requireVat: false });
  assert.ok(compared.options.length > 0);
  for (const option of compared.options) {
    assert.equal(option.is_quotable, false);
    assert.match(option.unquotable_reason, /bắt buộc nhập ZIP/);
  }
});

test('ZIP đích loại vùng giá không phục vụ, ở cả so sánh lẫn báo giá chi tiết', async () => {
  await prisma.candidateBatch.updateMany({ where: { batchStatus: 'ACTIVE' }, data: { batchStatus: 'SUPERSEDED' } });
  const id = await seedBatch('ACTIVE');
  await prisma.candidateItem.deleteMany({ where: { batchId: id } });
  const zones = { z90: 'Zipcode 90,91,92,93', z9: 'Zipcode 9 , 8', z1: 'Zipcode 2 , 1 , 0', cali: 'BANG CALI', other: 'CÁC BANG CÒN LẠI' };
  for (const [code, destZone] of Object.entries(zones)) await addItem(id, { serviceCode: id + code, destZone });
  // Đại lý có danh mục vùng xa để báo giá có ZIP không mang cảnh báo "chưa kiểm được"
  await addRule(id, { ruleCategory: 'REMOTE_ZIPCODE', zoneType: 'REMOTE', commodityCode: 'REMOTE', targetRegion: 'USA',
    zipcodePattern: '99501', surchargeAmount: 50000, sourceSheetName: 'REMOTE' });
  const served = async (zip) => (await quote.compareQuotes({ region: 'USA', weightKg: 1, requireVat: false, destinationZip: zip }))
    .options.filter((o) => o.is_quotable).map((o) => o.service_code.slice(id.length)).sort();
  assert.deepEqual(await served('90001'), ['cali', 'z90']);
  assert.deepEqual(await served('10001'), ['other', 'z1']);
  assert.deepEqual(await served(''), ['cali', 'other', 'z1', 'z9', 'z90']);
  const wrong = await simulate(id + 'z9', { destinationZip: '90001' });
  assert.equal(wrong.is_quotable, false);
  assert.match(wrong.unquotable_reason, /không phục vụ ZIP 90001/);
  assert.equal((await simulate(id + 'z90', { destinationZip: '90001' })).level3_final_allin, 100000);
});

test('F296: ZIP chuyển sang cột Ngoài Cali không dùng dòng giá bị đánh lỗi', async () => {
  await prisma.candidateBatch.updateMany({ where: { batchStatus: 'ACTIVE' }, data: { batchStatus: 'SUPERSEDED' } });
  const id = await seedBatch('ACTIVE');
  await prisma.candidateItem.deleteMany({ where: { batchId: id } });
  await prisma.surchargeRule.deleteMany({ where: { ruleCategory: 'REMOTE_ZIPCODE' } });
  const air = { sourceSheetName: 'AIR US' };
  await addItem(id, { ...air, serviceCode: id + 'cali', destZone: 'UST CALI', weightFrom: 0.5, weightTo: 30 });
  await addItem(id, { ...air, serviceCode: id + 'out', destZone: 'UST NGOÀI CALI', weightFrom: 0.5, weightTo: 5, baseRate: 150000 });
  const bad = await addItem(id, { ...air, serviceCode: id + 'out', destZone: 'UST NGOÀI CALI', weightFrom: 5.01, weightTo: 30, baseRate: 1, ruleCheckStatus: 'ERROR' });
  // 3 kg: cột Ngoài Cali có dòng tốt → giá của cột đó
  assert.equal((await simulate(id + 'cali', { destinationZip: '10001', weightKg: 3 })).level3_final_allin, 150000);
  // 7 kg chỉ có dòng lỗi: không được ra giá 1 đ
  const seven = await simulate(id + 'cali', { destinationZip: '10001', weightKg: 7 });
  assert.equal(seven.is_quotable, false);
  assert.notEqual(seven.level3_final_allin, 1);
  // Cả cột Ngoài Cali bị lỗi: chặn, không quay về giá cột Cali
  await prisma.candidateItem.updateMany({ where: { batchId: id, serviceCode: id + 'out' }, data: { ruleCheckStatus: 'ERROR' } });
  const all = await simulate(id + 'cali', { destinationZip: '10001', weightKg: 3 });
  assert.equal(all.is_quotable, false);
  assert.match(all.unquotable_reason, /đang bị đánh lỗi/);
  // Còn một cột Ngoài Cali khác tốt: dùng cột đó, không chặn vì cột lỗi đứng trước
  await addItem(id, { ...air, serviceCode: id + 'out2', destZone: 'UST NGOÀI CALI (D)', weightFrom: 0.5, weightTo: 30, baseRate: 160000 });
  assert.equal((await simulate(id + 'cali', { destinationZip: '10001', weightKg: 3 })).level3_final_allin, 160000);
  assert.ok(bad);
});

test('duyệt nhóm vùng xa trong lúc màn hình đang đọc lại: câu hỏi vẫn đóng, câu bị kẹt cũ tự đóng', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  for (const zip of ['10001', '10002', '10003']) {
    await addRule(id, { ruleCategory: 'REMOTE_ZIPCODE', ruleStatus: 'PENDING_REVIEW', zoneType: 'DAS', commodityCode: 'DAS',
      targetRegion: 'USA', zipcodePattern: zip, surchargeAmount: 50000, sourceSheetName: 'REMOTE' });
  }
  const remote = async () => (await skill.syncAndListClarifications(id)).questions.find((q) => q.question_key.startsWith('REMOTE_ZIP_GROUP:'));
  const question = await remote();
  assert.equal(question.status, 'OPEN');
  const approve = question.suggested_options.find((o) => o.value !== 'HOLD_RULE');
  await Promise.all([remote(), skill.answerClarification(id, question.id, { selected_option_value: approve.value }), remote(), remote()]);
  assert.equal((await remote()).status, 'ANSWERED');
  // Dữ liệu đã bị kẹt từ trước: quy tắc duyệt rồi nhưng câu còn mở
  await prisma.clarificationQuestion.update({ where: { id: question.id }, data: { status: 'OPEN' } });
  assert.equal((await remote()).status, 'ANSWERED');
});

test('thay bảng cũ cùng dịch vụ: file khác dịch vụ của cùng đại lý vẫn áp dụng, kể cả quy tắc của nó', async () => {
  const partner = randomUUID();
  const make = async (status, sheet) => {
    const id = await seedBatch(status);
    await prisma.sourceReceipt.update({ where: { id }, data: { partnerId: partner, sourceFilename: `${sheet}.xlsx` } });
    await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { sourceSheetName: sheet } });
    await addRule(id, { partnerId: partner, sourceSheetName: sheet });
    return id;
  };
  const epacket = await make('ACTIVE', 'LOG_US Epacket');
  const oldParcel = await make('ACTIVE', 'LOG_US');
  const newParcel = await make('APPROVED', 'LOG_US');
  const preview = await candidate.replacePreview(newParcel);
  assert.deepEqual([preview.same.map((f) => f.name), preview.other.map((f) => f.name)], [['LOG_US.xlsx'], ['LOG_US Epacket.xlsx']]);
  const done = await candidate.activateBatch(newParcel, 'QA');
  assert.doesNotMatch(done.handoff_message, /\b(ACTIVE|APPROVED|SUPERSEDED|SCHEDULED|P0)\b/);
  assert.match(done.handoff_message, /thay 1 bảng cũ/);
  const status = async (id) => (await prisma.candidateBatch.findUnique({ where: { id } })).batchStatus;
  assert.deepEqual([await status(epacket), await status(oldParcel), await status(newParcel)], ['ACTIVE', 'SUPERSEDED', 'ACTIVE']);
  const rules = async (receiptId) => (await prisma.surchargeRule.findMany({ where: { receiptId } })).map((r) => r.ruleStatus);
  assert.deepEqual([await rules(epacket), await rules(oldParcel)], [['ACTIVE'], ['SUPERSEDED']]);
});

test('nạp lại file cũ sau file mới: không cho giá cũ thay giá đang dùng; báo sheet sẽ mất', async () => {
  const partner = randomUUID();
  const make = async (status, name, sheets, effectiveFrom) => {
    const id = await seedBatch(status);
    await prisma.candidateBatch.update({ where: { id }, data: { effectiveFrom } });
    await prisma.sourceReceipt.update({ where: { id }, data: { partnerId: partner, sourceFilename: name } });
    await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { sourceSheetName: sheets[0] } });
    for (const [i, sheet] of sheets.slice(1).entries()) {
      const item = await prisma.candidateItem.findFirst({ where: { batchId: id } });
      await prisma.candidateItem.create({ data: { ...item, id: randomUUID(), rowSequence: i + 2, sourceSheetName: sheet } });
    }
    return id;
  };
  const nov = await make('ACTIVE', 'PARCEL NOV 30.xlsx', ['PARCEL', 'SEA ÚC'], '2026-11-30');
  const oct = await make('APPROVED', 'PARCEL OCT 05.xlsx', ['PARCEL'], '2026-10-05');
  const preview = await candidate.replacePreview(oct);
  assert.deepEqual(preview.same, [{ name: 'PARCEL NOV 30.xlsx', effective_from: '2026-11-30', lost_sheets: ['SEA ÚC'] }]);
  assert.equal(preview.effective_from, '2026-10-05');
  await assert.rejects(candidate.activateBatch(oct, 'QA'), /PARCEL NOV 30\.xlsx.*30\/11\/2026.*sửa ngày bắt đầu hiệu lực thành từ 30\/11\/2026/s);
  const status = async (id) => (await prisma.candidateBatch.findUnique({ where: { id } })).batchStatus;
  assert.deepEqual([await status(nov), await status(oct)], ['ACTIVE', 'APPROVED']);
  // Cố ý quay lại bảng cũ: đặt ngày hiệu lực từ hôm nay thì được
  const today = new Date().toISOString().slice(0, 10);
  await candidate.activateBatch(oct, 'QA', 'REPLACE_SAME', today);
  assert.deepEqual([await status(nov), await status(oct)], ['SUPERSEDED', 'ACTIVE']);
});

test('ô chưa đọc mà cần dùng: không chặn duyệt, báo giá nhắc; đổi ý thì bỏ khoản đó', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateBatch.update({ where: { id }, data: { parserVersion: JSON.stringify({
    unreadCells: [{ kind: 'CELL', sheetName: 'TEST', count: 2, sample: [{ cellAddress: 'H5', value: '5' }] }] }) } });
  const ask = async () => (await skill.syncAndListClarifications(id)).questions;
  const question = (await ask()).find((q) => q.question_key === 'UNREAD_CELLS:TEST');
  await skill.answerClarification(id, question.id, { selected_option_value: 'UNREAD_NEEDED' });
  assert.equal((await ask()).filter((q) => q.status === 'OPEN' && q.severity === 'BLOCKER' && q.question_key !== 'BATCH_EFFECTIVE_DATE').length, 0);
  const rules = () => prisma.surchargeRule.findMany({ where: { receiptId: id } });
  assert.deepEqual((await rules()).map((r) => [r.ruleStatus, r.surchargeAmount]), [['HOLD', 0]]);
  const draft = await simulate(id, { batchId: id });
  assert.ok(draft.assumptions.some((a) => a.code === 'HELD_SURCHARGES_NOT_CHARGED'));
  await skill.answerClarification(id, question.id, { selected_option_value: 'ACK_UNREAD_OK' });
  assert.equal((await rules()).length, 0);
});

test('bảng Hà Nội và TP.HCM của cùng đại lý trùng tên sheet không thay nhau', async () => {
  await prisma.candidateBatch.updateMany({ where: { batchStatus: 'ACTIVE' }, data: { batchStatus: 'SUPERSEDED' } });
  const hanoi = await seedBatch('ACTIVE');
  const saigon = await seedBatch('PENDING_REVIEW');
  const partner = await prisma.sourceReceipt.findUnique({ where: { id: hanoi } });
  await prisma.sourceReceipt.update({ where: { id: hanoi }, data: { sourceFilename: 'HAN-FWD bang gia.xlsx' } });
  await prisma.sourceReceipt.update({ where: { id: saigon }, data: { partnerId: partner.partnerId, sourceFilename: 'HCM-FWD bang gia.xlsx' } });
  const preview = await candidate.replacePreview(saigon);
  assert.equal(preview.same.length, 0);
  assert.equal(preview.other.length, 1);
  await prisma.sourceReceipt.update({ where: { id: saigon }, data: { sourceFilename: 'bang gia moi.xlsx' } });
  assert.equal((await candidate.replacePreview(saigon)).same.length, 1);
});

test('sheet ẩn có giá: bị hỏi; chọn bỏ thì chỉ sheet ẩn mất giá, sheet hiện giữ nguyên', async () => {
  const zip = new AdmZip();
  zip.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="SEA US" r:id="rId1"/><sheet name="BANG CU" state="hidden" r:id="rId2"/></sheets></workbook>'));
  const cell = (ref, v) => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`);
  const sheet = `<worksheet><sheetData>${[[1, 'Weight', 'ZONE 1'], [2, '21-44', 55000], [3, '45-99', 50000]].map(([n, a, b]) => `<row r="${n}">${cell('A' + n, a)}${cell('B' + n, b)}</row>`).join('')}</sheetData></worksheet>`;
  zip.addFile('xl/worksheets/sheet1.xml', Buffer.from(sheet));
  zip.addFile('xl/worksheets/sheet2.xml', Buffer.from(sheet));
  zip.addFile('xl/_rels/workbook.xml.rels', Buffer.from('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'));
  const result = await intakeService().processUpload(zip.toBuffer(), 'SHEET AN.xlsx', XLSX, 'Đại Phát Express');
  const question = await prisma.clarificationQuestion.findFirst({ where: { batchId: result.batchId, questionKey: 'HIDDEN_SHEET:BANG CU' } });
  assert(question && question.severity === 'BLOCKER' && question.status === 'OPEN');
  const count = (sourceSheetName) => prisma.candidateItem.count({ where: { batchId: result.batchId, sourceSheetName } });
  assert.equal(await count('BANG CU'), 2);
  const service = new SkillService(prisma, { interpretClarificationAnswer: async () => ({ action: 'UNRESOLVED' }) });
  await service.answerClarification(result.batchId, question.id, { payload: { sheet_name: 'SEA US' } }).catch(() => undefined);
  assert.equal(await count('SEA US'), 2, 'payload tự gửi không được xóa sheet khác');
  await service.answerClarification(result.batchId, question.id, { selected_option_value: 'DROP_HIDDEN_SHEET' });
  assert.equal(await count('BANG CU'), 0);
  assert.equal(await count('SEA US'), 2);
  const after = await prisma.clarificationQuestion.findFirst({ where: { batchId: result.batchId, questionKey: 'HIDDEN_SHEET:BANG CU' } });
  assert.equal(after.status, 'ANSWERED');
});

test('ảnh bảng giá: giữ tên cột, mức nhỏ là giá cả kiện, kg tiếp theo cộng dồn tới mốc hàng nặng', () => {
  const { visionItems } = require('../../src/modules/parser/strategies/ai-vision.strategy');
  const row = (unit, weight_from, weight_to, base_rate) => ({ column_header: 'PHNOM PENH', unit, weight_from, weight_to, base_rate, step_kg: 1 });
  const out = visionItems({ status: 'SUCCESS', destination_country: 'CAMBODIA', notes: { vat_status: 'EXCL', vat_percent: 8, effective_date: '2026-05-01' },
    rows: [row('PER_SHIPMENT', 1, 1, 190000), row('PER_SHIPMENT', 5, 5, 390000), row('PER_STEP', 0, 0, 38000), { ...row('PER_KG', 31, 100, 33000), table_title: 'HÀNG NẶNG TRÊN 30KG' }] }, 'VTECO', 'VTECO', 'IMAGE_BBOX');
  assert.deepEqual(out.items.map((i) => [i.rateUnit, i.weightFrom, i.weightTo]), [['PER_SHIPMENT', 0, 1], ['PER_SHIPMENT', 1, 5], ['PER_KG', 31, 100], ['PER_STEP', 6, 30]]);
  assert.deepEqual([out.items[0].destZone, out.items[0].vatRatePercent, out.effectiveFromHint], ['PHNOM PENH', 8, '2026-05-01']);
  const noEnd = visionItems({ status: 'SUCCESS', rows: [row('PER_SHIPMENT', 5, 5, 390000), row('PER_STEP', 0, 0, 38000)] }, 'V', 'V', 'IMAGE_BBOX');
  assert.equal(noEnd.items.length, 1);
  assert.equal(noEnd.problems.length, 1);
});

test('phụ phí đọc từ ảnh được nêu đủ từng dòng ngay cạnh giá', () => {
  const { quoteCoverage } = require('../../src/domain/quote-coverage');
  const rule = (commodityNameVi) => ({ sourceSheetName: 'Ảnh · China', commodityNameVi, ruleCategory: 'UNSUPPORTED_RULE', surchargeAmount: 0, tiersJson: null });
  const { assumptions } = quoteCoverage(
    { heldRules: [rule('- Bắc Kinh, Vân Nam, Quý Châu, Tứ Xuyên: 5% cước'), rule('- Cam Túc, Tây Tạng, Ninh Hạ, Thanh Hải: 15% cước')], priceSheets: ['Ảnh · China'], unread: [], dimUnknownSheets: [] },
    'Ảnh · China', { weightKg: 5 },
  );
  assert.match(assumptions[0].messageVi, /Bắc Kinh.*5% cước; Cam Túc.*15% cước/);
});

test('nước nhận là Việt Nam chỉ khớp bảng ảnh ghi đích Việt Nam, không khớp sheet Excel ghi nơi gửi', () => {
  const { sheetNamesCountry } = require('../../src/domain/destination');
  assert.equal(sheetNamesCountry('Ảnh · VIETNAM', 'Việt Nam'), true);
  assert.equal(sheetNamesCountry('Ảnh · CHINA', 'Việt Nam'), false);
  assert.equal(sheetNamesCountry('Gửi từ Việt Nam', 'Việt Nam'), false);
});

test('bản cũ để so giá là bản cùng dịch vụ, không so chéo sang file dịch vụ khác của cùng đại lý', async () => {
  const { loadBaseline } = require('../../src/modules/candidate/price-change');
  const partner = randomUUID();
  const make = async (status, sheet, version, filename = `${sheet}.xlsx`) => {
    const id = await seedBatch(status);
    await prisma.sourceReceipt.update({ where: { id }, data: { partnerId: partner, sourceFilename: filename } });
    await prisma.candidateBatch.update({ where: { id }, data: { versionNumber: version } });
    await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { sourceSheetName: sheet } });
    return id;
  };
  const baselineOf = async (id) => (await loadBaseline(prisma, id, partner))?.id ?? null;

  const oldParcel = await make('SUPERSEDED', 'LOG_US', 1);
  const epacket = await make('ACTIVE', 'LOG_US Epacket', 2);
  const newParcel = await make('PENDING_REVIEW', 'LOG_US', 3);
  // Epacket đang dùng và mới hơn, nhưng khác dịch vụ: so với Parcel cũ
  assert.equal(await baselineOf(newParcel), oldParcel);
  // Dịch vụ chưa từng có bản nào: không so với gì, không báo "dòng không còn"
  assert.equal(await baselineOf(await make('PENDING_REVIEW', 'LOG_AU', 4)), null);
  // Cùng dịch vụ mà đang áp dụng thì ưu tiên bản đang áp dụng
  assert.equal(await baselineOf(await make('PENDING_REVIEW', 'LOG_US Epacket', 5)), epacket);
  // Ảnh nước này không so với ảnh nước khác; cùng nước thì so
  const laos = await make('ACTIVE', 'Ảnh · LAOS', 6, 'laos.jpg');
  assert.equal(await baselineOf(await make('PENDING_REVIEW', 'Ảnh · CHINA', 7, 'china.jpg')), null);
  assert.equal(await baselineOf(await make('PENDING_REVIEW', 'Ảnh · LAOS', 8, 'laos2.jpg')), laos);
  // Trùng tên sheet nhưng khác nơi gửi (Hà Nội / TP.HCM) là hai bảng độc lập
  const hanoi = await make('ACTIVE', 'SEA US', 9, 'HAN-FWD sea.xlsx');
  assert.equal(await baselineOf(await make('PENDING_REVIEW', 'SEA US', 10, 'HCM-FWD sea.xlsx')), null);
  assert.equal(await baselineOf(await make('PENDING_REVIEW', 'SEA US', 11, 'HAN-FWD sea moi.xlsx')), hanoi);
});

test('file trình bày lạ không được mất giá im lặng', () => {
  const { findSilentSheet } = require('../../src/modules/parser/unread-cells');
  const grid = (values) => Object.fromEntries(values.map((val, i) => [i + 1, { 0: { val, ref: `A${i + 1}` } }]));
  assert.equal(findSilentSheet('S', grid(['150k', '250k', '1.2tr', '2 triệu'])).count, 4);
  assert.equal(findSilentSheet('S', grid(['200', '210', '300', '310'])).count, 4);
  assert.equal(findSilentSheet('S', grid(['Ghi chú', '0901234567 (Anh A)', 'Điều 1', 'Điều 2'])), null);
});

test('cột giá ghi loại tiền trong ngoặc không bị coi là cột cân, "CAD-" là tên nước thì vẫn đọc', () => {
  const AdmZip = require('adm-zip');
  const read = (rows) => {
    const zip = new AdmZip();
    zip.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>'));
    const body = rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => (typeof v === 'number'
      ? `<c r="${'ABC'[c]}${r + 1}"><v>${v}</v></c>`
      : `<c r="${'ABC'[c]}${r + 1}" t="inlineStr"><is><t>${v}</t></is></c>`)).join('')}</row>`).join('');
    zip.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>${body}</sheetData></worksheet>`));
    zip.addFile('xl/_rels/workbook.xml.rels', Buffer.from('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'));
    return new ExcelParserStrategy().parseWorkbook(zip.toBuffer(), 'X', 'X').items;
  };
  const usd = read([['Weight', 'Zone 1 (USD)', 'Zone 2 (USD)'], [1, 5.5, 6.5], [2, 7.5, 8.5], [3, 9.5, 10.5]]);
  assert.deepEqual(usd.map((i) => i.baseRate).sort((a, b) => a - b), [5.5, 6.5, 7.5, 8.5, 9.5, 10.5]);
});

test('gõ tên nước không dấu vẫn tìm được bảng riêng của nước đó', () => {
  const { sheetNamesCountry } = require('../../src/domain/destination');
  for (const name of ['thai lan', 'Thai Lan', 'Thái Lan', 'Thailand']) assert.equal(sheetNamesCountry('THAILAND - TRUCK', name), true, name);
  assert.equal(sheetNamesCountry('MALAYSIA - AIR', 'ma lai'), true);
  assert.equal(sheetNamesCountry('THAILAND - TRUCK', 'ma lai'), false);
});

test('ảnh lớn và khung chữ dài trong Excel được báo, logo nhỏ thì không', () => {
  const { findUnreadObjects } = require('../../src/modules/intake/source-workbook');
  const AdmZip = require('adm-zip');
  const rels = (target) => Buffer.from(`<Relationships><Relationship Id="rId1" Target="${target}"/></Relationships>`);
  const anchor = (body) => `<xdr:twoCellAnchor><xdr:from><xdr:col>2</xdr:col><xdr:row>4</xdr:row></xdr:from>${body}</xdr:twoCellAnchor>`;
  const build = (pictureBytes, text) => {
    const zip = new AdmZip();
    zip.addFile('xl/workbook.xml', Buffer.from('<workbook><sheets><sheet name="US" r:id="rId1"/></sheets></workbook>'));
    zip.addFile('xl/_rels/workbook.xml.rels', rels('worksheets/sheet1.xml'));
    zip.addFile('xl/worksheets/_rels/sheet1.xml.rels', rels('../drawings/drawing1.xml'));
    zip.addFile('xl/drawings/drawing1.xml', Buffer.from(`<xdr:wsDr>${anchor('<a:blip r:embed="rId1"/>')}${anchor(`<a:t>${text}</a:t>`)}</xdr:wsDr>`));
    zip.addFile('xl/drawings/_rels/drawing1.xml.rels', rels('../media/image1.png'));
    zip.addFile('xl/media/image1.png', Buffer.alloc(pictureBytes, 1));
    return findUnreadObjects(zip.toBuffer());
  };
  const note = 'Phụ phí vùng xa áp dụng theo mã ZIP liệt kê bên dưới';
  assert.deepEqual(build(100000, note), [{ sheetName: 'US', pictures: 1, cellAddress: 'C5', texts: [note] }]);
  assert.deepEqual(build(2000, 'PRICE LIST'), []);
});

test('AI trả số rác thì bỏ dòng và nói ra, không thành giá', () => {
  const { visionItems } = require('../../src/modules/parser/strategies/ai-vision.strategy');
  const row = (extra) => ({ column_header: 'HN', unit: 'PER_KG', weight_from: 1, weight_to: 10, base_rate: 90000, raw_text: 'r', ...extra });
  const out = visionItems({ status: 'SUCCESS', notes: {}, rows: [
    row({}), row({ base_rate: 0 }), row({ base_rate: -5 }), row({ base_rate: 'abc' }), row({ column_header: '' }),
    row({ unit: 'PER_BOX' }), row({ weight_from: 20, weight_to: 5 }),
  ] }, 'X', 'X', 'IMAGE_BBOX');
  assert.equal(out.items.length, 1);
  assert.equal(out.items[0].baseRate, 90000);
  assert.equal(out.problems.length, 6);
});

test('tỷ giá thiếu số 0 bị hỏi lại, xác nhận thì lưu được', () => {
  const { assertPlausibleRate } = require('../../src/domain/fx-sanity');
  assert.throws(() => assertPlausibleRate('USD', 25, false), /bất thường/);
  assert.doesNotThrow(() => assertPlausibleRate('USD', 25, true));
  assert.doesNotThrow(() => assertPlausibleRate('usd', 26000, false));
  assert.doesNotThrow(() => assertPlausibleRate('XYZ', 3, false));
});

test('không có mức phí, mức % gợi ý sẵn; số gõ tay phải hợp lệ', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await addItem(id, { sourceSheetName: 'FUELSHEET', fuelStatus: 'UNKNOWN' });
  await addRule(id, { ruleCategory: 'REMOTE_ZIPCODE', chargeScope: 'MANDATORY_BASELINE', commodityCode: 'ZIP1',
    surchargeAmount: 0, surchargeUnit: 'UNKNOWN_AMOUNT', ruleStatus: 'PENDING_REVIEW', zoneType: 'REMOTE', sourceSheetName: 'ZONE' });
  const list = await skill.syncAndListClarifications(id);
  const fuel = list.questions.find((q) => q.question_key === 'SHEET_FUEL:FUELSHEET');
  const remote = list.questions.find((q) => q.question_key === 'REMOTE_ZIP_GROUP:ZONE:REMOTE');
  assert.deepEqual(fuel.suggested_options.filter((o) => o.payload.fuel_rate_percent > 0), []);
  assert.deepEqual(remote.suggested_options.map((o) => o.value), ['HOLD_RULE']);

  await assert.rejects(() => skill.answerClarification(id, fuel.id, { payload: { fuel_status: 'EXCL', fuel_rate_percent: 150 } }), /0 đến 100/);
  await assert.rejects(() => skill.answerClarification(id, fuel.id, { payload: { fuel_status: 'EXCL' } }), /0 đến 100/);
  await skill.answerClarification(id, fuel.id, { payload: { fuel_status: 'EXCL', fuel_rate_percent: 12.5 } });
  const item = await prisma.candidateItem.findFirst({ where: { batchId: id, sourceSheetName: 'FUELSHEET' } });
  assert.equal(item.fuelRatePercent, 12.5);

  await assert.rejects(() => skill.answerClarification(id, remote.id, { payload: { surcharge_amount: -5, surcharge_unit: 'PER_PACKAGE', rule_status: 'APPROVED' } }), /lớn hơn 0/);
  await assert.rejects(() => skill.answerClarification(id, remote.id, { payload: { surcharge_amount: 5, surcharge_unit: 'PER_MOON', rule_status: 'APPROVED' } }), /Đơn vị/);
  await skill.answerClarification(id, remote.id, { payload: { surcharge_amount: 3.5, surcharge_unit: 'PER_KG', currency: 'aud', rule_status: 'APPROVED' } });
  const rule = await prisma.surchargeRule.findFirst({ where: { receiptId: id, ruleCategory: 'REMOTE_ZIPCODE' } });
  assert.deepEqual([rule.surchargeAmount, rule.surchargeUnit, rule.currency, rule.ruleStatus], [3.5, 'PER_KG', 'AUD', 'APPROVED']);
});

test('file Excel giải nén quá lớn hoặc quá nhiều mục ("bom nén") bị từ chối trước khi đọc', () => {
  const AdmZip = require('adm-zip');
  const { workbookTooLarge } = require('../../src/modules/intake/intake.service');
  const normal = new AdmZip();
  normal.addFile('xl/workbook.xml', Buffer.from('<workbook/>'));
  assert.equal(workbookTooLarge(normal.toBuffer()), false);
  const many = new AdmZip();
  many.addFile('xl/workbook.xml', Buffer.from('<workbook/>'));
  for (let i = 0; i < 10_001; i += 1) many.addFile(`x/${i}.xml`, Buffer.from('a'));
  assert.equal(workbookTooLarge(many.toBuffer()), true);
  for (const f of HAS_REAL_FILES ? fs.readdirSync(path.join(root, '../tn')).filter((n) => n.endsWith('.xlsx')) : []) {
    assert.equal(workbookTooLarge(fs.readFileSync(path.join(root, '../tn', f))), false, `file thật không bị chặn: ${f}`);
  }
});

test('"Đọc lại file": hai lần cùng lúc thì lần sau bị từ chối; đứt sau khi xoá thì lần đọc lại sau vẫn giữ giá sửa tay', async () => {
  const fs = require('node:fs');
  const intake = intakeService();
  const { CandidateService } = require(path.join(__dirname, '../../dist/modules/candidate/candidate.service'));
  const uploaded = await intake.processUpload(Buffer.from('weight;rate;service\n1;125000;Tuyến giữ sửa\n'), 'giu-sua.csv', 'text/csv', 'Hàng Giữ Sửa');
  const [item] = await prisma.candidateItem.findMany({ where: { batchId: uploaded.batchId } });
  await new CandidateService(prisma).updateItem(item.id, { base_rate: 130000, editor_name: 'QA' });

  const first = intake.reparseBatch(uploaded.batchId);
  await assert.rejects(() => intake.reparseBatch(uploaded.batchId), /đang được đọc lại/);
  const res = await first;
  assert.equal(res.carriedEdits, 1);

  // Đứt sau khi đã xoá dữ liệu cũ, trước khi áp lại: lần đọc lại sau dùng bản ghi nhớ trên đĩa
  const broken = intakeService();
  broken.skillService = Object.create(broken.skillService);
  broken.skillService.replayPreviousAnswers = async () => { throw new Error('đứt khi áp lại'); };
  const cut = await broken.reparseBatch(uploaded.batchId);
  assert.match(cut.message, /chưa áp lại xong/);
  const [afterCut] = await prisma.candidateItem.findMany({ where: { batchId: uploaded.batchId } });
  assert.equal(afterCut.baseRate, 125000);
  const artifact = await prisma.rawArtifact.findFirst({ where: { receiptId: uploaded.receiptId } });
  assert.ok(fs.existsSync(`${artifact.storageUri}.carry.json`));

  const again = await intake.reparseBatch(uploaded.batchId);
  assert.equal(again.carriedEdits, 1);
  const [kept] = await prisma.candidateItem.findMany({ where: { batchId: uploaded.batchId } });
  assert.equal(kept.baseRate, 130000);
  assert.ok(!fs.existsSync(`${artifact.storageUri}.carry.json`));
});

test('F34: ảnh gửi lên không ghi loại file (octet-stream) vẫn được gửi cho AI đúng loại ảnh', async () => {
  const seen = [];
  const vision = { parseImageBuffer: async (_buf, mime) => { seen.push(mime); return { items: [], surcharges: [], aiUsed: false }; } };
  const gateway = { isConfigured: () => true, trackRun: async (_m, work) => ({ result: await work(), usage: { calls: 0 } }) };
  const dispatcher = new ParserDispatcher(vision, gateway);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(32)]);
  const pdf = Buffer.from('%PDF-1.7\n' + ' '.repeat(32));
  await dispatcher.parseFileWithMetadata(png, 'bang-gia.png', 'application/octet-stream', 'X', 'X');
  await dispatcher.parseFileWithMetadata(jpg, 'bang-gia.jpg', 'application/octet-stream', 'X', 'X');
  await dispatcher.parseFileWithMetadata(webp, 'bang-gia.webp', '', 'X', 'X');
  await dispatcher.parseFileWithMetadata(pdf, 'bang-gia.pdf', 'application/octet-stream', 'X', 'X');
  // khai sai loại: nội dung là PNG dù đuôi .jpg và loại khai image/jpeg
  await dispatcher.parseFileWithMetadata(png, 'anh.jpg', 'image/jpeg', 'X', 'X');
  assert.deepEqual(seen, ['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'image/png']);
});

test('F76: ảnh AI đọc có mức cân 1 / 2–5 / 6–10 kg (giá theo kg): báo khoảng hở cân như Excel để Ops xác nhận trước khi duyệt', async () => {
  const row = (from, to, rate) => ({
    partnerId: 'X', partnerName: 'X', serviceCode: 'X_IMG_CN', serviceName: 'TEST', regionCode: 'CN', destZone: 'CN',
    weightFrom: from, weightTo: to, rateUnit: 'PER_KG', baseRate: rate, fuelStatus: 'UNKNOWN',
    provenanceType: 'AI_VISION', sourceSheetOrPage: 'Ảnh · TEST', sourceCellAddress: '', sourceRowIndex: 0, sourceColIndex: 0,
  });
  const items = [row(1, 1, 1000), row(2, 5, 900), row(6, 10, 800), row(11, 15, 700)];
  const vision = { parseImageBuffer: async () => ({ items, surcharges: [], aiUsed: true, aiStatus: 'SUCCESS' }) };
  const gateway = { isConfigured: () => true, trackRun: async (_m, work) => ({ result: await work(), usage: { calls: 0 } }) };
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);
  const meta = await new ParserDispatcher(vision, gateway).parseFileWithMetadata(jpg, 'bang-gia.jpg', 'image/jpeg', 'X', 'X');
  const gaps = (meta.validatorFindings ?? []).filter((f) => f.code === 'WEIGHT_GAP');
  assert.equal(gaps.length, 1, 'một cảnh báo cho cả sheet');
  assert.equal(gaps[0].sheetName, 'Ảnh · TEST');
  assert.match(gaps[0].titleVi, /Khoảng hở cân nặng 1–2kg và 2 khoảng khác/);

  // CSV cũng không qua bộ kiểm Excel: cùng cảnh báo
  const csv = Buffer.from('service,zone,weight_from,weight_to,rate\nTEST,CN,1,1,1000\nTEST,CN,2,5,900\n');
  const csvMeta = await new ParserDispatcher(vision, gateway).parseFileWithMetadata(csv, 'bang-gia.csv', 'text/csv', 'X', 'X');
  assert.equal(csvMeta.items.length, 2);
  assert.ok((csvMeta.validatorFindings ?? []).some((f) => f.code === 'WEIGHT_GAP'));
});

test('F65: câu VAT "chưa gồm nhưng không chốt mức" chỉ ra ô có câu VAT trong file để người duyệt đọc câu gốc', async () => {
  const id = await seedBatch('PENDING_REVIEW');
  await prisma.candidateItem.updateMany({
    where: { batchId: id },
    data: { vatStatus: 'EXCL', vatRatePercent: null, footnoteText: 'Ô B9 · Sheet TEST [VAT_SRC:Ô A3 · Sheet TEST]' },
  });
  const questions = await skill.syncAndListClarifications(id);
  const vat = questions.questions.find((x) => x.question_key === 'SHEET_VAT:TEST');
  assert.equal(vat.status, 'OPEN');
  assert.match(vat.question_vi, /không chốt một mức/);
  assert.match(vat.context_vi, /Câu VAT trong file: Ô A3 · Sheet TEST\./);
});

test('F67: AI đưa mức VAT mà câu trích không ghi số đó thì không được điền, vẫn hỏi lúc duyệt', needsRealFiles, async () => {
  const { quoteStatesPercent } = require('../../src/modules/parser/verify-ai-quote');
  assert.equal(quoteStatesPercent('Giá chưa bao gồm 8% VAT', 8), true);
  assert.equal(quoteStatesPercent('chưa bao gồm VAT nếu lấy.', 8), false);
  assert.equal(quoteStatesPercent('chưa bao gồm VAT nếu lấy, hoặc các Fwd lấy VAT 0%', 0), false);
  assert.equal(quoteStatesPercent('chưa gồm VAT 10%', 8), false);

  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const file = walk(path.resolve(root, '../tn')).find((p) => path.basename(p).startsWith('HCM-FWD-KANGO'));
  if (!file) return;
  const quote = 'chưa bao gồm VAT nếu lấy';
  const gateway = {
    isConfigured: () => true,
    analyzeExcelSheets: async () => ({ status: 'SUCCESS', insights: [{ sheet_name: 'EPACKET RATES', sheet_role: 'RATE_TABLE', carrier_detected: 'UNKNOWN',
      fuel_status: 'UNKNOWN', fuel_quote: null, vat_status: 'EXCL', vat_percent: 8, vat_quote: quote, extracted_rules: [] }] }),
    generateCrossSheetAuditQuestions: async () => [],
  };
  const out = await new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway)
    .parseFileWithMetadata(fs.readFileSync(file), path.basename(file), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'KANGO', 'KANGO');
  const epacket = out.items.filter((i) => i.sourceSheetOrPage === 'EPACKET RATES');
  assert(epacket.length > 0);
  assert(epacket.every((i) => i.vatStatus === 'EXCL' && i.vatRatePercent == null), 'mức % file không ghi thì để trống cho câu hỏi VAT');
});

test('ảnh bảng giá: mã tiền AI ghi lạ được chuẩn hoá, "$" không rõ nước nào thì để chưa rõ, không tự cho là VND', () => {
  const { visionItems } = require('../../src/modules/parser/strategies/ai-vision.strategy');
  const cur = (currency) => visionItems({ status: 'SUCCESS', rows: [{ column_header: 'A', unit: 'PER_SHIPMENT', weight_from: 1, weight_to: 1, base_rate: 12, currency }] }, 'V', 'V', 'IMAGE_BBOX').items[0].currency;
  assert.deepEqual(['US$', 'usd', 'C$', 'A$', '€', '£', 'vnđ', '₫', 'USD'].map(cur), ['USD', 'USD', 'CAD', 'AUD', 'EUR', 'GBP', 'VND', 'VND', 'USD']);
  assert.equal(cur('$'), 'UNKNOWN');
  assert.equal(cur('XYZ$'), 'UNKNOWN');
  assert.equal(cur(undefined), 'VND');
});

test('BE-6 hai bảng cùng nhà cung cấp, cùng dịch vụ kích hoạt cùng lúc: chỉ còn một bảng đang dùng', async () => {
  const partnerId = `RACE_${randomUUID().slice(0, 8)}`;
  const mk = async () => {
    const id = randomUUID();
    await prisma.sourceReceipt.create({ data: { id, receiptCode: id, partnerId, partnerName: 'TEST',
      channel: 'TEST', receivedAt: '2026-12-05', sourceFilename: 'race.xlsx', fileSha256: id,
      fileSizeBytes: 1, intakeStatus: 'PARSED' } });
    await prisma.candidateBatch.create({ data: { id, receiptId: id, batchCode: id, parserVersion: 'test',
      batchStatus: 'APPROVED', totalRowsExtracted: 1, effectiveFrom: '2026-01-01' } });
    await addItem(id, { partnerId, serviceCode: 'RACE SVC' });
    return id;
  };
  const [a, b] = [await mk(), await mk()];
  const results = await Promise.allSettled([candidate.activateBatch(a, 'QA'), candidate.activateBatch(b, 'QA')]);
  for (const r of results) {
    if (r.status === 'rejected') assert.equal(r.reason?.getStatus?.(), 409, `lỗi không phải 409: ${r.reason?.message}`);
  }
  const live = await prisma.candidateBatch.findMany({ where: { id: { in: [a, b] }, batchStatus: 'ACTIVE' } });
  assert.equal(live.length, 1, `đang dùng: ${live.length} bảng`);
});

test('F85: ô công thức ra số mà file không lưu kết quả thì báo ra, không lặng lẽ đọc thành trống', async () => {
  const zip = new AdmZip();
  zip.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="SEA AU" r:id="rId1"/></sheets></workbook>'));
  const text = (ref, v) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
  zip.addFile('xl/worksheets/sheet1.xml', Buffer.from('<worksheet><sheetData>' +
    `<row r="1">${text('A1', 'Weight')}${text('B1', 'ZONE 1')}${text('C1', 'ZONE 2')}</row>` +
    // B2: công thức ra số chưa tính (thiếu <v>); C2: công thức đã tính; D2: công thức ra chữ rỗng (Excel không lưu <v>, bình thường)
    `<row r="2">${text('A2', '21-44')}<c r="B2"><f>50000+5000</f></c><c r="C2"><f>60000+1000</f><v>61000</v></c><c r="D2" t="str"><f>IF(A2="","","")</f></c></row>` +
    `<row r="3">${text('A3', '45-99')}<c r="B3"><v>50000</v></c><c r="C3"><v>57000</v></c></row>` +
    '</sheetData></worksheet>'));
  const gateway = { isConfigured: () => false, trackRun: async (_m, work) => ({ result: await work(), usage: { calls: 0 } }) };
  const meta = await new ParserDispatcher({ parseImageBuffer: async () => ({ items: [] }) }, gateway)
    .parseFileWithMetadata(zip.toBuffer(), 'bang-gia.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'X', 'X');
  assert.deepEqual(meta.items.map((i) => i.sourceCellAddress ?? i.cellAddress).sort(), ['B3', 'C2', 'C3']);
  const found = (meta.validatorFindings ?? []).filter((f) => f.code === 'UNCALCULATED_FORMULA');
  assert.equal(found.length, 1);
  assert.equal(found[0].sheetName, 'SEA AU');
  assert.equal(found[0].cellAddress, 'B2');
  assert.equal(found[0].severity, 'BLOCKER', 'giá có thể bị thiếu: phải xác nhận trước khi duyệt');
  assert.match(found[0].detailVi, /1 ô công thức .*B2.*Mở file bằng Excel, lưu lại rồi nạp lại/);
});

test('F86: lần nạp trước đứt trước khi có bảng thì lần đọc xong đầu tiên không báo "file đã có sẵn"', async () => {
  const file = Buffer.from('weight;rate;service\n1;125000;Tuyến đứt F86\n');
  const upload = (intake) => intake.processUpload(file, 'dut-f86.csv', 'text/csv', 'Hàng Đứt F86');
  const broken = intakeService();
  broken.buildSurchargeRows = () => { throw new Error('đứt khi ghi'); };
  await assert.rejects(() => upload(broken), /đứt khi ghi/);
  assert.equal(await prisma.sourceReceipt.count({ where: { sourceFilename: 'dut-f86.csv' } }), 1, 'phiếu nhận file đã lưu, bảng chưa có');

  const first = await upload(intakeService());
  assert.equal(first.isDuplicate, false);
  assert.doesNotMatch(first.message, /đã có sẵn/);
  const second = await upload(intakeService());
  assert.equal(second.isDuplicate, true, 'nạp lại sau khi đã đọc xong mới là trùng');
  assert.equal(await prisma.sourceReceipt.count({ where: { sourceFilename: 'dut-f86.csv' } }), 1);
  assert.equal(await prisma.candidateBatch.count({ where: { receipt: { sourceFilename: 'dut-f86.csv' } } }), 1);
});

test('F107: phiếu nhận, bản lưu file và bảng giá ghi giờ tạo thật (không phải chữ "CURRENT_TIMESTAMP"), danh sách sắp đúng mới trước', async () => {
  const stamp = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  const up = (name, rate) => intakeService().processUpload(Buffer.from(`weight;rate;service\n1;${rate};Tuyến giờ F107\n`), name, 'text/csv', 'Hàng Giờ F107');
  await up('gio-f107-a.csv', 111000);
  await new Promise((r) => setTimeout(r, 1100));
  await up('gio-f107-b.csv', 222000);
  const receipts = await prisma.sourceReceipt.findMany({ where: { sourceFilename: { startsWith: 'gio-f107-' } } });
  assert.equal(receipts.length, 2);
  for (const r of receipts) assert.match(r.createdAt, stamp);
  for (const a of await prisma.rawArtifact.findMany({ where: { receiptId: { in: receipts.map((r) => r.id) } } })) assert.match(a.createdAt, stamp);
  const batches = await prisma.candidateBatch.findMany({ where: { receiptId: { in: receipts.map((r) => r.id) } }, include: { receipt: true }, orderBy: { createdAt: 'desc' } });
  assert.equal(batches.length, 2);
  for (const b of batches) assert.match(b.createdAt, stamp);
  assert.equal(batches[0].receipt.sourceFilename, 'gio-f107-b.csv', 'file nạp sau đứng trước');
});

test('F108: dòng giá, phụ phí và bảng vùng mới nạp cũng ghi giờ tạo thật (không phải chữ "CURRENT_TIMESTAMP")', async () => {
  const stamp = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  const gateway = { isConfigured: () => false, trackRun: async (_model, work) => ({ result: await work(), usage: { calls: 0 } }) };
  class WithExtras extends ParserDispatcher {
    async parseFileWithMetadata(...args) {
      const out = await super.parseFileWithMetadata(...args);
      out.surcharges = [{ partnerId: args[4], ruleCategory: 'MANDATORY_FEE', chargeScope: 'SHIPMENT_CONDITIONAL', targetRegion: 'ALL', commodityNameVi: 'Phí thử F108', surchargeAmount: 10000, surchargeUnit: 'PER_SHIPMENT', sourceSheetName: 'CSV', sourceRowIndex: 9 }];
      out.countryZones = [{ partnerId: args[4], carrierCode: 'F108', countryName: 'Nước thử', zoneCode: 'Z1', sourceSheetName: 'CSV', sourceRowIndex: 9 }];
      return out;
    }
  }
  const svc = new IntakeService(prisma, new WithExtras(new AiVisionParserStrategy(gateway), gateway), skill, new (require('../../src/modules/guidance/guidance.service').GuidanceService)(prisma, gateway));
  const result = await svc.processUpload(Buffer.from('weight;rate;service\n1;101000;Tuyến giờ F108\n2;202000;Tuyến giờ F108\n'), 'gio-f108.csv', 'text/csv', 'Hàng Giờ F108');
  const batch = await prisma.candidateBatch.findUnique({ where: { id: result.batchId } });
  const items = await prisma.candidateItem.findMany({ where: { batchId: result.batchId } });
  const rules = await prisma.surchargeRule.findMany({ where: { receiptId: batch.receiptId } });
  const zones = await prisma.countryZoneMapping.findMany({ where: { receiptId: batch.receiptId } });
  assert(items.length >= 2 && rules.length >= 1 && zones.length === 1);
  for (const row of [...items, ...rules, ...zones]) assert.match(String(row.createdAt), stamp);
});

test('N8: mã phiếu nhận RCP- và mã bảng BAT- ghi giờ Việt Nam (cùng giờ với mã phiếu báo giá QT-), không phải giờ UTC', async () => {
  const vn = (ms) => new Date(ms + 7 * 3600_000).toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const t0 = Date.now();
  const result = await intakeService().processUpload(Buffer.from('weight;rate;service\n1;133000;Tuyến giờ N8\n'), 'gio-n8.csv', 'text/csv', 'Hàng Giờ N8');
  const t1 = Date.now();
  const batch = await prisma.candidateBatch.findUnique({ where: { id: result.batchId }, include: { receipt: true } });
  const rcp = batch.receipt.receiptCode.match(/-(\d{14})$/)[1];
  const bat = batch.batchCode.match(/-V\d+-(\d{12})$/)[1];
  assert.ok(rcp >= vn(t0) && rcp <= vn(t1), `RCP ${rcp} phải theo giờ VN (${vn(t0)}–${vn(t1)})`);
  assert.ok(bat >= vn(t0).slice(0, 12) && bat <= vn(t1).slice(0, 12), `BAT ${bat} phải theo giờ VN`);
});

test('D19 CSV: dòng/ô có chữ hoặc số không thành giá thì báo "phải xử lý trước khi chốt duyệt", không bỏ âm thầm', async () => {
  const gateway = { isConfigured: () => false, trackRun: async (_m, work) => ({ result: await work(), usage: { calls: 0 } }) };
  const dispatcher = new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway);
  const parse = (csv) => dispatcher.parseFileWithMetadata(Buffer.from(csv), 'test-d19.csv', 'text/csv', 'TEST D19', 'TEST_D19');
  const skippedOf = (out) => out.validatorFindings.filter((f) => f.code === 'CSV_ROWS_SKIPPED');
  // Bảng cột (dữ liệu TEST): "Liên hệ", số âm bị bỏ; dòng trống và "-" không tính
  const flat = await parse('weight;rate;service\n1;150000;Tuyến TEST\n2;Liên hệ;Tuyến TEST\n3;-5;Tuyến TEST\n\n4;-;Tuyến TEST\n5;190000;Tuyến TEST\n');
  assert.equal(flat.items.length, 2, 'giá đọc được vẫn giữ');
  const f = skippedOf(flat);
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, 'BLOCKER');
  assert.match(f[0].titleVi, /2 /);
  assert.match(f[0].detailVi, /dòng 3/);
  assert.match(f[0].detailVi, /Liên hệ/);
  assert.match(f[0].detailVi, /dòng 4/);
  assert.doesNotMatch(f[0].detailVi, /dòng 6\b/);
  assert.equal(f[0].cellAddress, 'R3C2', 'mở đúng ô giá ở file gốc (dạng R{dòng}C{cột} như các giá CSV)');
  // Bảng ma trận: ô chữ ở dòng cân hợp lệ bị bỏ thì cũng báo
  const matrix = await parse('kg,ZONE 1,ZONE 2\n0.5,120000,Call\n1,130000,140000\n');
  assert.equal(matrix.items.length, 3);
  const m = skippedOf(matrix);
  assert.equal(m.length, 1);
  assert.match(m[0].detailVi, /Call/);
  // File sạch: không có cảnh báo này
  assert.equal(skippedOf(await parse('weight;rate\n1;150000\n2;160000\n')).length, 0);
});

test('F148 CSV: hai dịch vụ cùng vùng ở bảng phẳng và các cột của tên đại lý dài không bị gộp chung một mã dịch vụ', () => {
  const parse = (csv, partner) => new CsvParserStrategy().parseBuffer(Buffer.from(csv), partner, partner);
  // Bảng phẳng: cột dịch vụ khác nhau, cùng vùng, cùng mốc cân (dữ liệu TEST)
  const flat = parse('service,region,weight,rate\nExpress TEST,USA,1,300000\nEconomy TEST,USA,1,200000\nExpress TEST,USA,2,400000\n', 'TEST_CSV_FLAT');
  const codeOf = (name) => new Set(flat.filter((r) => r.serviceName.endsWith(name)).map((r) => r.serviceCode));
  assert.equal(codeOf('Express TEST').size, 1);
  assert.equal(codeOf('Economy TEST').size, 1);
  assert.notEqual([...codeOf('Express TEST')][0], [...codeOf('Economy TEST')][0]);
  // Mỗi (mã, mốc cân) chỉ một giá
  const keys = flat.map((r) => `${r.serviceCode}|${r.weightFrom}`);
  assert.equal(new Set(keys).size, keys.length);
  // Không có cột dịch vụ: mã như cũ
  assert.deepEqual([...new Set(parse('weight,rate\n1,150000\n', 'TEST').map((r) => r.serviceCode))], ['TEST_MULTI_ZONE_CSV']);

  // Bảng ma trận, mã đại lý 32 ký tự: mỗi cột một mã, không quá 36 ký tự, nạp lại ra cùng mã
  const longId = 'TEST_CONG_TY_VAN_TAI_QUOC_TE_DAI';
  const matrix = 'Weight,USA,CANADA\n1,250000,290000\n2,350000,390000\n';
  const m1 = parse(matrix, longId);
  const usa = new Set(m1.filter((r) => r.regionCode === 'USA').map((r) => r.serviceCode));
  const can = new Set(m1.filter((r) => r.regionCode === 'CANADA').map((r) => r.serviceCode));
  assert.equal(usa.size, 1);
  assert.equal(can.size, 1);
  assert.notEqual([...usa][0], [...can][0]);
  assert(m1.every((r) => r.serviceCode.length <= 36));
  assert.deepEqual(parse(matrix, longId).map((r) => r.serviceCode), m1.map((r) => r.serviceCode));
  // Mã ngắn giữ nguyên dạng cũ
  assert.deepEqual([...new Set(parse(matrix, 'TEST').map((r) => r.serviceCode))], ['TEST_USA_CSV_2', 'TEST_CANADA_CSV_3']);
});

test('F149 ảnh đọc bằng AI: hai bảng cùng tên cột, cùng nước, giá khác nhau thì mỗi bảng một mã dịch vụ', () => {
  const { visionItems } = require('../../src/modules/parser/strategies/ai-vision.strategy');
  const row = (table, from, to, price) => ({ table_title: table, column_header: 'Zone 1', unit: 'PER_SHIPMENT', weight_from: from, weight_to: to, base_rate: price, raw_text: `${from}-${to}` });
  // Dữ liệu TEST: hai bảng "Express"/"Economy" cùng cột "Zone 1", cùng nước
  const split = visionItems({ status: 'SUCCESS', destination_country: 'USA', notes: {}, rows: [
    row('Express TEST', 0, 1, 300000), row('Express TEST', 1, 2, 400000),
    row('Economy TEST', 0, 1, 200000), row('Economy TEST', 1, 2, 260000),
  ] }, 'TEST', 'TEST', 'IMAGE_BBOX').items;
  const keys = split.map((i) => `${i.serviceCode}|${i.weightFrom}|${i.weightTo}`);
  assert.equal(new Set(keys).size, keys.length, 'mỗi (mã, mốc cân) chỉ một giá');
  assert.equal(new Set(split.map((i) => i.serviceCode)).size, 2);
  // Một bảng, tiêu đề mục khác nhau nhưng không chồng mốc cân: vẫn một mã như cũ
  const one = visionItems({ status: 'SUCCESS', destination_country: 'USA', notes: {}, rows: [
    row('HÀNG NHẸ TEST', 0, 1, 300000), row('HÀNG NẶNG TEST', 1, 2, 400000),
  ] }, 'TEST', 'TEST', 'IMAGE_BBOX').items;
  assert.deepEqual([...new Set(one.map((i) => i.serviceCode))], ['TEST_USA_ZONE_1']);
});

test('F150 "Đọc lại file": bảng được duyệt trong lúc đang đọc file thì không xoá giá đã duyệt, báo 409', async () => {
  const intake = intakeService();
  const uploaded = await intake.processUpload(Buffer.from('weight;rate;service\n1;125000;Tuyến TEST duyệt giữa chừng\n'), 'f150-test.csv', 'text/csv', 'TEST F150');
  const before = await prisma.candidateItem.findMany({ where: { batchId: uploaded.batchId } });
  // Người khác bấm Duyệt sau lúc đọc lại kiểm trạng thái, trước lúc ghi kết quả
  const original = prisma.$transaction;
  let approve = () => prisma.candidateBatch.update({ where: { id: uploaded.batchId }, data: { batchStatus: 'APPROVED' } });
  prisma.$transaction = async (...args) => {
    if (approve) { const run = approve; approve = null; await run(); }
    return original.apply(prisma, args);
  };
  try {
    await assert.rejects(intake.reparseBatch(uploaded.batchId), (err) => err.status === 409 && /Tải lại/.test(err.message));
  } finally {
    prisma.$transaction = original;
  }
  const batch = await prisma.candidateBatch.findUnique({ where: { id: uploaded.batchId } });
  assert.equal(batch.batchStatus, 'APPROVED', 'bảng đã duyệt giữ trạng thái');
  const after = await prisma.candidateItem.findMany({ where: { batchId: uploaded.batchId } });
  assert.deepEqual(after.map((i) => i.id), before.map((i) => i.id), 'không xoá/ghi lại dòng giá đã duyệt');
  // Bảng còn chờ duyệt thì đọc lại vẫn chạy bình thường
  await prisma.candidateBatch.update({ where: { id: uploaded.batchId }, data: { batchStatus: 'PENDING_REVIEW' } });
  const res = await intake.reparseBatch(uploaded.batchId);
  assert.equal(res.status, 'SUCCESS');
});

test('D28 duyệt một phụ phí: bảng được Chốt duyệt chen giữa lúc kiểm và lúc ghi thì không sửa khoản của bảng đã chốt', async () => {
  const batchId = await seedBatch('PENDING_REVIEW');
  const ruleId = (await addRule(batchId, { ruleCategory: 'MANDATORY_FEE', chargeScope: 'MANDATORY_BASELINE', ruleStatus: 'NEED_REVIEW' })).id;
  // Người khác bấm Chốt duyệt đúng lúc này. Code cũ: sau khi đọc trạng thái bảng; code mới giữ quyền ghi
  // ngay đầu transaction nên chỉ còn hai thứ tự: duyệt xong trước, hoặc chờ tới sau.
  let approve = () => prisma.candidateBatch.update({ where: { id: batchId }, data: { batchStatus: 'APPROVED' } });
  const runApprove = async () => { if (approve) { const run = approve; approve = null; await run(); } };
  const originalTx = prisma.$transaction;
  const originalFind = prisma.candidateBatch.findMany;
  prisma.$transaction = async (...args) => { await runApprove(); return originalTx.apply(prisma, args); };
  prisma.candidateBatch.findMany = async (...args) => { const rows = await originalFind.apply(prisma.candidateBatch, args); await runApprove(); return rows; };
  try {
    await assert.rejects(candidate.reviewSurchargeRule(ruleId, { rule_status: 'APPROVED', reviewer_name: 'QA' }), (err) => err.status === 409);
  } finally {
    prisma.$transaction = originalTx;
    prisma.candidateBatch.findMany = originalFind;
  }
  const rule = await prisma.surchargeRule.findUnique({ where: { id: ruleId } });
  assert.equal(rule.ruleStatus, 'NEED_REVIEW', 'khoản bắt buộc của bảng đã chốt giữ nguyên');
  assert.equal(rule.verifiedBy, null);
  // Bảng còn chờ duyệt thì duyệt khoản vẫn chạy bình thường
  await prisma.candidateBatch.update({ where: { id: batchId }, data: { batchStatus: 'PENDING_REVIEW' } });
  const ok = await candidate.reviewSurchargeRule(ruleId, { rule_status: 'APPROVED', reviewer_name: 'QA' });
  assert.equal(ok.rule_status, 'APPROVED');
  await assert.rejects(candidate.reviewSurchargeRule(randomUUID(), { rule_status: 'APPROVED' }), (err) => err.status === 404);
});

test('hàng đợi nạp: gửi 25 file cần chọn đại lý một lúc thì máy chủ giữ đủ 25 lời hỏi; file xong quá 24 giờ mới bỏ, vẫn giữ 20 file gần nhất', async () => {
  const { UploadQueueService } = require('../../src/modules/intake/upload-queue.service');
  const queue = new UploadQueueService(intakeService());
  const sent = Array.from({ length: 25 }, (_, i) => queue.submit({
    buffer: Buffer.from(`weight;rate;service\n1;${100000 + i};Tuyến TEST hỏi đại lý ${i}\n`), filename: `hoi-dai-ly-${i}.csv`, mimeType: 'text/csv' }));
  await queue.idle();
  const listed = queue.list();
  const asks = sent.filter((job) => listed.some((j) => j.id === job.id && j.status === 'FAILED' && /chọn nhà cung cấp/i.test(j.error ?? '')));
  assert.equal(asks.length, 25, 'không lời hỏi đại lý nào bị bỏ lặng lẽ');

  // Qua 24 giờ: bỏ bớt, chỉ còn 20 file xong gần nhất
  for (const j of listed) j.finishedAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  queue.submit({ buffer: Buffer.from('weight;rate;service\n1;99000;Tuyến TEST sau 24 giờ\n'), filename: 'sau-24h.csv', mimeType: 'text/csv', partnerId: 'TEST Hàng Chờ' });
  await queue.idle();
  const after = queue.list();
  assert.equal(after.length, 20);
  assert.ok(after.some((j) => j.filename === 'sau-24h.csv' && j.status === 'DONE'));
  assert.ok(!after.some((j) => j.id === sent[0].id), 'file cũ nhất đã bỏ');
});

test('F157 dòng đọc từ file đã có % PPXD tách riêng: giá gồm PPXD cộng đúng %, giống lúc trả lời PPXD', () => {
  const base = { serviceCode: 'TEST', serviceName: 'TEST', regionCode: 'US', destZone: 'TEST', weightFrom: 0, weightTo: 1, rateUnit: 'PER_SHIPMENT', vatStatus: 'UNKNOWN', provenanceType: 'FROM_FILE', rawTextValue: 'TEST' };
  const items = [
    { ...base, currency: 'VND', baseRate: 100000, fuelStatus: 'EXCL', fuelRatePercent: 20 },
    { ...base, currency: 'USD', baseRate: 5.5, fuelStatus: 'EXCL', fuelRatePercent: 10 },
    { ...base, currency: 'VND', baseRate: 100000, fuelStatus: 'EXCL' },
    { ...base, currency: 'VND', baseRate: 100000, fuelStatus: 'INCLUDED' },
    { ...base, currency: 'VND', baseRate: 100000, fuelStatus: 'UNKNOWN' },
  ];
  const { candidateRows } = intakeService().buildCandidateRows(items, 'b-test', 'TEST', 'test.xlsx');
  assert.deepEqual(candidateRows.map((r) => r.baselineAllinRate), [120000, 6.05, 100000, 100000, null]);
  assert.deepEqual(candidateRows.map((r) => r.fuelRatePercent), [20, 10, null, 0, null]);
});

test('F259: nhật ký ghi sửa dòng giá / phụ phí kèm tên ô và tên phụ phí, không chỉ mã', async () => {
  const { AuditService } = require('../../src/modules/audit/audit.service');
  const batchId = await seedBatch('PENDING_REVIEW');
  const itemId = await addItem(batchId, { sourceCellAddress: 'C9', sourceSheetName: 'TEST SHEET' });
  const rule = await addRule(batchId, { commodityNameVi: 'Phí TEST F259' });
  for (const target of [itemId, rule.id]) {
    await prisma.auditLog.create({ data: { id: randomUUID(), username: 'qa-f259', action: 'TEST', target, status: 200 } });
  }
  const rows = await new AuditService(prisma).list({ username: 'qa-f259' });
  const names = Object.assign({}, ...rows.map((r) => r.names));
  assert.equal(names[itemId], `ô C9 (TEST SHEET) của bảng ${batchId}`);
  assert.equal(names[rule.id], 'phụ phí "Phí TEST F259"');
});

test('F289: ghi nhớ tự điền PPXD/VAT ghi chữ (không ghi mã EXCL), phần trăm kiểu Việt; gợi ý "giống lần trước" cũng vậy', async () => {
  const skillId = randomUUID();
  await prisma.partnerSkill.create({ data: { id: skillId, partnerId: randomUUID(), partnerName: 'TEST', skillCode: 'SKILL_F289_TEST', status: 'ACTIVE',
    sheetSignatureJson: '[]', skillMarkdown: '', createdAt: '2026-12-27', updatedAt: '2026-12-27',
    defaultsJson: JSON.stringify({ fuelStatus: 'UNKNOWN', vatStatus: 'UNKNOWN' }),
    sheetOverridesJson: JSON.stringify([{ sheetName: 'AIR F289', fuelStatus: 'EXCL', fuelRatePercent: 22.5, vatStatus: 'INCLUDED', vatRatePercent: 0 }]),
    surchargeTemplatesJson: '[]', qaHistoryJson: '[]' } });
  try {
    const output = { items: [{ sourceSheetOrPage: 'AIR F289', fuelStatus: 'UNKNOWN', vatStatus: 'UNKNOWN' }], surcharges: [] };
    const result = await skill.applySkillToParsedData(skillId, output);
    assert.equal(output.items[0].fuelRatePercent, 22.5);
    assert.deepEqual(result.autoResolvedEntries.map((e) => e.answerSummary).sort(), [
      'Ghi nhớ SKILL_F289_TEST tự điền: cộng PPXD 22,5%',
      'Ghi nhớ SKILL_F289_TEST tự điền: giá đã gồm VAT',
    ]);
    const { withPreviousAnswer } = require('../../src/modules/skill/lib/previous-answer');
    const [first] = withPreviousAnswer('FUEL', [], { status: 'EXCL', ratePercent: 22.5, filename: 'a.xlsx', answeredOn: '27/12/2026' }, false);
    assert.equal(first.label, 'Chưa gồm, cộng 22,5% (giống lần trước: a.xlsx, 27/12/2026)');
  } finally {
    await prisma.partnerSkill.delete({ where: { id: skillId } });
  }
});

test('F313: cột vùng ghi mã nước ("Zone 1- HK", "Zone 3-JP/CN/TW/KR") chỉ dành cho các nước đó', async () => {
  const id = await seedBatch('ACTIVE');
  await prisma.candidateItem.deleteMany({ where: { batchId: id } });
  const col = (destZone, baseRate, seq) => addItem(id, { regionCode: 'MULTI_ZONE', destZone, baseRate, rowSequence: seq,
    serviceCode: `${id}-${seq}`, carrierCode: 'UPS', serviceName: 'UPS SAVER 1' });
  await col('UPS SAVER 1 · Zone 1- HK', 800000, 1);
  await col('UPS SAVER 1 · Zone 1- SG', 810000, 2);
  await col('UPS SAVER 1 · Zone 3-JP/CN/TW/KR', 1400000, 3);
  const zone = (countryName, zoneCode) => prisma.countryZoneMapping.create({ data: { id: randomUUID(), receiptId: id, partnerId: id,
    carrierCode: 'UPS', countryName, zoneCode, sourceSheetName: 'ZONE', sourceRowIndex: 1 } });
  // Bảng vùng chung của hãng: Hồng Kông, Singapore, Thái Lan cùng Zone 1; Nhật ở Zone 0
  await zone('Hong Kong', 'Zone 1');
  await zone('Singapore', 'Zone 1');
  await zone('Thailand', 'Zone 1');
  await zone('Japan', 'Zone 0');
  const zonesFor = async (country) =>
    (await quote.compareQuotes({ region: 'ALL', country, weightKg: 1, requireVat: false, batchId: id, shipDate: '2026-06-01' }))
      .options.filter((o) => o.is_quotable).map((o) => o.dest_zone).sort();
  assert.deepEqual(await zonesFor('Hong Kong'), ['UPS SAVER 1 · Zone 1- HK'], 'Hồng Kông không được lấy giá cột Singapore');
  assert.deepEqual(await zonesFor('Singapore'), ['UPS SAVER 1 · Zone 1- SG']);
  assert.deepEqual(await zonesFor('Thailand'), [], 'Thái Lan không có cột riêng: không lấy giá cột HK/SG');
  assert.deepEqual(await zonesFor('Japan'), ['UPS SAVER 1 · Zone 3-JP/CN/TW/KR'], 'cột ghi JP thì Nhật có giá');
});

test('F315: nhãn cột ghi mã nước — nước không có tên trong nhãn không lấy giá, dấu phẩy/"Others", sheet riêng một nước, chữ lạ', async () => {
  const { labelCountryCodes, labelServes, englishCountryName, countryCodeOf } = require('../../src/domain/zone-label-countries');
  // Danh sách ngăn bằng dấu phẩy, gạch dài; "Others" ở cuối thì không coi là danh sách đóng
  assert.deepEqual(labelCountryCodes('UPS SAVER · Zone 3-JP,CN,TW,KR'), ['JP', 'CN', 'TW', 'KR']);
  assert.deepEqual(labelCountryCodes('Zone 1 – HK & MO'), ['HK', 'MO']);
  assert.equal(labelCountryCodes('Zone 6-DE/FR/Others'), null);
  assert.equal(labelCountryCodes('Zone 3- JP CN'), null);
  // Chữ trùng tên thuộc tính của object không làm sập
  for (const odd of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    assert.equal(englishCountryName(odd), odd);
    assert.equal(countryCodeOf(odd), null);
  }
  const id = await seedBatch('ACTIVE');
  await prisma.candidateItem.deleteMany({ where: { batchId: id } });
  const col = (destZone, seq, sheet = 'UPS') => addItem(id, { regionCode: 'MULTI_ZONE', destZone, rowSequence: seq,
    serviceCode: `${id}-${seq}`, carrierCode: 'UPS', sourceSheetName: sheet });
  await col('Zone 6-DE/FR/NL/IT/GB', 1);
  await col('Zone 1- HK', 2, 'UPS THAILAND');
  const zone = (countryName, zoneCode) => prisma.countryZoneMapping.create({ data: { id: randomUUID(), receiptId: id, partnerId: id,
    carrierCode: 'UPS', countryName, zoneCode, sourceSheetName: 'ZONE', sourceRowIndex: 1 } });
  await zone('Norway', 'Zone 6');
  await zone('Germany', 'Zone 6');
  const zonesFor = async (country) =>
    (await quote.compareQuotes({ region: 'ALL', country, weightKg: 1, requireVat: false, batchId: id, shipDate: '2026-06-01' }))
      .options.filter((o) => o.is_quotable).map((o) => o.dest_zone);
  assert.deepEqual(await zonesFor('Norway'), [], 'cột chỉ ghi DE/FR/NL/IT/GB: Na Uy cùng Zone 6 vẫn không lấy giá');
  assert.deepEqual(await zonesFor('Germany'), ['Zone 6-DE/FR/NL/IT/GB']);
  // Sheet riêng của một nước: tên cột là điểm trung chuyển, không phải nước nhận
  assert.deepEqual(await zonesFor('Thailand'), ['Zone 1- HK']);
  await assert.doesNotReject(() => zonesFor('constructor'));
  assert.equal(labelServes('Zone 1- HK', 'Brunei'), false);
});

test('F317: nhãn cột — chỉ tin danh sách mã khi cả đoạn nhãn chỉ có mã', () => {
  const { labelCountryCodes } = require('../../src/domain/zone-label-countries');
  // Sau mã là chữ khác: không chắc danh sách đã hết, giữ cách khớp cũ (null); dấu ngăn rõ ràng thì tin danh sách
  for (const unsure of ['Zone 1- HK, gửi từ HN', 'Zone 1- HK / 0.5-20kg', 'Zone 1- HK to HN', 'Zone 5- US/CA by air']) assert.equal(labelCountryCodes(unsure), null, unsure);
  assert.deepEqual(labelCountryCodes('UPS SAVER 1 · Zone 1- HK · gửi từ Hà Nội'), ['HK']);
  assert.equal(labelCountryCodes('Zone 5- US/CA (lô > 71kg)'), null);
  assert.deepEqual(labelCountryCodes('Zone 3-JP/CN/TW/KR'), ['JP', 'CN', 'TW', 'KR']);
  assert.equal(labelCountryCodes('Zone 6-DE/FR/Others'), null);
  assert.equal(labelCountryCodes('Zone 6-DE/FR, các nước khác'), null);
  assert.equal(labelCountryCodes('Zone 3- JP CN'), null);
});

test('F318: nhãn cột — sau mã còn chữ khác thì không chắc danh sách đã hết (giữ cách khớp cũ)', () => {
  const { labelCountryCodes } = require('../../src/domain/zone-label-countries');
  for (const open of ['Zone 1 - HK, Macau', 'Zone 1-HK/Macau', 'Zone 3 - JP-KR', 'Zone 6-DE/FR and others', 'Zone 6-DE/FR...']) {
    assert.equal(labelCountryCodes(open), null, open);
  }
  for (const unsure of ['Zone 1- HK in USD', 'Zone 1 - HK AT COST', 'Zone 3-JP/KR no fuel', 'Zone 1- HK - Hong Kong', 'Zone 3- JP CN · gửi từ Hà Nội']) {
    assert.equal(labelCountryCodes(unsure), null, unsure);
  }
});

test('F323: nhãn cột — dấu ngăn lạ, nhãn bị cắt, mã viết thường thì không tin; sheet ghi tên nước vẫn quyết như trước', async () => {
  const { labelCountryCodes, labelServes } = require('../../src/domain/zone-label-countries');
  for (const unsure of ['Zone 1- HK (incl. Macau)', 'Zone 1- HK; MO', 'Zone 1- HK: Macau', 'Zone 1- HK • MO', 'Zone 2 - in (USD)', 'Zone 2 - it', 'zone 1- hk']) {
    assert.equal(labelCountryCodes(unsure), null, unsure);
  }
  // Nhãn bị cắt khi đọc file (40/50/65 ký tự; tên dịch vụ 30 ký tự): danh sách mã có thể thiếu nước
  const cut = 'UPS WORLDWIDE EXPRESS SAVERS · Zone 3-JP/CN/TW/KR'.slice(0, 40);
  assert.equal(cut, 'UPS WORLDWIDE EXPRESS SAVERS · Zone 3-JP');
  assert.equal(labelCountryCodes(cut), null);
  assert.equal(labelCountryCodes(`${cut} · gửi từ Hà Nội`), null, 'nhãn bị cắt rồi mới gắn nơi gửi');
  assert.equal(labelCountryCodes('Zone 13 - JP /CN /TW /KR /SG · Bảng 1'), null, 'đoạn mã không phải đoạn cuối');
  assert.equal(labelCountryCodes('Expres · Zone 3-JP/CN/TW/KR/SG · Bảng 1'), null);
  // Tiêu đề nhiều dòng: dòng khác nhắc nước khác / "Others" thì danh sách mã chưa đủ
  assert.equal(labelCountryCodes('Zone 1- HK · Macau'), null);
  assert.equal(labelCountryCodes('Macau · Zone 1- HK'), null);
  assert.equal(labelCountryCodes('Others · Zone 6-DE/FR'), null);
  assert.equal(labelCountryCodes('Asia khác · Zone 1- HK'), null);
  assert.equal(labelCountryCodes('EUROPE BY DE · Zone 6-FR'), null);
  assert.deepEqual(labelCountryCodes('UPS SAVER 1 · Zone 1- HK · gửi từ Hà Nội'), ['HK']);
  assert.deepEqual(labelCountryCodes('UPS EXPIDITED 1 · Zone 6-DE/FR/NL/IT/GB · gửi từ TP.HCM'), ['DE', 'FR', 'NL', 'IT', 'GB']);
  // Không nhận ra nước Sales gõ: không chắc, để bảng vùng quyết; "lao" không dấu vẫn là Lào
  assert.equal(labelServes('Zone 1- HK', 'Xứ lạ TEST'), undefined);
  assert.equal(labelServes('Zone 1- LA', 'lao'), true);
  const id = await seedBatch('ACTIVE');
  await prisma.candidateItem.deleteMany({ where: { batchId: id } });
  const col = (destZone, seq, sheet) => addItem(id, { regionCode: 'MULTI_ZONE', destZone, rowSequence: seq,
    serviceCode: `${id}-${seq}`, carrierCode: 'UPS', sourceSheetName: sheet });
  await col('Zone 1- HK', 1, 'THÁI LAN - MỸ PHẨM');
  await col('Zone 1- LA', 2, 'LÀO - TRUCK');
  await col('Zone 1- HK (incl. Macau)', 3, 'UPS');
  const zone = (countryName, zoneCode) => prisma.countryZoneMapping.create({ data: { id: randomUUID(), receiptId: id, partnerId: id,
    carrierCode: 'UPS', countryName, zoneCode, sourceSheetName: 'ZONE', sourceRowIndex: 1 } });
  await zone('Macau', 'Zone 1');
  const zonesFor = async (country) =>
    (await quote.compareQuotes({ region: 'ALL', country, weightKg: 1, requireVat: false, batchId: id, shipDate: '2026-06-01' }))
      .options.filter((o) => o.is_quotable).map((o) => o.dest_zone).sort();
  assert.deepEqual(await zonesFor('Thái Lan'), ['Zone 1- HK'], 'sheet riêng Thái Lan (có chữ "mỹ phẩm"): cột HK là điểm trung chuyển, vẫn lấy giá');
  assert.deepEqual(await zonesFor('lao'), ['Zone 1- LA']);
  assert.deepEqual(await zonesFor('Macau'), ['Zone 1- HK (incl. Macau)'], 'nhãn có thêm chữ: bảng vùng quyết như trước');
});

test('F326: So sánh giá nhận thêm tên Việt Nga, Thổ Nhĩ Kỳ, Mã Lai, Miến Điện, Tân Tây Lan (và vài tên gõ không dấu)', () => {
  const { englishCountryName } = require('../../src/domain/zone-label-countries');
  for (const [vi, en] of [['Nga', 'Russia'], ['Thổ Nhĩ Kỳ', 'Turkey'], ['Mã Lai', 'Malaysia'], ['ma lai', 'Malaysia'], ['Miến Điện', 'Myanmar'],
    ['mien dien', 'Myanmar'], ['Tân Tây Lan', 'New Zealand'], ['lao', 'Laos'], ['thai lan', 'Thailand'], ['trung quoc', 'China']]) {
    assert.equal(englishCountryName(vi), en, vi);
  }
  assert.equal(englishCountryName('Germany'), 'Germany');
  // Tuyến riêng New Zealand (mã NZ) cũng nhận "Tân Tây Lan"
  const { destinationMatch } = require('../../src/domain/destination');
  assert.equal(destinationMatch('Tân Tây Lan', { regionCode: 'NZ', destZone: 'New Zealand' }), 'OK');
  // Cột ghi mã nước: tên Việt ra cùng kết quả như tên Anh
  const { labelServes } = require('../../src/domain/zone-label-countries');
  assert.equal(labelServes('Zone 3-AU', 'Tân Tây Lan'), false);
  assert.equal(labelServes('Zone 3-AU', 'New Zealand'), false);
  assert.equal(labelServes('Zone 3-NZ', 'Tân Tây Lan'), true);
  assert.equal(labelServes('Zone 2- US', 'Hoa Kỳ'), true);
});

test('F316: tìm nhanh — AI trả tên nước tiếng Việt ("Mỹ") với "Tất cả tuyến" vẫn giữ bảng giá riêng tuyến Mỹ', async () => {
  const id = await seedBatch('ACTIVE');
  await prisma.countryZoneMapping.create({ data: { id: randomUUID(), receiptId: id, partnerId: id,
    carrierCode: 'DHL', countryName: 'United States', zoneCode: 'Zone 5', sourceSheetName: 'ZONE', sourceRowIndex: 1 } });
  const smart = new QuoteService(prisma, { parseNaturalQuoteQuery: async () => ({ country: 'Mỹ', region: 'ALL', weight_kg: 1 }) });
  const found = (await smart.smartQueryQuotes({ query: 'TEST', requireVat: false })).options.filter((o) => o.service_code === id);
  assert.equal(found.length, 1, 'bảng tuyến USA phải có trong kết quả');
});

test('F319: tìm nhanh — AI trả "Anh" với "Tất cả tuyến": giữ bảng tuyến UK, không kéo thêm bảng châu Âu', async () => {
  const id = await seedBatch('ACTIVE');
  await prisma.candidateItem.updateMany({ where: { batchId: id }, data: { regionCode: 'UK', destZone: 'UK', serviceCode: `${id}-uk` } });
  await addItem(id, { regionCode: 'EU', destZone: 'Germany', serviceCode: `${id}-eu`, rowSequence: 2 });
  await prisma.countryZoneMapping.create({ data: { id: randomUUID(), receiptId: id, partnerId: id,
    carrierCode: 'DHL', countryName: 'United Kingdom', zoneCode: 'Zone 6', sourceSheetName: 'ZONE', sourceRowIndex: 1 } });
  const smart = new QuoteService(prisma, { parseNaturalQuoteQuery: async () => ({ country: 'Anh', region: 'ALL', weight_kg: 1 }) });
  const codes = (await smart.smartQueryQuotes({ query: 'TEST', requireVat: false })).options.map((o) => o.service_code).filter((c) => c.startsWith(id));
  assert.deepEqual(codes, [`${id}-uk`], 'giá cột Germany không phải giá đi Anh');
});

test('F320: "Hàn Quốc"/"Korea" không lấy vùng của dòng "Korea, North" trong bảng vùng', async () => {
  const id = await seedBatch('ACTIVE');
  await prisma.candidateItem.deleteMany({ where: { batchId: id } });
  for (const [z, seq] of [['Zone 3', 1], ['Zone 9', 2]]) {
    await addItem(id, { regionCode: 'MULTI_ZONE', destZone: z, rowSequence: seq, serviceCode: `${id}-${seq}`, carrierCode: 'UPS' });
  }
  for (const [name, z] of [['Korea, South', 'Zone 3'], ['Korea, North', 'Zone 9']]) {
    await prisma.countryZoneMapping.create({ data: { id: randomUUID(), receiptId: id, partnerId: id,
      carrierCode: 'UPS', countryName: name, zoneCode: z, sourceSheetName: 'ZONE', sourceRowIndex: 1 } });
  }
  const zonesFor = async (country) =>
    (await quote.compareQuotes({ region: 'ALL', country, weightKg: 1, requireVat: false, batchId: id, shipDate: '2026-06-01' }))
      .options.filter((o) => o.is_quotable).map((o) => o.dest_zone);
  assert.deepEqual(await zonesFor('Hàn Quốc'), ['Zone 3']);
  assert.deepEqual(await zonesFor('Korea'), ['Zone 3']);
  assert.deepEqual(await zonesFor('Korea, North'), ['Zone 9'], 'hỏi đích danh Triều Tiên thì vẫn ra');
});

test('F314: gõ tên nước tiếng Việt ("Mỹ", "Nhật Bản", "Anh") cũng tra được bảng vùng tiếng Anh của hãng', async () => {
  const id = await seedBatch('ACTIVE');
  await prisma.candidateItem.deleteMany({ where: { batchId: id } });
  const col = (destZone, seq) => addItem(id, { regionCode: 'MULTI_ZONE', destZone, rowSequence: seq, serviceCode: `${id}-${seq}`, carrierCode: 'UPS' });
  await col('Zone 5', 1);
  await col('Zone 3', 2);
  await col('Zone 6', 3);
  const zone = (countryName, zoneCode) => prisma.countryZoneMapping.create({ data: { id: randomUUID(), receiptId: id, partnerId: id,
    carrierCode: 'UPS', countryName, zoneCode, sourceSheetName: 'ZONE', sourceRowIndex: 1 } });
  await zone('United States', 'Zone 5');
  await zone('Japan*', 'Zone 3');
  await zone('United Kingdom', 'Zone 6');
  const zonesFor = async (country) =>
    (await quote.compareQuotes({ region: 'ALL', country, weightKg: 1, requireVat: false, batchId: id, shipDate: '2026-06-01' }))
      .options.filter((o) => o.is_quotable).map((o) => o.dest_zone);
  for (const [vi, en, z] of [['Mỹ', 'USA', 'Zone 5'], ['Hoa Kỳ', 'United States', 'Zone 5'], ['Nhật Bản', 'Japan', 'Zone 3'], ['Anh', 'United Kingdom', 'Zone 6']]) {
    assert.deepEqual(await zonesFor(en), [z], en);
    assert.deepEqual(await zonesFor(vi), [z], `${vi} phải ra như ${en}`);
  }
});

test('N44: chọn đích danh bảng đang dùng nhưng ngày gửi ngoài hạn của bảng: chỉ tính thử (NHAP-), không ra phiếu chính thức', async () => {
  const id = await seedBatch('ACTIVE');
  // Trong hạn: chọn đích danh vẫn là phiếu chính thức
  const ok = await simulate(id, { batchId: id, shipDate: '2026-06-01' });
  assert.equal(ok.is_preview_unconfirmed, false);
  assert.doesNotMatch(ok.snapshot_code, /^NHAP-/);
  await prisma.candidateBatch.update({ where: { id }, data: { effectiveTo: '2026-02-01' } });
  const late = await simulate(id, { batchId: id, shipDate: '2026-06-01' });
  assert.equal(late.is_preview_unconfirmed, true);
  assert.match(late.snapshot_code, /^NHAP-/);
  // Ngày gửi trước ngày bắt đầu hiệu lực cũng vậy
  const early = await simulate(id, { batchId: id, shipDate: '2025-12-01' });
  assert.equal(early.is_preview_unconfirmed, true);
  // Không chọn bảng: bảng hết hạn không được dùng
  await assert.rejects(() => simulate(id, { shipDate: '2026-06-01' }), /Không có bảng cước đang áp dụng/);
  // So sánh giá trên đúng bảng đó: không cho gửi khách
  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 1, requireVat: false, batchId: id, shipDate: '2026-06-01' });
  assert.ok(cmp.options.length > 0);
  assert.ok(cmp.options.every((o) => o.export_block_reason && !o.customer_message));
});
