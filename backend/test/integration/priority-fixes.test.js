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
const { DomainPricingEngine, buildRemoteZipLookupKeys } = require('../../src/domain/pricing-engine.service');
const { exportBlockReason } = require('../../src/domain/export-gate');
const { PrismaService } = require('../../src/infrastructure/prisma/prisma.service');
const { CandidateService } = require('../../src/modules/candidate/candidate.service');
const { QuoteService } = require('../../src/modules/quote/quote.service');
const { IntakeService } = require('../../src/modules/intake/intake.service');
const { ParserDispatcher } = require('../../src/modules/parser/parser.dispatcher');
const { AiVisionParserStrategy } = require('../../src/modules/parser/strategies/ai-vision.strategy');
const { ExcelParserStrategy } = require('../../src/modules/parser/strategies/excel-parser.strategy');
const AdmZip = require('adm-zip');
const engine = new DomainPricingEngine();

function rate(overrides = {}) {
  return { id: randomUUID(), batchId: 'batch', receiptId: 'receipt', rowSequence: 1,
    partnerId: 'SPT', carrierCode: 'DHL', serviceCode: 'TEST', serviceName: 'TEST',
    serviceType: 'FLAT', regionCode: 'USA', destZone: 'USA', weightFrom: 0.5,
    weightTo: 30, weightStep: 0.5, rateUnit: 'PER_SHIPMENT', currency: 'VND',
    baseRate: 100000, fuelStatus: 'INCLUDED', vatStatus: 'INCLUDED', dimDivisor: 5000,
    provenance: { type: 'EXCEL_CELL', fileName: 'test.xlsx', sheetName: 'TEST', cellAddress: 'B2' },
    ruleCheckStatus: 'VALID', ruleViolationReasons: [], ...overrides };
}
function calculate({ rates = [rate()], request = {}, fees = [], commodities = [], remote = [], options = {} } = {}) {
  return engine.calculateQuote({ serviceCode: 'TEST', region: 'USA', weightKg: 1,
    requireVat: false, ...request }, rates, commodities, new Map(remote.map((r, i) => [String(i), r])), fees, options);
}
test('F146: "COMBO 5KG" (trọn gói) và ">5KG" (theo kg) cùng mốc 5: hàng đúng 5 kg lấy giá combo, không tùy thứ tự dòng', () => {
  const combo = rate({ weightFrom: 5, weightTo: 5, rateUnit: 'PER_SHIPMENT', baseRate: 500000, provenance: { type: 'EXCEL_CELL', fileName: 't.xlsx', sheetName: 'TEST', cellAddress: 'B10' } });
  const perKg = rate({ weightFrom: 5, weightTo: 10.99, rateUnit: 'PER_KG', baseRate: 90000, provenance: { type: 'EXCEL_CELL', fileName: 't.xlsx', sheetName: 'TEST', cellAddress: 'B11' } });
  for (const rates of [[combo, perKg], [perKg, combo]]) {
    assert.equal(calculate({ rates, request: { weightKg: 5 } }).provenance.cellAddress, 'B10');
    assert.equal(calculate({ rates, request: { weightKg: 5.2 } }).provenance.cellAddress, 'B11');
  }
});
function fee(overrides = {}) {
  return { commodityCode: 'SECURITY', commodityNameVi: 'Security', targetRegion: 'ALL',
    surchargeAmount: 20000, surchargeUnit: 'PER_SHIPMENT', ...overrides };
}

for (const unit of ['UNKNOWN_AMOUNT', 'NOTE_ONLY']) {
  test(`RV-02 blocks mandatory ${unit}`, () => {
    const r = calculate({ fees: [fee({ surchargeUnit: unit, surchargeAmount: 0 })] });
    assert.equal(r.isQuotable, false);
    assert.equal(r.level3FinalAllin, undefined);
    assert(r.breakdown.some((b) => b.status === 'UNKNOWN' && b.code.includes('SECURITY')));
  });
}
test('VAT EXCL without percentage never guesses 8%', () => {
  const r = calculate({ rates: [rate({ vatStatus: 'EXCL', vatRatePercent: null })], request: { requireVat: true } });
  assert.equal(r.isQuotable, false);
  assert(r.breakdown.some((b) => b.code === 'TAX_VAT' && b.status === 'UNKNOWN'));
});
test('UNKNOWN VAT cannot produce final ALL-IN even without invoice', () => {
  assert.equal(calculate({ rates: [rate({ vatStatus: 'UNKNOWN', vatRatePercent: null })] }).isQuotable, false);
});
// Engine trả kết quả BLOCKED có cấu trúc (không ném lỗi): phải không ra tiền và không báo giá được
function assertWeightBlocked(r) {
  assert.equal(r.isQuotable, false);
  assert.equal(r.quoteStatus, 'BLOCKED');
  assert.equal(r.level1RawRate, 0);
  assert.equal(r.level3FinalAllin, undefined);
  assert(r.breakdown.some((x) => x.code === 'WEIGHT_GAP' && x.status === 'UNKNOWN'));
}
test('weight above table maximum is rejected', () => {
  assertWeightBlocked(calculate({ request: { weightKg: 50 } }));
});
test('PER_KG gap is rejected rather than borrowing next bracket', () => {
  assertWeightBlocked(calculate({ rates: [rate({ rateUnit: 'PER_KG', weightFrom: 30 })] }));
});
test('minimum billable weight applies before rounding', () => {
  const r = calculate({ rates: [rate({ rateUnit: 'PER_KG', weightFrom: 100, weightTo: 299,
    minBillableWeight: 100, baseRate: 85000 })], request: { weightKg: 80 } });
  assert.equal(r.chargeableWeightKg, 100);
  assert.equal(r.level1RawRate, 8500000);
});
test('rounded PER_KG weight selects the new bracket', () => {
  const r = calculate({ rates: [rate({ rateUnit: 'PER_KG', weightFrom: 30, weightTo: 99.99, baseRate: 10, currency: 'EUR' }),
    rate({ rateUnit: 'PER_KG', weightFrom: 100, weightTo: 200, baseRate: 8, currency: 'EUR' })], request: { weightKg: 99.9 } });
  assert.equal(r.chargeableWeightKg, 100);
  assert.equal(r.level1RawRate, 800);
});
test('foreign-currency precision retained and mixed VND fee blocked', () => {
  const rates = [rate({ rateUnit: 'PER_KG', baseRate: 3.5, currency: 'EUR' })];
  assert.equal(calculate({ rates, request: { weightKg: 3.5 } }).level1RawRate, 12.25);
  assert.equal(calculate({ rates, fees: [fee()] }).isQuotable, false);
});
test('commodity cannot fall back to another partner, sheet or receipt', () => {
  for (const mismatch of [{ partnerId: 'OTHER' }, { sourceSheetName: 'OTHER' }, { receiptId: 'OTHER' }, { serviceCode: 'OTHER' }]) {
    const r = calculate({ request: { commodityCode: 'SPECIAL' }, commodities: [{
      ...fee(), partnerId: 'SPT', commodityCode: 'SPECIAL', ...mismatch,
    }] });
    assert.equal(r.isQuotable, false, JSON.stringify(mismatch));
  }
});
test('commodity minimum charge is retained', () => {
  const r = calculate({ request: { commodityCode: 'SPECIAL' }, commodities: [{ ...fee(), partnerId: 'SPT',
    commodityCode: 'SPECIAL', surchargeAmount: 25000, surchargeUnit: 'PER_KG', minSurchargeAmount: 200000 }] });
  assert.equal(r.level3FinalAllin, 300000);
});
test('RV-06 conflicting peak rules block rather than choosing first', () => {
  const r = calculate({ request: { countryHint: 'USA' }, fees: [fee({ commodityCode: 'DHL_PEAK_AMERICAS', targetRegion: 'AMERICAS' }),
    fee({ commodityCode: 'DHL_PEAK_AMERICAS', targetRegion: 'AMERICAS', surchargeAmount: 40000 })] });
  assert.equal(r.isQuotable, false);
});
test('postal normalization preserves full country-specific prefixes', () => {
  assert(buildRemoteZipLookupKeys('AB361AA', 'UK').includes('AB36'));
  assert(buildRemoteZipLookupKeys('A0A0B1', 'CANADA').includes('A0A'));
  assert(buildRemoteZipLookupKeys('01002-1234', 'USA').includes('01002'));
  assert(!buildRemoteZipLookupKeys('AB36', 'UK').includes('0AB36'));
});
test('remote rows from another country cannot be applied', () => {
  const r = calculate({ request: { destinationZip: '90001' }, remote: [{ partnerId: 'SPT', targetRegion: 'UK',
    zipcode: '90001', zoneType: 'REMOTE', surchargeAmount: 500000 }], options: { partnerHasRemoteCatalog: false } });
  assert(r.assumptions.some((a) => a.code === 'REMOTE_AREA_UNCHECKED'));
  assert(!r.breakdown.some((b) => b.amount === 500000));
});
test('intake keeps every newly extracted rule pending or NEED_REVIEW', () => {
  const intake = Object.create(IntakeService.prototype);
  const rows = intake.buildSurchargeRows(['COMMODITY', 'REMOTE_ZIPCODE', 'MANDATORY_FEE', 'UNSUPPORTED_RULE'].map((ruleCategory) => ({
    ...fee(), partnerId: 'SPT', ruleCategory, chargeScope: 'SHIPMENT_CONDITIONAL', sourceSheetName: 'TEST', sourceRowIndex: 4,
  })), 'receipt', 'SPT', 'test.xlsx');
  assert(rows.every((r) => ['PENDING_REVIEW', 'NEED_REVIEW'].includes(r.ruleStatus)));
});
function workbook(sheetName, note, currency = '') {
  const z = new AdmZip();
  z.addFile('xl/workbook.xml', Buffer.from(`<workbook xmlns:r="r"><sheets><sheet name="${sheetName}" r:id="rId1"/></sheets></workbook>`));
  z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Weight</t></is></c><c r="B1" t="inlineStr"><is><t>USA ${currency}</t></is></c></row>
    <row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>${currency ? '3.5' : '200000'}</v></c></row>
    <row r="3"><c r="A3"><v>2</v></c><c r="B3"><v>${currency ? '4.5' : '300000'}</v></c></row>
    <row r="4"><c r="A4" t="inlineStr"><is><t>${note}</t></is></c></row></sheetData></worksheet>`));
  return z.toBuffer();
}
test('F142: dòng giá giữ đúng số thứ tự sheet trong file', async () => {
  const z = new AdmZip();
  z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="AIR TEST" r:id="rId1"/><sheet name="AIR TEST ALLIN" r:id="rId2"/></sheets></workbook>'));
  const sheet = (price) => Buffer.from(`<worksheet><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Weight</t></is></c><c r="B1" t="inlineStr"><is><t>USA</t></is></c></row>
    <row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>${price}</v></c></row>
    <row r="3"><c r="A3"><v>2</v></c><c r="B3"><v>${price + 100000}</v></c></row></sheetData></worksheet>`);
  z.addFile('xl/worksheets/sheet1.xml', sheet(200000));
  z.addFile('xl/worksheets/sheet2.xml', sheet(250000));
  const gateway = { isConfigured: () => false };
  const out = await new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway)
    .parseFileWithMetadata(z.toBuffer(), 't.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'T', 'T');
  const intake = Object.create(IntakeService.prototype);
  const { candidateRows } = intake.buildCandidateRows(out.items, 'batch', 'T', 't.xlsx');
  const index = new Map(candidateRows.map((r) => [r.sourceSheetName, r.sourceSheetIndex]));
  assert.equal(index.size, 2);
  assert.equal(index.get('AIR TEST'), 0);
  assert.equal(index.get('AIR TEST ALLIN'), 1);
});
test('import-tax inclusion does not imply fuel inclusion', () => {
  const w = new ExcelParserStrategy().parseWorkbook(workbook('USA BAO THUẾ', 'Bao thuế nhập khẩu'), 'TEST', 'TEST');
  assert.equal(w.items.length, 2);
  assert(w.items.every((i) => i.fuelStatus === 'UNKNOWN'));
});
test('AUD currency is not misclassified by dollar token', () => {
  const w = new ExcelParserStrategy().parseWorkbook(workbook('AU AIR', '', 'AUD $'), 'TEST', 'TEST');
  assert(w.items.length > 0);
  assert(w.items.every((i) => i.currency === 'AUD'));
});
for (const status of ['MISSING_KEY', 'AUTH_ERROR', 'QUOTA_EXCEEDED', 'TIMEOUT', 'UPSTREAM_ERROR']) {
  test(`Zero Mock: PDF/image ${status} yields no fake rates`, async () => {
    const gateway = { isConfigured: () => false, extractRateTableFromImage: async () => ({ status, rows: [] }) };
    const dispatcher = new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway);
    for (const [filename, mime] of [['test.pdf', 'application/pdf'], ['test.png', 'image/png']]) {
      const out = await dispatcher.parseFileWithMetadata(Buffer.from('test'), filename, mime, 'TEST', 'TEST');
      assert.equal(out.items.length, 0);
      assert.equal(out.ingestionMode, 'AI_UNAVAILABLE');
    }
  });
}
test('DHL real workbook regression: 640 rates, 8 fees, 234 zones, unknown fuel/VAT', needsRealFiles, () => {
  const tn = path.resolve(root, '../tn');
  const filename = fs.readdirSync(tn).find((n) => n.startsWith('SPT_BGDL_') && !n.includes('CHUYENTUYEN'));
  const w = new ExcelParserStrategy().parseWorkbook(fs.readFileSync(path.join(tn, filename)), 'SPT EXPRESS', 'SPT');
  const rows = w.items.filter((i) => i.sheetName === 'DHL - Duoi 31kg');
  assert.equal(rows.length, 640);
  assert.equal(w.surcharges.filter((i) => i.sourceSheetName === 'DHL - Duoi 31kg').length, 8);
  assert.equal(w.countryZones.filter((i) => i.sourceSheetName === 'DHL - ZONE').length, 234);
  assert(rows.every((r) => r.fuelStatus === 'UNKNOWN' && r.vatStatus === 'UNKNOWN'));
});

let temp, prisma, quote, candidate;
before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-priority-'));
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').replace(/\\/g, '/')}` } } });
  await prisma.$connect();
  quote = new QuoteService(prisma, {});
  candidate = new CandidateService(prisma);
});
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});
async function seed(overrides = {}) {
  const id = randomUUID();
  await prisma.sourceReceipt.create({ data: { id, receiptCode: id, partnerId: id, partnerName: 'TEST',
    channel: 'TEST', receivedAt: '2026-12-05', sourceFilename: 'test.xlsx', fileSha256: id,
    fileSizeBytes: 1, intakeStatus: 'PARSED' } });
  await prisma.candidateBatch.create({ data: { id, receiptId: id, batchCode: id, parserVersion: 'test',
    batchStatus: 'ACTIVE', totalRowsExtracted: 1, effectiveFrom: '2026-01-01' } });
  await prisma.candidateItem.create({ data: { id, batchId: id, rowSequence: 1, partnerId: id,
    carrierCode: 'DHL', serviceCode: id, serviceName: 'TEST', serviceType: 'FLAT', regionCode: 'USA',
    destZone: 'USA', weightFrom: 0.5, weightTo: 30, baseRate: 100000, fuelStatus: 'INCLUDED', vatStatus: 'INCLUDED',
    sourceSheetIndex: 0, sourceSheetName: 'TEST', sourceCellAddress: 'B2', sourceRowIndex: 2, sourceColIndex: 2,
    ...overrides } });
  return id;
}
async function addRule(id, overrides = {}) {
  return prisma.surchargeRule.create({ data: { id: randomUUID(), receiptId: id, partnerId: id,
    ruleCategory: 'MANDATORY_FEE', chargeScope: 'MANDATORY_BASELINE', targetRegion: 'ALL',
    commodityCode: 'SECURITY', commodityNameVi: 'Security', surchargeAmount: 20000,
    surchargeUnit: 'PER_SHIPMENT', ruleStatus: 'ACTIVE', sourceSheetName: 'TEST', ...overrides } });
}
test('SQLite: unreviewed source cannot feed active commodity fees', async () => {
  const id = await seed();
  const pending = await seed({ partnerId: id });
  await prisma.sourceReceipt.update({ where: { id: pending }, data: { partnerId: id } });
  await prisma.candidateBatch.update({ where: { id: pending }, data: { batchStatus: 'PENDING_REVIEW' } });
  await addRule(pending, { partnerId: id, ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: 'SPECIAL' });
  const r = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 1, commodityCode: 'SPECIAL', requireVat: false });
  assert.equal(r.is_quotable, false);
});
test('SQLite: expired mandatory fee is never charged', async () => {
  const id = await seed();
  await addRule(id, { effectiveTo: '2025-12-31' });
  const r = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 1, requireVat: false, shipDate: '2026-12-05' });
  assert.equal(r.level3_final_allin, 100000);
});
test('SQLite: NEED_REVIEW mandatory rule blocks all quote entry points', async () => {
  const id = await seed();
  await addRule(id, { ruleStatus: 'NEED_REVIEW' });
  const r = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 1, requireVat: false });
  assert.equal(r.is_quotable, false);
  const comparison = await quote.compareQuotes({ region: 'USA', weightKg: 1, requireVat: false });
  assert.equal(comparison.options.find((o) => o.service_code === id).is_quotable, false);
});
test('SQLite: UK-only remote catalog does not prove USA Metro', async () => {
  const id = await seed();
  await addRule(id, { ruleCategory: 'REMOTE_ZIPCODE', chargeScope: 'SHIPMENT_CONDITIONAL', targetRegion: 'UK',
    zipcodePattern: 'AB36', sourceSheetName: 'UK_REMOTE' });
  const r = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 1, destinationZip: '90001', requireVat: false });
  // Danh mục nước khác không được dùng để kết luận Metro: dòng kiểm tra phải còn UNKNOWN kèm cảnh báo
  assert(r.assumptions.some((a) => a.code === 'REMOTE_AREA_UNCHECKED'));
  assert.equal(r.breakdown.find((b) => b.code === 'SURCHARGE_REMOTE_CHECK').status, 'UNKNOWN');
});
test('SQLite: compact UK postcode finds prefix and blocks missing fee', async () => {
  const id = await seed({ regionCode: 'UK' });
  await addRule(id, { ruleCategory: 'REMOTE_ZIPCODE', chargeScope: 'SHIPMENT_CONDITIONAL', targetRegion: 'UK',
    zipcodePattern: 'AB36', surchargeAmount: 0, surchargeUnit: 'UNKNOWN_AMOUNT', sourceSheetName: 'UK_REMOTE' });
  const r = await quote.simulateQuote({ serviceCode: id, region: 'UK', weightKg: 1, destinationZip: 'AB361AA', requireVat: false });
  assert.equal(r.is_quotable, false);
  assert(r.breakdown.some((b) => b.code.includes('REMOTE') && b.status === 'UNKNOWN'));
});
test('SQLite: approve is separate from activate and HOLD never activates', async () => {
  const id = await seed();
  await prisma.candidateBatch.update({ where: { id }, data: { batchStatus: 'PENDING_REVIEW' } });
  const held = await addRule(id, { ruleStatus: 'HOLD' });
  const pending = await addRule(id, { ruleStatus: 'PENDING_REVIEW', commodityCode: 'GREEN' });
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), /cần kiểm/);
  await candidate.reviewSurchargeRule(pending.id, { rule_status: 'APPROVED', reviewer_name: 'QA' });
  const approved = await candidate.approveBatch(id, 'QA');
  assert.equal(approved.status, 'APPROVED');
  // Thông báo cho người dùng không lộ mã trạng thái/mã kho nội bộ
  assert.doesNotMatch(approved.handoff_message, /\b(ACTIVE|APPROVED|SUPERSEDED|SCHEDULED|P0)\b/);
  assert.equal((await prisma.surchargeRule.findUnique({ where: { id: pending.id } })).ruleStatus, 'APPROVED');
  const activated = await candidate.activateBatch(id, 'QA');
  assert.doesNotMatch(activated.handoff_message, /\b(ACTIVE|APPROVED|SUPERSEDED|SCHEDULED|P0)\b/);
  assert.match(activated.handoff_message, /đang dùng để báo giá/);
  assert.equal((await prisma.surchargeRule.findUnique({ where: { id: held.id } })).ruleStatus, 'HOLD');
  assert.equal((await prisma.surchargeRule.findUnique({ where: { id: pending.id } })).ruleStatus, 'ACTIVE');
  // Duyệt lại bảng đang áp dụng: thông báo dùng lời người dùng, không lộ mã ACTIVE
  await assert.rejects(() => candidate.approveBatch(id, 'QA'), (e) => /"Đang áp dụng"/.test(e.message) && !/ACTIVE/.test(e.message));
});

test('file ghi "chưa gồm phí" chưa tính được: vẫn ra cước cơ bản nhưng có giả định chặn gửi khách', () => {
  const block = (ruleCategory) => ({ partnerId: 'SPT', ruleCategory, ruleStatus: 'HOLD', commodityNameVi: 'Giá chưa gồm phí môi trường', targetRegion: 'ALL' });
  const unsupported = calculate({ options: { blockingSheetRules: [block('UNSUPPORTED_RULE')] } });
  assert.equal(unsupported.isQuotable, true);
  assert.equal(unsupported.level1RawRate, 100000);
  assert.ok(unsupported.assumptions.some((a) => a.code === 'MANDATORY_FEE_NOT_CHARGED'));
  assert.ok(unsupported.breakdown.some((b) => b.code === 'BLOCK_UNSUPPORTED_RULE' && b.status === 'UNKNOWN'));
  const mandatory = calculate({ options: { blockingSheetRules: [block('MANDATORY_FEE')] } });
  assert.equal(mandatory.isQuotable, false);
});

test('kg đầu + mỗi kg tiếp theo (bước 1kg): 1kg, 5kg, 30kg ra đúng công thức, làm tròn lên theo bước', () => {
  const rates = [
    rate({ weightFrom: 1, weightTo: 1, weightStep: 0.5, rateUnit: 'PER_SHIPMENT', baseRate: 250000 }),
    rate({ weightFrom: 2, weightTo: 30, weightStep: 1, rateUnit: 'PER_STEP', baseRate: 45000 }),
  ];
  const price = (weightKg) => calculate({ rates, request: { weightKg } }).level1RawRate;
  assert.equal(price(1), 250000);
  assert.equal(price(5), 250000 + 4 * 45000);
  assert.equal(price(30), 250000 + 29 * 45000);
  assert.equal(price(1.2), 250000 + 45000);
});

test('mốc 5kg + mỗi kg tiếp theo: 10,53kg làm tròn lên 11kg = giá mốc 5kg + 6 bước; 3kg vẫn lấy đúng mốc 3kg', () => {
  const rates = [
    rate({ weightFrom: 3, weightTo: 3, rateUnit: 'PER_SHIPMENT', baseRate: 200000 }),
    rate({ weightFrom: 5, weightTo: 5, rateUnit: 'PER_SHIPMENT', baseRate: 300000 }),
    rate({ weightFrom: 6, weightTo: 30, weightStep: 1, rateUnit: 'PER_STEP', baseRate: 30000 }),
  ];
  const r = calculate({ rates, request: { weightKg: 10.53 } });
  assert.equal(r.isQuotable, true);
  assert.equal(r.chargeableWeightKg, 11);
  assert.equal(r.level1RawRate, 300000 + 6 * 30000);
  assert.equal(calculate({ rates, request: { weightKg: 3 } }).level1RawRate, 200000);
});

test('cân nặng đúng mốc chung của hai mức khác giá: lấy mức thấp nhưng có cảnh báo; không phải mốc thì không cảnh báo', () => {
  const rates = [
    rate({ weightFrom: 0.1, weightTo: 3, rateUnit: 'PER_KG', baseRate: 650000 }),
    rate({ weightFrom: 3, weightTo: 10, rateUnit: 'PER_KG', baseRate: 800000 }),
  ];
  const warned = (weightKg) => calculate({ rates, request: { weightKg } }).assumptions.some((a) => a.code === 'WEIGHT_BOUNDARY_AMBIGUOUS');
  assert.equal(warned(3), true);
  assert.equal(warned(2), false);
  assert.equal(warned(5), false);
  const same = [rate({ weightFrom: 0.1, weightTo: 3, rateUnit: 'PER_KG', baseRate: 700000 }), rate({ weightFrom: 3, weightTo: 10, rateUnit: 'PER_KG', baseRate: 700000 })];
  assert.equal(calculate({ rates: same, request: { weightKg: 3 } }).assumptions.some((a) => a.code === 'WEIGHT_BOUNDARY_AMBIGUOUS'), false);
});

test('dòng giá trọn một mốc cân: cân tính cước là mốc đó (19,6 kg tính 20 kg)', () => {
  const steps = [rate({ weightFrom: 19.5, weightTo: 19.5, baseRate: 1900000 }), rate({ weightFrom: 20, weightTo: 20, baseRate: 2000000, cellAddress: 'B3' })];
  const r = calculate({ rates: steps, request: { weightKg: 19.6 } });
  assert.equal(r.chargeableWeightKg, 20);
  assert.equal(r.level1RawRate, 2000000);
  assert.equal(calculate({ rates: steps, request: { weightKg: 20 } }).chargeableWeightKg, 20);
});

test('F32: mã tiền tệ tỷ giá phải là 3 chữ cái và không phải VND', () => {
  const { assertCurrencyCode } = require('../../src/domain/fx-sanity');
  assert.equal(assertCurrencyCode(' usd '), 'USD');
  for (const bad of ['', 'US', 'USDT', 'U$D', '../x', 'VND', 'vnd', 'X'.repeat(500)]) {
    assert.throws(() => assertCurrencyCode(bad), (e) => e.getStatus() === 400 && !/\b[A-Z_]{4,}\b/.test(e.message), bad);
  }
});
test('F68: AI trích câu chỉ áp cho một khoảng cân thì không áp PPXD/VAT cho mọi mức cân của sheet', async () => {
  const note = 'Đối với mức từ 21kg: giá đã bao gồm phụ phí xăng dầu và VAT';
  const code = new ExcelParserStrategy().parseWorkbook(workbook('AIR TEST', note), 'T', 'T').items;
  const gateway = {
    isConfigured: () => true,
    analyzeExcelSheets: async () => ({ status: 'SUCCESS', insights: [{ sheet_name: 'AIR TEST', sheet_role: 'RATE_TABLE', carrier_detected: 'UNKNOWN',
      fuel_status: 'INCLUDED', fuel_quote: note, vat_status: 'INCLUDED', vat_percent: null, vat_quote: note, extracted_rules: [] }] }),
    generateCrossSheetAuditQuestions: async () => [],
  };
  const out = await new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway)
    .parseFileWithMetadata(workbook('AIR TEST', note), 't.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'T', 'T');
  // Bảng chỉ có mức 1–2 kg: câu "từ 21kg" không nói gì về các mức này
  assert(out.items.length > 0);
  assert(out.items.every((i) => i.fuelStatus === 'UNKNOWN' && i.vatStatus === 'UNKNOWN'));

  // Hai khoảng cân cùng ghi "đã gồm PPXD" thì áp cho cả sheet như trước
  const both = new ExcelParserStrategy().parseWorkbook(workbook('AIR TEST', 'Giá đã bao gồm PPXD đối với mức từ 0.5 kg - 20kg; Đối với mức từ 21+, Giá đã bao gồm PPXD'), 'T', 'T').items;
  assert(both.length > 0 && both.every((i) => i.fuelStatus === 'INCLUDED'));
});
// F181: VAT ghi riêng cho 0,5–20 kg và từ 21 kg thì mỗi dòng giá dẫn về đúng ô ghi câu đó,
// không dẫn về câu "chưa gồm VAT" của một khoản phí khác trong sheet. Số giả TEST.
test('F181: VAT theo khoảng cân dẫn đúng ô ghi câu VAT', () => {
  const z = new AdmZip();
  z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="AIR TEST" r:id="rId1"/></sheets></workbook>'));
  z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Weight</t></is></c><c r="B1" t="inlineStr"><is><t>USA</t></is></c></row>
    <row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>200000</v></c></row>
    <row r="3"><c r="A3" t="inlineStr"><is><t>21-44</t></is></c><c r="B3"><v>90000</v></c></row>
    <row r="5"><c r="A5" t="inlineStr"><is><t>Giá đã bao gồm PPXD và thuế GTGT 8% đối với mức từ 0.5 kg - 20kg</t></is></c></row>
    <row r="6"><c r="A6" t="inlineStr"><is><t>Đối với mức từ 21+, Giá đã bao gồm PPXD và chưa bao gồm thuế GTGT 8%</t></is></c></row>
    <row r="7"><c r="A7" t="inlineStr"><is><t>Phí TEST: 100,000 VNĐ/kiện, Chưa bao gồm VAT</t></is></c></row></sheetData></worksheet>`));
  const items = new ExcelParserStrategy().parseWorkbook(z.toBuffer(), 'T', 'T').items;
  const light = items.find((i) => i.weightFrom <= 1 && i.weightTo <= 20);
  const heavy = items.find((i) => i.weightFrom >= 21);
  assert(light && heavy, 'phải đọc được cả mức 1 kg và mức từ 21 kg');
  assert.equal(light.vatStatus, 'INCLUDED');
  assert.equal(heavy.vatStatus, 'EXCL');
  assert.equal(heavy.vatRatePercent, 8);
  assert.match(light.vatSource ?? '', /Ô A5\b/);
  assert.match(heavy.vatSource ?? '', /Ô A6\b/);
});
// F182: biên bản .md cho người đọc ghi giờ Việt Nam; giờ trong DB là UTC (máy chủ chạy UTC). Dữ liệu TEST.
test('F182: biên bản ghi giờ nạp, giờ xuất, giờ trả lời theo giờ Việt Nam', () => {
  const { vnDateTimeText } = require('../../src/domain/vn-date');
  assert.equal(vnDateTimeText('2026-12-25 12:47:29'), '25/12/2026 19:47');
  assert.equal(vnDateTimeText('2026-12-25T17:30:00.000Z'), '26/12/2026 00:30');
  assert.equal(vnDateTimeText(null), null);
  assert.equal(vnDateTimeText('không phải giờ'), 'không phải giờ');
  const { qaLogMarkdown } = require('../../src/modules/skill/lib/qa-log');
  const md = qaLogMarkdown({
    file: 'TEST.xlsx', partner: 'TEST', batch_code: 'BAT-TEST', batch_status: 'PENDING_REVIEW',
    uploaded_at: '2026-12-25 12:47:29', effective_from: '2026-12-25', price_rows: 1, exported_at: '2026-12-25T17:30:00.000Z',
    totals: { questions: 1, answered: 1, open: 0, open_required: 0 },
    questions: [{ sheet: 'TEST', cell: null, asked_by: 'MÁY', required: true, question: 'Câu TEST?', reason: null, options: [],
      status: 'ANSWERED', answer: 'TEST', answered_by: 'TEST', answered_at: '2026-12-25T13:00:00.000Z', from_skill: false, applied: null }],
    price_changes: [], surcharges: [], confirmed_cells: 0, ai_reading: null, locked_sheets: [], sheet_settings: [], final_prices: [],
  });
  assert.match(md, /Nạp lúc: 25\/12\/2026 19:47 \(giờ VN\)/);
  assert.match(md, /Xuất lúc: 26\/12\/2026 00:30 \(giờ VN\)/);
  assert.match(md, /Người trả lời: TEST · 25\/12\/2026 20:00/);
  assert(!/12:47:29|T17:30/.test(md), 'không còn giờ UTC thô');
});
// F139: quy tắc miễn phụ phí (EXEMPTION) chỉ áp cho giá của chính file đó, như mọi quy tắc khác. Số giả TEST.
test('SQLite F141: hai bảng cùng dịch vụ đang dùng song song không trộn giá và không gửi khách được', async () => {
  // "Giữ song song bảng giá cũ": hai file của một đại lý cùng ACTIVE, cùng mã dịch vụ, khác giá (dữ liệu TEST)
  const id = await seed();
  const other = await seed({ partnerId: id, serviceCode: id, baseRate: 120000 });
  await prisma.sourceReceipt.update({ where: { id: other }, data: { partnerId: id } });
  const sim = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 1, requireVat: false });
  assert(sim.assumptions.some((a) => a.code === 'PARALLEL_PRICE_TABLES'), 'báo giá chi tiết phải nói có hai bảng dùng song song');
  assert.notEqual(sim.quote_status, 'QUOTABLE');
  assert.match(exportBlockReason({ is_quotable: sim.is_quotable, assumptions: sim.assumptions }) ?? '', /song song/);
  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 1, requireVat: false });
  const opts = cmp.options.filter((o) => o.service_code === id);
  assert.equal(opts.length, 1);
  assert(opts[0].assumptions.some((a) => a.code === 'PARALLEL_PRICE_TABLES'), 'so sánh phải nói có hai bảng dùng song song');
  assert(!opts[0].assumptions.some((a) => a.code === 'WEIGHT_BOUNDARY_AMBIGUOUS'), 'không báo nhầm thành mốc cân');
  assert.equal(opts[0].level1_raw_rate, sim.level1_raw_rate, 'hai màn lấy cùng một bảng');
  assert.match(opts[0].export_block_reason ?? '', /song song/);
  const smart = new QuoteService(prisma, { parseNaturalQuoteQuery: async () => ({ country: null, region: 'USA', weight_kg: 1 }) });
  const found = (await smart.smartQueryQuotes({ query: 'TEST', requireVat: false })).options.filter((o) => o.service_code === id);
  assert.equal(found.length, 1);
  assert(found[0].warnings.some((w) => /song song/.test(w)), 'tra nhanh cũng phải báo hai bảng song song');
  // Xem trước đúng một bảng thì không có cảnh báo này
  const own = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 1, requireVat: false, batchId: other });
  assert.equal(own.level1_raw_rate, 120000);
  assert(!own.assumptions.some((a) => a.code === 'PARALLEL_PRICE_TABLES'));
});
test('SQLite F145: lỗi khi tính một dịch vụ trong so sánh được ghi log, không mất im lặng', async () => {
  const id = await seed();
  const logged = [];
  const original = quote.engine.calculateQuote;
  quote.logger.error = (msg) => logged.push(String(msg));
  quote.engine.calculateQuote = function (req, ...rest) {
    if (req.serviceCode === id) throw new Error('TEST lỗi tính giá');
    return original.call(this, req, ...rest);
  };
  try {
    const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 1, requireVat: false });
    assert(!cmp.options.some((o) => o.service_code === id));
  } finally {
    quote.engine.calculateQuote = original;
  }
  assert(logged.some((m) => m.includes(id) && m.includes('TEST lỗi tính giá')), 'phải để lại dấu trong log');
});
test('SQLite F139: miễn phụ phí vùng xa của file khác cùng đại lý không được áp', async () => {
  const id = await seed();
  const other = await seed({ partnerId: id, serviceCode: randomUUID() });
  await prisma.sourceReceipt.update({ where: { id: other }, data: { partnerId: id } });
  await addRule(other, { partnerId: id, ruleCategory: 'EXEMPTION', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: 'EXEMPT',
    surchargeAmount: 0, surchargeUnit: 'NOTE_ONLY', tiersJson: JSON.stringify({ exemptFlags: ['VSVX'] }) });
  const req = { serviceCode: id, region: 'USA', weightKg: 1, destinationZip: '90001', requireVat: false };
  const r = await quote.simulateQuote(req);
  assert(!r.breakdown.some((b) => b.code === 'SURCHARGE_REMOTE_EXEMPT'), 'simulate không được lấy miễn phí của file khác');
  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 1, destinationZip: '90001', requireVat: false });
  const opt = cmp.options.find((o) => o.service_code === id);
  assert(opt, 'phải có lựa chọn của file đang xét');
  assert(!JSON.stringify(opt).includes('SURCHARGE_REMOTE_EXEMPT'), 'so sánh không được lấy miễn phí của file khác');
  await addRule(id, { ruleCategory: 'EXEMPTION', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: 'EXEMPT',
    surchargeAmount: 0, surchargeUnit: 'NOTE_ONLY', tiersJson: JSON.stringify({ exemptFlags: ['VSVX'] }) });
  const own = await quote.simulateQuote(req);
  assert(own.breakdown.some((b) => b.code === 'SURCHARGE_REMOTE_EXEMPT'), 'miễn phí của chính file vẫn áp');
});
// F217: so sánh có mã ZIP tra danh sách vùng xa một lần cho mỗi bảng, không phải mỗi dịch vụ (25 bảng thật: 278 dịch vụ × 3 truy vấn = 35 s).
// Kết quả từng dịch vụ phải đúng như báo giá chi tiết của chính dịch vụ đó. Dữ liệu TEST.
test('SQLite F217: so sánh có ZIP tra vùng xa theo bảng, phụ phí theo từng dịch vụ vẫn đúng', async () => {
  const id = await seed();
  const services = [id];
  for (let i = 1; i < 12; i++) {
    const code = `${id}-S${i}`;
    services.push(code);
    await prisma.candidateItem.create({ data: { id: randomUUID(), batchId: id, rowSequence: i + 1, partnerId: id,
      carrierCode: 'DHL', serviceCode: code, serviceName: `TEST ${i}`, serviceType: 'FLAT', regionCode: 'USA',
      destZone: 'USA', weightFrom: 0.5, weightTo: 30, baseRate: 100000 + i * 1000, fuelStatus: 'INCLUDED', vatStatus: 'INCLUDED',
      sourceSheetIndex: 0, sourceSheetName: 'TEST', sourceCellAddress: `B${i + 2}`, sourceRowIndex: i + 2, sourceColIndex: 2 } });
  }
  const remote = { ruleCategory: 'REMOTE_ZIPCODE', chargeScope: 'SHIPMENT', targetRegion: 'USA', commodityCode: 'REMOTE',
    surchargeUnit: 'PER_SHIPMENT', zoneType: 'DAS' };
  await addRule(id, { ...remote, zipcodePattern: '99501', surchargeAmount: 50000 });
  await addRule(id, { ...remote, zipcodePattern: '99502', surchargeAmount: 70000, serviceCode: services[1] });
  await addRule(id, { ...remote, zipcodePattern: '99503', surchargeAmount: 90000, serviceCode: services[2], ruleStatus: 'HOLD' });

  let remoteQueries = 0;
  const count = (fn) => async (args) => {
    // Chỉ đếm lần tra cho đại lý của test này (DB dùng chung với các test khác)
    if (args?.where?.ruleCategory === 'REMOTE_ZIPCODE' && args.where.partnerId?.in?.includes(id)) remoteQueries++;
    return fn(args);
  };
  const { findMany, groupBy } = prisma.surchargeRule;
  prisma.surchargeRule.findMany = count(findMany.bind(prisma.surchargeRule));
  prisma.surchargeRule.groupBy = count(groupBy.bind(prisma.surchargeRule));
  const perZip = [];
  try {
    for (const zip of ['99501', '99502', '99503', '10001']) {
      remoteQueries = 0;
      const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 1, destinationZip: zip, requireVat: false });
      perZip.push([zip, remoteQueries]);
      for (const code of services) {
        const opt = cmp.options.find((o) => o.service_code === code);
        assert.ok(opt, `có lựa chọn ${code}`);
        const sim = await quote.simulateQuote({ serviceCode: code, region: 'USA', weightKg: 1, destinationZip: zip, requireVat: false });
        assert.equal(opt.is_quotable, sim.is_quotable, `ZIP ${zip} ${code}: báo được giá hay không giống báo giá chi tiết`);
        assert.equal(opt.level3_final_allin ?? null, sim.level3_final_allin ?? null, `ZIP ${zip} ${code}: giá giống báo giá chi tiết`);
        assert.equal(opt.quote_status, sim.quote_status, `ZIP ${zip} ${code}: cùng trạng thái báo giá`);
      }
      const at = (k) => cmp.options.find((o) => o.service_code === services[k]);
      const base = (k) => 100000 + k * 1000;
      if (zip === '99501') services.forEach((_, k) => assert.equal(at(k).level3_final_allin, base(k) + 50000, 'phụ phí chung áp mọi dịch vụ'));
      if (zip === '99502') {
        assert.equal(at(1).level3_final_allin, base(1) + 70000, 'phụ phí riêng áp đúng dịch vụ của nó');
        assert.equal(at(3).level3_final_allin, base(3), 'không áp sang dịch vụ khác');
      }
      if (zip === '99503') {
        assert.equal(at(2).is_quotable, false, 'ZIP thuộc nhóm đang giữ: dịch vụ của nhóm đó chưa báo giá được');
        assert.equal(at(3).is_quotable, true, 'dịch vụ khác không bị nhóm đang giữ chặn');
      }
      if (zip === '10001') services.forEach((_, k) => assert.equal(at(k).level3_final_allin, base(k), 'ZIP không thuộc vùng xa: giá gốc'));
    }
  } finally {
    prisma.surchargeRule.findMany = findMany;
    prisma.surchargeRule.groupBy = groupBy;
  }
  // Tra theo bảng: số lần tra không tăng theo số dịch vụ
  for (const [zip, n] of perZip) assert.ok(n < services.length, `ZIP ${zip}: ${n} lần tra vùng xa cho ${services.length} dịch vụ của một bảng`);
});

// ---------- B3: phí nhập tay ("Phụ phí khác") ----------
const { applyManualFees } = require('../../src/domain/manual-fees');

test('phí nhập tay: "chi hộ" không cộng lời, "cộng lời như cước" có cộng lời; theo kg nhân cân tính cước; VAT theo phiếu', () => {
  const fees = [
    { name: 'Phí Trucking', amount: 500000, unit: 'PER_SHIPMENT', markup: 'PASS_THROUGH' },
    { name: 'Phí Fumi', amount: 10000, unit: 'PER_KG', markup: 'WITH_MARKUP' },
  ];
  const base = { fees, chargeableWeightKg: 2.5, currency: 'VND', isQuotable: true, costFinal: 108000, markupPercent: 10, enteredBy: 'Ops Thử' };
  const vat = applyManualFees({ ...base, vatMode: 'CHARGED', vatPercent: 8 });
  // Fumi 10.000 × 2,5 = 25.000; VAT 8%: trucking 40.000 + fumi 2.000
  assert.deepEqual(vat.breakdown.map((b) => [b.code, b.amount]), [['MANUAL_FEE_1', 500000], ['MANUAL_FEE_2', 25000], ['TAX_VAT_MANUAL', 42000]]);
  assert.equal(vat.costFinal, 108000 + 27000 + 540000);
  assert.equal(vat.sellPrice, Math.round((108000 + 27000) * 1.1) + 540000);
  assert.match(vat.breakdown[0].notes, /bởi Ops Thử · theo lô · giữ nguyên số \(chi hộ\)/);

  const included = applyManualFees({ ...base, vatMode: 'INCLUDED' });
  assert.equal(included.breakdown.some((b) => b.code === 'TAX_VAT_MANUAL'), false, 'bảng đã gồm VAT: không cộng VAT lần nữa');
  assert.equal(included.costFinal, 108000 + 25000 + 500000);
  assert.equal(included.assumptions[0].code, 'MANUAL_FEE_VAT_INCLUDED');

  const noVat = applyManualFees({ ...base, vatMode: 'EXCLUDED' });
  assert.equal(noVat.sellPrice, Math.round((108000 + 25000) * 1.1) + 500000);
  assert.equal(noVat.assumptions.length, 0);
});

test('phí nhập tay không gỡ khóa giá; báo giá ngoại tệ thì khóa thay vì cộng lệch tiền', () => {
  const fees = [{ name: 'Phí Fumi', amount: 300000, unit: 'PER_SHIPMENT', markup: 'PASS_THROUGH' }];
  const locked = applyManualFees({ fees, chargeableWeightKg: 1, currency: 'VND', isQuotable: false, costFinal: null, markupPercent: 0, vatMode: 'UNKNOWN' });
  assert.equal(locked.sellPrice, null);
  assert.equal(locked.costFinal, null);
  assert.equal(locked.breakdown.length, 1, 'vẫn hiện dòng phí để người báo giá thấy đã nhập');

  const usd = applyManualFees({ fees, chargeableWeightKg: 1, currency: 'USD', isQuotable: true, costFinal: 20, markupPercent: 0, vatMode: 'EXCLUDED' });
  assert.equal(usd.sellPrice, null);
  assert.match(usd.blockReason, /tính bằng USD/);
  // Màn hình ghi số theo loại tiền của phiếu: dòng phí bằng đồng không được để số (đọc thành "300.000 USD")
  assert.deepEqual(usd.breakdown.map((b) => [b.labelVi, b.amount, b.status]), [['Phí Fumi', 0, 'UNKNOWN']]);
  assert.match(usd.breakdown[0].notes, /300\.000 đ: chưa cộng vì báo giá tính bằng USD/);
  assert.equal(usd.totals.amount, 0);
  const usdVat = applyManualFees({ fees, chargeableWeightKg: 1, currency: 'USD', isQuotable: true, costFinal: 20, markupPercent: 0, vatMode: 'CHARGED', vatPercent: 8 });
  assert(usdVat.breakdown.every((b) => b.amount === 0 && b.status === 'UNKNOWN'), JSON.stringify(usdVat.breakdown));

  const none = applyManualFees({ fees: [], chargeableWeightKg: 1, currency: 'USD', isQuotable: true, costFinal: 20.5, markupPercent: 10, vatMode: 'EXCLUDED' });
  assert.equal(none.sellPrice, 22.55, 'không có phí nhập tay thì giá như cũ (ngoại tệ giữ 2 số lẻ)');
});

test('SQLite: phí nhập tay ở Tính giá nhanh và So sánh giá: cộng đúng, lưu trên phiếu, phiếu khách in tên phí không in số', async () => {
  // VAT 10%, không dùng 8%: mức giảm 8% hết hạn 31/12/2026, So sánh giá lấy ngày gửi là hôm nay nên giá cộng 8% bị khóa
  const id = await seed({ vatStatus: 'EXCL', vatRatePercent: 10 });
  const fees = [
    { name: 'Phí Trucking', amount: 500000, unit: 'PER_SHIPMENT', markup: 'PASS_THROUGH' },
    { name: 'Phí Fumi', amount: 10000, unit: 'PER_KG', markup: 'WITH_MARKUP' },
  ];
  const req = { serviceCode: id, region: 'USA', weightKg: 2, requireVat: true, markupPercent: 10 };
  const plain = await quote.simulateQuote(req);
  assert.equal(plain.is_quotable, true);
  const cost = plain.level3_final_allin;
  const kg = plain.chargeable_weight_kg;
  const fumi = Math.round(10000 * kg);
  const vat = Math.round(500000 * 0.1) + Math.round(fumi * 0.1);
  const withFees = await quote.simulateQuote({ ...req, manualFees: fees, manualFeesBy: 'Ops Thử' });
  assert.equal(withFees.is_quotable, true);
  assert.equal(withFees.level3_final_allin, cost + 500000 + fumi + vat);
  const expectedSell = Math.round((cost + fumi + Math.round(fumi * 0.1)) * 1.1) + 500000 + Math.round(500000 * 0.1);
  assert.equal(withFees.sell_price, expectedSell);
  assert.deepEqual(withFees.breakdown.filter((b) => b.code.startsWith('MANUAL_FEE_')).map((b) => b.label_vi), ['Phí Trucking', 'Phí Fumi']);

  const saved = await quote.getSnapshotByCode(withFees.snapshot_code);
  assert.equal(saved.level3_final, expectedSell);
  assert.deepEqual(saved.request_payload.manualFees.map((f) => f.name), ['Phí Trucking', 'Phí Fumi']);
  const customerLines = saved.customer_view.lines.map((l) => [l.label, l.amount, l.note]);
  assert(customerLines.some(([label, amount, note]) => label === 'Phí Trucking' && amount === null && note === 'Đã gồm trong cước'));
  assert(!customerLines.some(([label]) => /nhập tay/i.test(label)), 'VAT riêng của phí nhập tay không in trên phiếu khách');
  assert.equal(saved.customer_view.lines[0].amount, expectedSell);

  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: true, markupPercent: 10, manualFees: fees, manualFeesBy: 'Ops Thử' });
  const option = cmp.options.find((o) => o.service_code === id);
  assert.equal(option.sell_price, expectedSell);
  assert.equal(option.level3_final_allin, cost + 500000 + fumi + vat);
});

test('SQLite: phí nhập tay không mở khóa bảng đang bị chặn', async () => {
  const id = await seed();
  await addRule(id, { ruleStatus: 'NEED_REVIEW' });
  const fees = [{ name: 'Phí Trucking', amount: 500000, unit: 'PER_SHIPMENT', markup: 'PASS_THROUGH' }];
  const r = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 1, requireVat: false, manualFees: fees });
  assert.equal(r.is_quotable, false);
  assert.equal(r.sell_price, null);
  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 1, requireVat: false, manualFees: fees });
  const option = cmp.options.find((o) => o.service_code === id);
  assert.equal(option.is_quotable, false);
  assert.equal(option.sell_price, null);
});

test('phụ phí đọc từ ảnh: dòng có một mức thu rõ thành loại hàng chờ duyệt, dòng không rõ số giữ là lưu ý', () => {
  const { visionFeeRules } = require('../../src/modules/parser/strategies/vision-fees');
  const ctx = { partnerId: 'P', targetRegion: 'MULTI_ZONE', sourceSheetName: 'Ảnh · CAMBODIA' };
  const rules = visionFeeRules([
    'Phụ thu hàng pin: 50.000đ/kg, tối thiểu 300.000đ',
    'Phí khai báo hải quan: 350,000 VNĐ/lô',
    'Hàng cồng kềnh: 200.000đ/kiện',
    'Phụ thu mỹ phẩm 2 USD/kg',
    'Phụ phí vùng xa: 300 - 700.000đ',
    'Phụ phí cao điểm 15% cước',
    'Hàng lỏng, bột: liên hệ',
    '50.000đ/kg',
    { raw_text: 'Phí chứng từ: 50k' },
    '   ',
    '- Hàng thực phẩm (bánh kẹo, trà) + 15.000 VND/kg',
  ], ctx);
  const brief = rules.map((r) => [r.ruleCategory, r.commodityNameVi, r.surchargeAmount, r.surchargeUnit, r.currency ?? null, r.minSurchargeAmount ?? null, r.ruleStatusOverride ?? null]);
  assert.deepEqual(brief, [
    ['COMMODITY', 'Phụ thu hàng pin', 50000, 'PER_KG', 'VND', 300000, 'NEED_REVIEW'],
    ['COMMODITY', 'Phí khai báo hải quan', 350000, 'PER_SHIPMENT', 'VND', null, 'NEED_REVIEW'],
    ['COMMODITY', 'Hàng cồng kềnh', 200000, 'PER_PACKAGE', 'VND', null, 'NEED_REVIEW'],
    ['COMMODITY', 'Phụ thu mỹ phẩm', 2, 'PER_KG', 'USD', null, 'NEED_REVIEW'],
    // Khoảng giá, phần trăm, không có số, không có tên phí: không tự lấy số
    ['UNSUPPORTED_RULE', 'Phụ phí vùng xa: 300 - 700.000đ', 0, 'NOTE_ONLY', null, null, null],
    ['UNSUPPORTED_RULE', 'Phụ phí cao điểm 15% cước', 0, 'NOTE_ONLY', null, null, null],
    ['UNSUPPORTED_RULE', 'Hàng lỏng, bột: liên hệ', 0, 'NOTE_ONLY', null, null, null],
    ['UNSUPPORTED_RULE', '50.000đ/kg', 0, 'NOTE_ONLY', null, null, null],
    ['COMMODITY', 'Phí chứng từ', 50000, 'PER_SHIPMENT', 'VND', null, 'NEED_REVIEW'],
    ['COMMODITY', 'Hàng thực phẩm (bánh kẹo, trà)', 15000, 'PER_KG', 'VND', null, 'NEED_REVIEW'],
  ]);
  const codes = rules.map((r) => r.commodityCode);
  assert(codes.every((c) => /^IMG_[0-9A-F]{8}_[0-9A-F]{6}$/.test(c)), codes.join(','));
  assert.equal(new Set(codes).size, codes.length);
  // Đọc lại cùng bảng giữ mã; đại lý khác hay ảnh nước khác thì mã khác (So sánh giá chọn theo mã)
  const codeOf = (c) => visionFeeRules(['Phụ thu hàng pin: 50.000đ/kg'], { ...ctx, ...c })[0].commodityCode;
  assert.equal(codeOf({}), codes[0]);
  assert.notEqual(codeOf({ partnerId: 'Q' }), codes[0]);
  assert.notEqual(codeOf({ sourceSheetName: 'Ảnh · THAILAND' }), codes[0]);
  assert(rules.every((r) => r.chargeScope === 'SHIPMENT_CONDITIONAL' && r.notes.includes('AI đọc từ ảnh')));
  assert.match(rules[0].notes, /Phụ thu hàng pin: 50\.000đ\/kg, tối thiểu 300\.000đ/);
  assert.deepEqual(visionFeeRules(undefined, ctx), []);
});

test('phụ phí đọc từ ảnh: AI trả một chuỗi hay đối tượng khóa lạ thì vẫn đọc, không bỏ mất phí', () => {
  const { visionFeeRules } = require('../../src/modules/parser/strategies/vision-fees');
  const ctx = { partnerId: 'P', targetRegion: 'MULTI_ZONE', sourceSheetName: 'Ảnh · TEST' };
  const brief = (lines) => visionFeeRules(lines, ctx).map((r) => [r.ruleCategory, r.commodityNameVi, r.surchargeAmount, r.surchargeUnit]);
  // Một chuỗi (mỗi phí một dòng) thay vì danh sách; ";" không tách vì hay đứng trước "tối thiểu"
  assert.deepEqual(brief('Phụ thu pin: 50.000đ/kg; tối thiểu 300.000đ\nPhí chứng từ: 300.000đ/lô\nHàng lỏng: liên hệ'), [
    ['COMMODITY', 'Phụ thu pin', 50000, 'PER_KG'],
    ['COMMODITY', 'Phí chứng từ', 300000, 'PER_SHIPMENT'],
    ['UNSUPPORTED_RULE', 'Hàng lỏng: liên hệ', 0, 'NOTE_ONLY'],
  ]);
  // Đối tượng không có raw_text/name/amount: ghép các giá trị chữ và số theo thứ tự
  assert.deepEqual(brief([{ fee: 'Phụ thu pin', price: '50.000đ/kg' }, { label: 'Phí kiểm hóa', value: 200000, unit_text: 'VND/lô' }, {}, { n: null }]), [
    ['COMMODITY', 'Phụ thu pin', 50000, 'PER_KG'],
    ['COMMODITY', 'Phí kiểm hóa', 200000, 'PER_SHIPMENT'],
  ]);
  assert.deepEqual(visionFeeRules('   ', ctx), []);
  assert.deepEqual(visionFeeRules(42, ctx), []);
});

test('phụ phí đọc từ ảnh: đơn vị khác kg/kiện/lô giữ là lưu ý; AI trả dạng đối tượng vẫn giữ đơn vị, loại tiền và mức tối thiểu', () => {
  const { visionFeeRules } = require('../../src/modules/parser/strategies/vision-fees');
  const ctx = { partnerId: 'P', targetRegion: 'MULTI_ZONE', sourceSheetName: 'Ảnh · TEST' };
  const rules = visionFeeRules([
    'Phí lưu kho: 50.000đ/ngày',
    'Phí xử lý: 100.000đ/cbm',
    'Phí pallet: 200.000đ/pallet',
    'Phí soi chiếu: 30.000đ/m3',
    'Phí giữ hàng: 40.000đ mỗi ngày',
    'Phí tờ khai: 300.000đ/tờ khai',
    'Phí chứng từ: 50.000đ/bill',
    'Phí kiểm hóa: 20.000đ/lần',
    { name: 'Phụ thu pin', amount: '50.000đ', unit: 'kg', min: '300.000đ' },
    { name: 'Phụ thu mỹ phẩm', amount: 2, currency: 'USD', unit: '/kg' },
    { name: 'Phí lưu kho', amount: '50.000đ', unit: 'ngày' },
  ], ctx);
  const brief = rules.map((r) => [r.ruleCategory, r.commodityNameVi, r.surchargeAmount, r.surchargeUnit, r.currency ?? null, r.minSurchargeAmount ?? null]);
  assert.deepEqual(brief, [
    ['UNSUPPORTED_RULE', 'Phí lưu kho: 50.000đ/ngày', 0, 'NOTE_ONLY', null, null],
    ['UNSUPPORTED_RULE', 'Phí xử lý: 100.000đ/cbm', 0, 'NOTE_ONLY', null, null],
    ['UNSUPPORTED_RULE', 'Phí pallet: 200.000đ/pallet', 0, 'NOTE_ONLY', null, null],
    ['UNSUPPORTED_RULE', 'Phí soi chiếu: 30.000đ/m3', 0, 'NOTE_ONLY', null, null],
    ['UNSUPPORTED_RULE', 'Phí giữ hàng: 40.000đ mỗi ngày', 0, 'NOTE_ONLY', null, null],
    ['UNSUPPORTED_RULE', 'Phí tờ khai: 300.000đ/tờ khai', 0, 'NOTE_ONLY', null, null],
    ['COMMODITY', 'Phí chứng từ', 50000, 'PER_SHIPMENT', 'VND', null],
    ['COMMODITY', 'Phí kiểm hóa', 20000, 'PER_SHIPMENT', 'VND', null],
    ['COMMODITY', 'Phụ thu pin', 50000, 'PER_KG', 'VND', 300000],
    ['COMMODITY', 'Phụ thu mỹ phẩm', 2, 'PER_KG', 'USD', null],
    ['UNSUPPORTED_RULE', 'Phí lưu kho: 50.000đ/ngày', 0, 'NOTE_ONLY', null, null],
  ]);
});

test('phụ phí đọc từ ảnh: "per kg", "mỗi kg", "/kgs", "/kien" ra đúng đơn vị; mã phí theo tên, không theo thứ tự dòng', () => {
  const { visionFeeRules } = require('../../src/modules/parser/strategies/vision-fees');
  const ctx = { partnerId: 'P', targetRegion: 'MULTI_ZONE', sourceSheetName: 'Ảnh · trang 1' };
  const units = visionFeeRules([
    'Phí soi chiếu: 2.000 VND per kg',
    'Phí an ninh: 2.000đ/kgs',
    'Phụ thu pin: 30.000đ mỗi kg',
    'Phụ thu mỹ phẩm: 20.000đ (theo kg)',
    'Hàng cồng kềnh: 200.000đ/kien',
    'Phí đóng gói: 15.000đ/cái',
    'Phí chứng từ: 50.000đ per shipment',
  ], ctx).map((r) => [r.commodityNameVi, r.surchargeUnit]);
  assert.deepEqual(units, [
    ['Phí soi chiếu', 'PER_KG'],
    ['Phí an ninh', 'PER_KG'],
    ['Phụ thu pin', 'PER_KG'],
    ['Phụ thu mỹ phẩm', 'PER_KG'],
    ['Hàng cồng kềnh', 'PER_PACKAGE'],
    ['Phí đóng gói', 'PER_ITEM'],
    ['Phí chứng từ', 'PER_SHIPMENT'],
  ]);
  // Đơn vị phải đứng ngay sau số tiền: chữ phía sau là điều kiện áp dụng, không phải đơn vị
  const conditions = visionFeeRules([
    'Phí soi chiếu: 200.000đ, áp dụng hàng trên 45 kg/kiện',
    'Phí kiểm hóa: 300.000đ hàng điện tử/máy móc',
    'Phí xử lý: 15.000 VND/kg (hàng trên 30 kg/kiện)',
  ], ctx).map((r) => [r.commodityNameVi, r.surchargeUnit]);
  assert.deepEqual(conditions, [['Phí soi chiếu', 'PER_SHIPMENT'], ['Phí kiểm hóa', 'PER_SHIPMENT'], ['Phí xử lý', 'PER_KG']]);
  // Hai ảnh không ghi nước của cùng đại lý (cùng "Ảnh · trang 1"): phí khác tên ở cùng dòng thì khác mã
  const a = visionFeeRules(['Phí an ninh: 2.000đ/kg', 'Phí soi chiếu: 1.000đ/kg'], ctx);
  const b = visionFeeRules(['Phụ thu hàng pin: 50.000đ/kg'], ctx);
  assert.notEqual(a[0].commodityCode, b[0].commodityCode);
  // AI trả các dòng theo thứ tự khác khi đọc lại: mỗi phí giữ mã của nó; mức thu đổi ở bản sau vẫn giữ mã
  const again = visionFeeRules(['Phí soi chiếu: 1.000đ/kg', 'Phí an ninh: 2.500đ/kg'], ctx);
  assert.equal(again[0].commodityCode, a[1].commodityCode);
  assert.equal(again[1].commodityCode, a[0].commodityCode);
  // Hai dòng cùng tên trong một ảnh vẫn khác mã
  const twice = visionFeeRules(['Phí an ninh: 2.000đ/kg', 'Phí an ninh: 3.000đ/kg'], ctx).map((r) => r.commodityCode);
  assert.equal(twice[1], `${twice[0]}_2`);
});

test('phụ phí đọc từ ảnh: đơn vị có số ("/10kg", "mỗi 24h"), hai tầng ("/kg/ngày") hay mức tối thiểu khác loại tiền thì giữ là lưu ý', () => {
  const { visionFeeRules } = require('../../src/modules/parser/strategies/vision-fees');
  const ctx = { partnerId: 'P', targetRegion: 'MULTI_ZONE', sourceSheetName: 'Ảnh · trang 1' };
  const brief = visionFeeRules([
    'Phụ phí pin: 50.000đ/10kg',
    'Phí giữ hàng: 40.000đ mỗi 24h',
    'Phí cân hàng: 10.000 VND per 10 kg',
    'Phí lưu kho: 5.000đ/kg/ngày',
    'Phí xử lý: 2 USD/kg, tối thiểu 50.000đ',
    'Phí soi chiếu: 1.000đ/1kg',
    'Phí đóng gói: 2 USD/kg, tối thiểu 5 USD',
    'Phí chứng từ: 300.000đ, áp dụng hàng trên 45 kg',
  ], ctx).map((r) => [r.ruleCategory, r.surchargeUnit, r.currency ?? null, r.minSurchargeAmount ?? null]);
  const note = ['UNSUPPORTED_RULE', 'NOTE_ONLY', null, null];
  assert.deepEqual(brief, [
    note, note, note, note, note,
    ['COMMODITY', 'PER_KG', 'VND', null],
    ['COMMODITY', 'PER_KG', 'USD', 5],
    ['COMMODITY', 'PER_SHIPMENT', 'VND', null],
  ]);
});

test('phụ phí đọc từ ảnh: đơn vị ghi trong tên phí ("Phí an ninh/kg", "(kg)", "theo kiện") thì giữ là lưu ý; chữ tiền sau số ("2k VND/kg") không che đơn vị', () => {
  const { visionFeeRules } = require('../../src/modules/parser/strategies/vision-fees');
  const ctx = { partnerId: 'P', targetRegion: 'MULTI_ZONE', sourceSheetName: 'Ảnh · trang 1' };
  const brief = visionFeeRules([
    'Phí an ninh/kg: 2.000đ',
    'Phụ thu pin (kg): 50.000đ',
    'Phụ thu theo kg: 20.000đ',
    'Phí đóng gói theo kiện: 30.000đ',
    'Phí soi chiếu: 2k VND/kg',
    'Phí kiểm hóa mỗi lô: 200.000đ',
    'Phí xử lý hàng điện tử/máy móc: 300.000đ',
  ], ctx).map((r) => [r.ruleCategory, r.surchargeUnit]);
  const note = ['UNSUPPORTED_RULE', 'NOTE_ONLY'];
  assert.deepEqual(brief, [note, note, note, note, ['COMMODITY', 'PER_KG'], ['COMMODITY', 'PER_SHIPMENT'], ['COMMODITY', 'PER_SHIPMENT']]);
});

test('ảnh không ghi nước có hai bảng: phụ phí trên ảnh có ở cả hai bảng (mỗi bảng một mã), không chỉ bảng đầu', () => {
  const { visionItems } = require('../../src/modules/parser/strategies/ai-vision.strategy');
  const row = (table, column, price) => ({ table_title: table, column_header: column, unit: 'PER_SHIPMENT', weight_from: 1, weight_to: 1, base_rate: price, currency: 'VND', raw_text: `1KG ${price}` });
  const out = visionItems({ status: 'SUCCESS', notes: { extra_fees: ['Phí an ninh: 2.000đ/kg'] }, rows: [row('EXPRESS', 'ZONE A', 190000), row('SAVER', 'ZONE B', 150000)] }, 'V', 'V', 'IMAGE_BBOX');
  assert.deepEqual([...new Set(out.items.map((i) => i.sourceSheetOrPage))].sort(), ['Ảnh · EXPRESS', 'Ảnh · SAVER']);
  assert.deepEqual(out.surcharges.map((r) => [r.sourceSheetName, r.commodityNameVi, r.surchargeUnit]).sort(), [
    ['Ảnh · EXPRESS', 'Phí an ninh', 'PER_KG'],
    ['Ảnh · SAVER', 'Phí an ninh', 'PER_KG'],
  ]);
  // Cùng một phí của cùng một ảnh: cùng mã ở mọi bảng, để So sánh giá chọn một lần là mọi bảng của ảnh ra giá
  assert.equal(out.surcharges[0].commodityCode, out.surcharges[1].commodityCode);
  // Ảnh ghi nước: một bảng, một bộ phụ phí như cũ
  const one = visionItems({ status: 'SUCCESS', destination_country: 'LAOS', notes: { extra_fees: ['Phí an ninh: 2.000đ/kg'] }, rows: [row('EXPRESS', 'ZONE A', 190000), row('SAVER', 'ZONE B', 150000)] }, 'V', 'V', 'IMAGE_BBOX');
  assert.deepEqual(one.surcharges.map((r) => r.sourceSheetName), ['Ảnh · LAOS']);
});

test('ảnh có phụ phí: bộ đọc giả lập (không gọi AI thật) đưa phụ phí vào lô ở trạng thái chờ duyệt', async () => {
  const gateway = {
    isConfigured: () => true,
    extractRateTableFromImage: async () => ({
      status: 'SUCCESS',
      destination_country: 'CAMBODIA',
      notes: { vat_status: 'INCLUDED', extra_fees: ['Phụ thu hàng pin: 50.000đ/kg, tối thiểu 300.000đ', 'Hàng lỏng: liên hệ'] },
      rows: [{ column_header: 'PHNOM PENH', unit: 'PER_SHIPMENT', weight_from: 1, weight_to: 1, base_rate: 190000, currency: 'VND', raw_text: '1KG 190.000' }],
    }),
  };
  const out = await new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway)
    .parseFileWithMetadata(Buffer.from('\x89PNG\r\n\x1a\nfake'), 'bang-gia.png', 'image/png', 'Đại lý ảnh', 'IMG_P');
  assert.equal(out.items.length, 1);
  const intake = Object.create(IntakeService.prototype);
  const rows = intake.buildSurchargeRows(out.surcharges, 'receipt', 'IMG_P', 'bang-gia.png');
  assert.deepEqual(rows.map((r) => [r.ruleCategory, r.commodityCode.replace(/^IMG_[0-9A-F]{8}_[0-9A-F]{6}$/, 'IMG_*'), r.surchargeAmount, r.surchargeUnit, r.minSurchargeAmount, r.ruleStatus]), [
    ['COMMODITY', 'IMG_*', 50000, 'PER_KG', 300000, 'NEED_REVIEW'],
    ['UNSUPPORTED_RULE', 'IMG_*', 0, 'NOTE_ONLY', null, 'NEED_REVIEW'],
  ]);
});

test('SQLite: phụ phí từ ảnh chưa duyệt thì chọn loại hàng đó bị khóa; duyệt rồi mới cộng, có mức tối thiểu', async () => {
  const id = await seed();
  const rule = await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: 'IMG_FEE_1',
    commodityNameVi: 'Phụ thu hàng pin', surchargeAmount: 50000, surchargeUnit: 'PER_KG', minSurchargeAmount: 300000,
    ruleStatus: 'NEED_REVIEW', notes: 'AI đọc từ ảnh, cần đối chiếu với file: Phụ thu hàng pin: 50.000đ/kg, tối thiểu 300.000đ' });
  const before = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, commodityCode: 'IMG_FEE_1', requireVat: false });
  assert.equal(before.is_quotable, false);
  assert.equal(before.sell_price, null);
  // Hàng thường: phụ phí chưa duyệt không được cộng vào
  const plain = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, requireVat: false });
  assert.equal(plain.level3_final_allin, 100000);

  await prisma.surchargeRule.update({ where: { id: rule.id }, data: { ruleStatus: 'ACTIVE' } });
  const light = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, commodityCode: 'IMG_FEE_1', requireVat: false });
  assert.equal(light.level3_final_allin, 100000 + 300000);
  const heavy = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 10, commodityCode: 'IMG_FEE_1', requireVat: false });
  assert.equal(heavy.level3_final_allin, 100000 + 500000);
});
test('SQLite: hai đại lý đều có phụ phí đọc từ ảnh: So sánh giá chọn phí của đại lý A không cộng phí ảnh của đại lý B', async () => {
  const { visionFeeRules } = require('../../src/modules/parser/strategies/vision-fees');
  const a = await seed();
  const b = await seed();
  const [feeA] = visionFeeRules(['Phụ thu hàng pin: 50.000đ/kg'], { partnerId: a, targetRegion: 'ALL', sourceSheetName: 'TEST' });
  const [feeB] = visionFeeRules(['Phụ thu thực phẩm: 20.000đ/kg'], { partnerId: b, targetRegion: 'ALL', sourceSheetName: 'TEST' });
  for (const [id, fee] of [[a, feeA], [b, feeB]]) {
    await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: fee.commodityCode,
      commodityNameVi: fee.commodityNameVi, surchargeAmount: fee.surchargeAmount, surchargeUnit: fee.surchargeUnit, notes: fee.notes });
  }
  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: false, commodityCode: feeA.commodityCode });
  const optA = cmp.options.find((o) => o.service_code === a);
  const optB = cmp.options.find((o) => o.service_code === b);
  assert.equal(optA?.level3_final_allin, 100000 + 2 * 50000);
  assert.notEqual(optB?.level3_final_allin, 100000 + 2 * 20000, 'phụ thu thực phẩm của đại lý B không được tính thay cho hàng pin');
});
test('SQLite: So sánh giá chọn loại hàng của đại lý A: đại lý B không có loại hàng đó thì lý do khóa nói "không có", không nói "chưa được duyệt"', async () => {
  const a = await seed();
  const b = await seed();
  const code = `PIN_${a.slice(0, 8)}`;
  await addRule(a, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code,
    commodityNameVi: 'Phụ thu hàng pin', surchargeAmount: 50000, surchargeUnit: 'PER_KG' });
  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: false, commodityCode: code });
  const optB = cmp.options.find((o) => o.service_code === b);
  assert.equal(optB?.is_quotable, false);
  assert.match(optB.unquotable_reason, /không có phụ thu cho loại hàng "Phụ thu hàng pin"/);
  assert.doesNotMatch(optB.unquotable_reason, /chưa được duyệt/);
  assert.equal(cmp.options.find((o) => o.service_code === a)?.level3_final_allin, 100000 + 2 * 50000);
});
test('SQLite N68: hai đại lý trùng mã loại hàng (mã theo số dòng) mà khác tên: chọn loại của đại lý A không cộng phí của đại lý B', async () => {
  const { goodsKey } = require('../../src/domain/goods-key');
  const a = await seed();
  const b = await seed();
  const c = await seed();
  const code = `FEE_${a.slice(0, 6)}`;
  await addRule(a, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'Hàng pin', surchargeAmount: 50000, surchargeUnit: 'PER_KG' });
  await addRule(b, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'Hàng thực phẩm', surchargeAmount: 20000, surchargeUnit: 'PER_KG' });
  // Đại lý C có cùng loại hàng (cùng mã, cùng tên): vẫn cộng phí của C như trước
  await addRule(c, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'hàng  PIN', surchargeAmount: 30000, surchargeUnit: 'PER_KG' });
  const pick = (id) => (cmp) => cmp.options.find((o) => o.service_code === id);

  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: false, commodityCode: code, commodityKey: goodsKey(code, 'Hàng pin') });
  assert.equal(pick(a)(cmp).level3_final_allin, 100000 + 2 * 50000);
  assert.equal(pick(b)(cmp).is_quotable, false, 'đại lý B không có hàng pin: không được cộng phí thực phẩm');
  assert.match(pick(b)(cmp).unquotable_reason, /không có phụ thu cho loại hàng "Hàng pin"/);
  assert.equal(pick(c)(cmp).level3_final_allin, 100000 + 2 * 30000);

  const food = await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: false, commodityCode: code, commodityKey: goodsKey(code, 'Hàng thực phẩm') });
  assert.equal(pick(b)(food).level3_final_allin, 100000 + 2 * 20000);
  assert.match(pick(a)(food).unquotable_reason, /không có phụ thu cho loại hàng "Hàng thực phẩm"/);

  // Không gửi khóa (bản cũ của trang): giữ cách cũ
  const legacy = await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: false, commodityCode: code });
  assert.equal(pick(b)(legacy).level3_final_allin, 100000 + 2 * 20000);
});
test('SQLite: loại hàng có trong bảng nhưng chưa duyệt thì vẫn báo "chưa được duyệt"', async () => {
  const id = await seed();
  const code = `PIN_${id.slice(0, 8)}`;
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code,
    commodityNameVi: 'Phụ thu hàng pin', surchargeAmount: 50000, surchargeUnit: 'PER_KG', ruleStatus: 'NEED_REVIEW' });
  const r = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, commodityCode: code, requireVat: false });
  assert.equal(r.is_quotable, false);
  assert.match(r.unquotable_reason, /chưa được duyệt/);
  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: false, commodityCode: code });
  assert.match(cmp.options.find((o) => o.service_code === id).unquotable_reason, /chưa được duyệt/);
});
test('SQLite N68: tạo phiếu từ So sánh giá gửi kèm khóa loại hàng thì phiếu cộng đúng loại đã so, không lấy loại khác cùng mã', async () => {
  const { goodsKey } = require('../../src/domain/goods-key');
  const id = await seed();
  const code = `FEE_${id.slice(0, 6)}`;
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'Hàng pin', surchargeAmount: 50000, surchargeUnit: 'PER_KG', sourceRowIndex: 1 });
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'Hàng lạnh', surchargeAmount: 70000, surchargeUnit: 'PER_KG', sourceRowIndex: 2 });
  const key = goodsKey(code, 'Hàng lạnh');
  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: false, commodityCode: code, commodityKey: key });
  const compared = cmp.options.find((o) => o.service_code === id).level3_final_allin;
  assert.equal(compared, 100000 + 2 * 70000);
  const saved = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, requireVat: false, commodityCode: code, commodityKey: key });
  assert.equal(saved.level3_final_allin, compared, 'phiếu lưu phải đúng giá đã so');
});
test('SQLite N68: loại hàng chưa duyệt không có tên: khóa ở danh sách chọn khớp khóa khi so sánh giá', async () => {
  const { CatalogService } = require('../../src/modules/catalog/catalog.service');
  const id = await seed();
  const code = `HQ_${id.slice(0, 8)}`;
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code,
    commodityNameVi: null, surchargeAmount: 50000, surchargeUnit: 'PER_KG', ruleStatus: 'NEED_REVIEW' });
  const listed = (await new CatalogService(prisma).getCommodities()).find((c) => c.commodity_code === code);
  assert.match(listed.commodity_name_vi, /chưa duyệt/);
  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: false, commodityCode: code, commodityKey: listed.goods_key });
  assert.match(cmp.options.find((o) => o.service_code === id).unquotable_reason, /chưa được duyệt/);
});
test('SQLite N68: hai loại hàng chưa duyệt cùng mã theo số dòng mà khác tên đều có trong danh sách chọn; trùng cả tên với loại đã duyệt thì một dòng', async () => {
  const { CatalogService } = require('../../src/modules/catalog/catalog.service');
  const id = await seed();
  const code = `FEE_${id.slice(0, 6)}`;
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'Hàng pin',
    surchargeAmount: 50000, surchargeUnit: 'PER_KG', ruleStatus: 'NEED_REVIEW', sourceSheetName: 'HCM', sourceRowIndex: 12 });
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'Thực phẩm',
    surchargeAmount: 20000, surchargeUnit: 'PER_KG', ruleStatus: 'PENDING_REVIEW', sourceSheetName: 'HN', sourceRowIndex: 12 });
  // Đã có bản duyệt cùng mã, cùng tên ở sheet khác: không liệt kê thêm dòng "chưa duyệt"
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: `${code}B`, commodityNameVi: 'Hàng lạnh',
    surchargeAmount: 70000, surchargeUnit: 'PER_KG', sourceSheetName: 'HCM', sourceRowIndex: 13 });
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: `${code}B`, commodityNameVi: 'hàng  LẠNH',
    surchargeAmount: 70000, surchargeUnit: 'PER_KG', ruleStatus: 'HOLD', sourceSheetName: 'HN', sourceRowIndex: 13 });
  const listed = (await new CatalogService(prisma).getCommodities()).filter((c) => c.partner_id === id);
  assert.deepEqual(listed.map((c) => c.commodity_name_vi).sort(), ['Hàng lạnh', 'Hàng pin (chưa duyệt)', 'Thực phẩm (chưa duyệt)']);
  assert.equal(new Set(listed.map((c) => c.goods_key)).size, 3);
});
test('SQLite N68: danh sách loại hàng của Sales dùng đúng khóa đã tính từ tên lưu trong DB, không từ nhãn "(chưa duyệt)"', async () => {
  const { CatalogService } = require('../../src/modules/catalog/catalog.service');
  const { makeNameScrubber, salesCommodities } = require('../../src/modules/quote/sales-view');
  const id = await seed();
  const code = `HS_${id.slice(0, 8)}`;
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code,
    commodityNameVi: null, surchargeAmount: 50000, surchargeUnit: 'PER_KG', ruleStatus: 'HOLD' });
  const list = await new CatalogService(prisma).getCommodities();
  const sale = salesCommodities(list, makeNameScrubber(list.map((c) => c.partner_id))).find((c) => c.commodity_code === code);
  assert.match(sale.commodity_name_vi, /chưa duyệt/);
  assert.equal(sale.goods_key, list.find((c) => c.commodity_code === code).goods_key);
  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: false, commodityCode: code, commodityKey: sale.goods_key });
  assert.match(cmp.options.find((o) => o.service_code === id).unquotable_reason, /chưa được duyệt/);
});
test('SQLite: phí đọc từ ảnh không chọn ở "Loại hàng & phụ thu" vẫn hiện ở "Chi phí có thể phát sinh", chọn thì cộng', async () => {
  const id = await seed();
  const code = `IMG_${id.slice(0, 8).toUpperCase()}_1`;
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code,
    commodityNameVi: 'Phí an ninh', surchargeAmount: 2000, surchargeUnit: 'PER_KG', notes: 'AI đọc từ ảnh, cần đối chiếu với file: Phí an ninh: 2.000đ/kg' });
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: `${code}2`, ruleStatus: 'NEED_REVIEW',
    commodityNameVi: 'Phí soi chiếu', surchargeAmount: 5000, surchargeUnit: 'PER_SHIPMENT' });
  // Loại hàng của file Excel thì không nhắc: chỉ áp khi chọn đúng loại hàng đó
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: 'PIN', commodityNameVi: 'Hàng pin', surchargeAmount: 30000, surchargeUnit: 'PER_KG' });

  const general = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 10, requireVat: false });
  const mayIncur = general.may_incur.map((m) => [m.code, m.name_vi, m.amount]);
  assert.deepEqual(mayIncur.filter(([c]) => c.startsWith('IMG_')), [[code, 'Phí an ninh', 2000], [`${code}2`, 'Phí soi chiếu (chưa duyệt)', null]]);
  assert(!mayIncur.some(([c]) => c === 'PIN'));
  assert.match(general.may_incur.find((m) => m.code === code).notes, /Chỉ cộng vào giá khi chọn khoản này ở "Loại hàng & phụ thu"/);

  const chosen = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 10, requireVat: false, commodityCode: code });
  assert(!chosen.may_incur.some((m) => m.code === code), 'đã chọn thì đã cộng, không nhắc lại');
  assert.equal(chosen.breakdown.find((b) => b.code === `SURCHARGE_${code}`)?.amount, 20000);
});
test('SQLite N64: phí đọc từ ảnh duyệt với "Cộng cho mọi lô của bảng này" thành phí bắt buộc, đổi lại được, giữ khi đọc lại file', async () => {
  const { captureManualEdits, replayManualEdits } = require('../../src/modules/intake/manual-edits-carry');
  const id = await seed();
  await prisma.candidateBatch.update({ where: { id }, data: { batchStatus: 'PENDING_REVIEW' } });
  const code = `IMG_${id.slice(0, 8).toUpperCase()}_HQ`;
  const fee = await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, ruleStatus: 'NEED_REVIEW',
    commodityNameVi: 'Phí khai báo hải quan', surchargeAmount: 350000, surchargeUnit: 'PER_SHIPMENT',
    notes: 'AI đọc từ ảnh, cần đối chiếu với file: Phí khai báo hải quan: 350.000đ' });
  const excel = await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: 'PIN', ruleStatus: 'NEED_REVIEW',
    commodityNameVi: 'Hàng pin', surchargeAmount: 30000, surchargeUnit: 'PER_KG' });

  // Phí bắt buộc chưa duyệt khóa cả bảng: chỉ đổi khi bấm Duyệt; loại hàng của file Excel không đổi ở đây
  await assert.rejects(() => candidate.reviewSurchargeRule(fee.id, { rule_status: 'HOLD', charge_for: 'ALL_SHIPMENTS' }), /bấm Duyệt/);
  await assert.rejects(() => candidate.reviewSurchargeRule(excel.id, { rule_status: 'APPROVED', charge_for: 'ALL_SHIPMENTS' }), /ảnh\/PDF/);
  assert.equal((await prisma.surchargeRule.findUnique({ where: { id: fee.id } })).ruleCategory, 'COMMODITY');

  const res = await candidate.reviewSurchargeRule(fee.id, { rule_status: 'APPROVED', charge_for: 'ALL_SHIPMENTS', reviewer_name: 'Ops A' });
  assert.match(res.message, /cộng vào mọi lô tính theo bảng này/);
  const saved = await prisma.surchargeRule.findUnique({ where: { id: fee.id } });
  assert.deepEqual([saved.ruleCategory, saved.chargeScope, saved.ruleStatus, saved.verifiedBy], ['MANDATORY_FEE', 'MANDATORY_BASELINE', 'APPROVED', 'Ops A']);
  assert.match(saved.evidenceNotes, /Ops A .*: cộng cho mọi lô của bảng/);

  // Đọc lại file: lần đọc mới vẫn ra loại hàng; lựa chọn của người duyệt được giữ
  const snap = await captureManualEdits(prisma, id, id);
  await prisma.surchargeRule.update({ where: { id: fee.id }, data: { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL',
    ruleStatus: 'NEED_REVIEW', verifiedBy: null, verifiedAt: null, evidenceNotes: null } });
  const carried = await replayManualEdits(prisma, id, id, snap);
  assert.deepEqual(carried.skipped, []);
  const again = await prisma.surchargeRule.findUnique({ where: { id: fee.id } });
  assert.deepEqual([again.ruleCategory, again.chargeScope, again.ruleStatus], ['MANDATORY_FEE', 'MANDATORY_BASELINE', 'APPROVED']);

  // Lên bảng: mọi lô của bảng này đều cộng, không cần chọn, không nằm ở "có thể phát sinh"
  await prisma.candidateBatch.update({ where: { id }, data: { batchStatus: 'ACTIVE' } });
  await prisma.surchargeRule.updateMany({ where: { receiptId: id, ruleStatus: 'APPROVED' }, data: { ruleStatus: 'ACTIVE' } });
  await prisma.surchargeRule.update({ where: { id: excel.id }, data: { ruleStatus: 'ACTIVE', verifiedBy: 'Ops A' } });
  const plain = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, requireVat: false });
  assert.equal(plain.level3_final_allin, 100000 + 350000);
  assert(!plain.may_incur.some((m) => m.code === code));
  const battery = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, requireVat: false, commodityCode: 'PIN' });
  assert.equal(battery.level3_final_allin, 100000 + 350000 + 2 * 30000, 'lô hàng pin cộng cả phí khai báo lẫn phụ thu pin');
  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: false });
  assert.equal(cmp.options.find((o) => o.service_code === id)?.level3_final_allin, 100000 + 350000);

  // Bảng đã chốt: không đổi cách cộng (phải tạo bản chỉnh sửa); duyệt như loại hàng thì vẫn được
  const late = await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: `${code}2`, ruleStatus: 'NEED_REVIEW',
    commodityNameVi: 'Phí soi chiếu', surchargeAmount: 5000, surchargeUnit: 'PER_SHIPMENT' });
  await assert.rejects(() => candidate.reviewSurchargeRule(late.id, { rule_status: 'APPROVED', charge_for: 'ALL_SHIPMENTS' }), /đã chốt duyệt/);
  await candidate.reviewSurchargeRule(late.id, { rule_status: 'APPROVED', reviewer_name: 'Ops A' });
  assert.equal((await prisma.surchargeRule.findUnique({ where: { id: late.id } })).ruleCategory, 'COMMODITY');

  // Bảng còn chờ duyệt: đổi lại "chỉ cộng khi chọn"
  await prisma.candidateBatch.update({ where: { id }, data: { batchStatus: 'PENDING_REVIEW' } });
  const back = await candidate.reviewSurchargeRule(fee.id, { rule_status: 'APPROVED', charge_for: 'WHEN_SELECTED', reviewer_name: 'Ops B' });
  assert.match(back.message, /chỉ cộng khi chọn/);
  const undone = await prisma.surchargeRule.findUnique({ where: { id: fee.id } });
  assert.deepEqual([undone.ruleCategory, undone.chargeScope], ['COMMODITY', 'SHIPMENT_CONDITIONAL']);

  // Phí đang cộng mọi lô mà bấm Giữ lại (không bỏ tích) thì khóa cả bảng: không cho; bỏ tích rồi Giữ lại thì được
  await candidate.reviewSurchargeRule(fee.id, { rule_status: 'APPROVED', charge_for: 'ALL_SHIPMENTS', reviewer_name: 'Ops B' });
  await assert.rejects(() => candidate.reviewSurchargeRule(fee.id, { rule_status: 'HOLD' }), /khóa báo giá cả bảng/);
  // Giữ nhiều khoản một lần cũng vậy: khoản đó bị bỏ qua kèm lý do, khoản khác vẫn giữ
  const other = await addRule(id, { ruleCategory: 'MANDATORY_FEE', chargeScope: 'MANDATORY_BASELINE', commodityCode: 'FUEL_X', ruleStatus: 'NEED_REVIEW' });
  const bulk = await candidate.bulkReviewSurchargeRules(id, [fee.id, other.id], 'HOLD', 'Ops B');
  assert.equal(bulk.updated, 1);
  assert.deepEqual(bulk.skipped.map((s) => s.id), [fee.id]);
  assert.match(bulk.skipped[0].reason, /khóa báo giá cả bảng/);
  assert.equal((await prisma.surchargeRule.findUnique({ where: { id: fee.id } })).ruleStatus, 'APPROVED');
  assert.equal((await prisma.surchargeRule.findUnique({ where: { id: other.id } })).ruleStatus, 'HOLD');
  await prisma.surchargeRule.delete({ where: { id: other.id } });
  // Đổi sang theo món thì phí bắt buộc không tính được (không có ô số món)
  await assert.rejects(() => candidate.reviewSurchargeRule(fee.id, { rule_status: 'APPROVED', surcharge_unit: 'PER_ITEM' }), /theo món/);
  await candidate.reviewSurchargeRule(fee.id, { rule_status: 'HOLD', charge_for: 'WHEN_SELECTED', reviewer_name: 'Ops B' });
  const held = await prisma.surchargeRule.findUnique({ where: { id: fee.id } });
  assert.deepEqual([held.ruleCategory, held.ruleStatus], ['COMMODITY', 'HOLD']);
  // Phí theo món / theo khoảng giá đọc từ ảnh: chỉ cộng khi chọn
  const perItem = await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: `${code}3`, ruleStatus: 'NEED_REVIEW',
    commodityNameVi: 'Phụ thu rượu', surchargeAmount: 50000, surchargeUnit: 'PER_ITEM' });
  const ranged = await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: `${code}4`, ruleStatus: 'NEED_REVIEW',
    commodityNameVi: 'Phí kiểm hóa', surchargeAmount: 300000, surchargeUnit: 'PER_SHIPMENT', tiersJson: JSON.stringify({ rangeMax: 700000 }) });
  const extra = await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: `${code}5`, ruleStatus: 'NEED_REVIEW',
    commodityNameVi: 'Phí đóng gói', surchargeAmount: 300000, surchargeUnit: 'PER_SHIPMENT', tiersJson: JSON.stringify({ extraPerPiece: { amount: 20000, unitLabel: 'món' } }) });
  for (const r of [perItem, ranged, extra]) {
    await assert.rejects(() => candidate.reviewSurchargeRule(r.id, { rule_status: 'APPROVED', charge_for: 'ALL_SHIPMENTS' }), /theo món \/ chai \/ cái hoặc theo nấc/);
  }
});
test('SQLite: phí ảnh của file khác cùng đại lý (cùng tên sheet) không hiện ở "Chi phí có thể phát sinh" của bảng này', async () => {
  const id = await seed();
  const other = await seed();
  await prisma.sourceReceipt.update({ where: { id: other }, data: { partnerId: id } });
  const mine = `IMG_${id.slice(0, 8).toUpperCase()}_A`;
  const theirs = `IMG_${other.slice(0, 8).toUpperCase()}_B`;
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: mine,
    commodityNameVi: 'Phí soi chiếu', surchargeAmount: 1000, surchargeUnit: 'PER_KG' });
  await addRule(other, { partnerId: id, ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: theirs,
    commodityNameVi: 'Phí an ninh', surchargeAmount: 2000, surchargeUnit: 'PER_KG' });
  const r = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 10, requireVat: false });
  assert.deepEqual(r.may_incur.filter((m) => m.code.startsWith('IMG_')).map((m) => [m.code, m.name_vi]), [[mine, 'Phí soi chiếu']]);
});
test('SQLite: ảnh không ghi nước có hai bảng: chọn phí ảnh ở So sánh giá thì cả hai bảng của ảnh ra giá', async () => {
  const { visionFeeRules } = require('../../src/modules/parser/strategies/vision-fees');
  const id = await seed();
  const second = `${id.slice(0, 30)}_B`;
  const item = await prisma.candidateItem.findUnique({ where: { id } });
  await prisma.candidateItem.create({ data: { ...item, id: randomUUID(), rowSequence: 2, serviceCode: second, sourceSheetName: 'TEST2' } });
  const codes = [];
  for (const sheet of ['TEST', 'TEST2']) {
    const [fee] = visionFeeRules(['Phụ thu hàng pin: 50.000đ/kg'], { partnerId: id, targetRegion: 'ALL', sourceSheetName: sheet, codeScope: 'TEST|TEST2' });
    codes.push(fee.commodityCode);
    await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: fee.commodityCode,
      commodityNameVi: fee.commodityNameVi, surchargeAmount: fee.surchargeAmount, surchargeUnit: fee.surchargeUnit, sourceSheetName: sheet });
  }
  const cmp = await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: false, commodityCode: codes[0] });
  for (const svc of [id, second]) assert.equal(cmp.options.find((o) => o.service_code === svc)?.level3_final_allin, 100000 + 2 * 50000, svc);
});
test('SQLite: lý do khóa khi chọn loại hàng không có hoặc chưa duyệt: không in trần tên sheet (Sales không xem giá vốn được che)', async () => {
  const { makeNameScrubber } = require('../../src/modules/quote/sales-view');
  const a = await seed();
  const b = await seed({ sourceSheetName: 'Gia HCM T12 Express' });
  const code = `PIN_${a.slice(0, 8)}`;
  await addRule(a, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'Phụ thu hàng pin', surchargeAmount: 50000, surchargeUnit: 'PER_KG' });
  await addRule(b, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: `${code}_X`, commodityNameVi: 'Hàng lỏng', surchargeAmount: 1, surchargeUnit: 'PER_KG', sourceSheetName: 'Gia HCM T12 Express' });
  const lacks = (await quote.compareQuotes({ region: 'USA', weightKg: 2, requireVat: false, commodityCode: code })).options.find((o) => o.service_code === b);
  assert.match(lacks.unquotable_reason, /^Bảng giá này không có phụ thu cho loại hàng "Phụ thu hàng pin"/);
  assert.doesNotMatch(lacks.unquotable_reason, /Gia HCM/);
  await addRule(b, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: `${code}_P`, commodityNameVi: 'Pin chờ duyệt', surchargeAmount: 1, surchargeUnit: 'PER_KG', ruleStatus: 'NEED_REVIEW', sourceSheetName: 'Gia HCM T12 Express' });
  const pending = await quote.simulateQuote({ serviceCode: b, region: 'USA', weightKg: 2, commodityCode: `${code}_P`, requireVat: false });
  assert.match(pending.unquotable_reason, /chưa được duyệt/);
  const scrub = makeNameScrubber([b], ['Gia HCM T12 Express']);
  assert.doesNotMatch(scrub(pending.unquotable_reason), /Gia HCM/);
});
test('SQLite: ô lưu ý ở Tính giá nhanh (trước và sau khi tính) trả kèm mức tối thiểu của phụ phí', async () => {
  const { CatalogService } = require('../../src/modules/catalog/catalog.service');
  const id = await seed();
  // Ô lưu ý trước khi tính tra theo mã đại lý viết hoa; phiếu tính giá dùng đúng mã của bảng
  const upper = `NOTE_${id.slice(0, 8).toUpperCase()}`;
  for (const partnerId of [id, upper]) {
    await addRule(id, { partnerId, ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: `PIN_${partnerId.slice(0, 13)}`,
      commodityNameVi: 'Phụ thu hàng pin', surchargeAmount: 50000, surchargeUnit: 'PER_KG', minSurchargeAmount: 300000 });
    await addRule(id, { partnerId, ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: `DG_${partnerId.slice(0, 13)}`,
      commodityNameVi: 'Hàng nguy hiểm', surchargeAmount: 25000, surchargeUnit: 'PER_KG' });
  }
  const notes = await new CatalogService(prisma).getExcelNotes(upper);
  assert.deepEqual(notes.map((n) => [n.title, n.amount, n.min_amount]).sort(), [
    ['Hàng nguy hiểm', 25000, null],
    ['Phụ thu hàng pin', 50000, 300000],
  ]);
  const r = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, requireVat: false });
  const pin = r.excel_notes.find((n) => n.title === 'Phụ thu hàng pin');
  assert.equal(pin?.min_amount, 300000);
});
test('SQLite: ô lưu ý ở Tính giá nhanh trả kèm loại tiền của phụ phí, không để trống', async () => {
  const { CatalogService } = require('../../src/modules/catalog/catalog.service');
  const id = await seed();
  const partner = `NOTE_${id.slice(0, 8).toUpperCase()}`;
  await addRule(id, { partnerId: partner, ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: 'IMG_FEE_1',
    commodityNameVi: 'Phụ thu hàng pin', surchargeAmount: 50000, surchargeUnit: 'PER_KG' });
  await addRule(id, { partnerId: partner, ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: 'DG',
    commodityNameVi: 'Hàng nguy hiểm', surchargeAmount: 25, surchargeUnit: 'PER_SHIPMENT', currency: 'USD' });
  const notes = await new CatalogService(prisma).getExcelNotes(partner);
  assert.deepEqual(notes.map((n) => [n.title, n.amount, n.currency]).sort(), [
    ['Hàng nguy hiểm', 25, 'USD'],
    ['Phụ thu hàng pin', 50000, 'VND'],
  ]);
});

// ---- Các điều đã trả lời K33 ngày 01/01/2027 (câu 1–5): mỗi điều một test, để bản sau không làm sai lời đã nói ----
test('K33 01/01 câu 2: phụ thu loại hàng có khoảng giá: chọn thì lấy mức cao kèm cảnh báo tạm dùng cận trên; không chọn thì không cộng', async () => {
  const id = await seed();
  const code = `RG_${id.slice(0, 8)}`;
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'Hàng điện tử',
    surchargeAmount: 300000, surchargeUnit: 'PER_SHIPMENT', tiersJson: JSON.stringify({ rangeMin: 300000, rangeMax: 700000, rangeUpperFallback: true }) });
  const chosen = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, requireVat: false, commodityCode: code });
  assert.equal(chosen.level3_final_allin, 100000 + 700000);
  assert.equal(chosen.assumptions.find((a) => a.code === 'SURCHARGE_RANGE_UPPER_BOUND')?.price_impact, 'RAISES');
  const plain = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, requireVat: false });
  assert.equal(plain.level3_final_allin, 100000);
});

test('K33 01/01 câu 2: phụ thu theo nấc số món lấy đúng nấc; chưa nhập số món thì khóa và chỉ ô cần nhập', async () => {
  const id = await seed();
  const code = `IT_${id.slice(0, 8)}`;
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'Rượu',
    surchargeAmount: 50000, surchargeUnit: 'PER_SHIPMENT', tiersJson: JSON.stringify({ requiresItemCount: true, itemTiers: [
      { minCount: 0, maxCount: 5, inclusiveMin: true, inclusiveMax: true, amount: 50000 },
      { minCount: 5, maxCount: 999999, inclusiveMin: false, inclusiveMax: true, amount: 120000 },
    ] }) });
  const at = (itemCount) => quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, requireVat: false, commodityCode: code, ...(itemCount ? { itemCount } : {}) });
  assert.equal((await at(3)).level3_final_allin, 100000 + 50000);
  assert.equal((await at(8)).level3_final_allin, 100000 + 120000);
  const missing = await at();
  assert.equal(missing.is_quotable, false);
  assert.match(missing.unquotable_reason, /Số lượng món \/ chai \/ cái/);
});

test('K33 01/01 câu 2: phụ thu loại hàng theo kiện nhân số kiện; chưa nhập số kiện thì tính 1 kiện và ghi rõ', async () => {
  const id = await seed();
  const code = `PK_${id.slice(0, 8)}`;
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'Hàng dễ vỡ',
    surchargeAmount: 40000, surchargeUnit: 'PER_PACKAGE' });
  const three = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, requireVat: false, commodityCode: code, packageCount: 3 });
  assert.equal(three.level3_final_allin, 100000 + 3 * 40000);
  assert(!three.assumptions.some((a) => a.code === 'PACKAGE_COUNT_ASSUMED'));
  const one = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, requireVat: false, commodityCode: code });
  assert.equal(one.level3_final_allin, 100000 + 40000);
  assert.match(one.assumptions.find((a) => a.code === 'PACKAGE_COUNT_ASSUMED')?.message_vi ?? '', /chưa nhập số kiện nên mới tính 1 kiện/);
});

test('K33 01/01 câu 2: phụ thu loại hàng bằng ngoại tệ đổi theo tỷ giá đã lưu; chưa có tỷ giá thì khóa, không đoán', async () => {
  const id = await seed();
  const code = `FX_${id.slice(0, 8)}`;
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'Mỹ phẩm',
    surchargeAmount: 2, surchargeUnit: 'PER_KG', currency: 'NZD' });
  const ask = { serviceCode: id, region: 'USA', weightKg: 2, requireVat: false, commodityCode: code };
  await prisma.fxRateConfig.deleteMany({ where: { currency: 'NZD' } });
  const none = await quote.simulateQuote(ask);
  assert.equal(none.is_quotable, false);
  assert.match(none.unquotable_reason, /NZD.*chưa có tỷ giá/);
  await prisma.fxRateConfig.create({ data: { id: randomUUID(), currency: 'NZD', rateToVnd: 15000, isActive: 1, updatedBy: 'test', updatedAt: '2027-01-01 00:00:00' } });
  try {
    assert.equal((await quote.simulateQuote(ask)).level3_final_allin, 100000 + 2 * 2 * 15000);
  } finally {
    await prisma.fxRateConfig.deleteMany({ where: { currency: 'NZD' } });
  }
});

test('K33 01/01 câu 4: file ghi "chưa gồm Trucking" thì giá vẫn tính cho nội bộ nhưng chưa gửi khách được, nhập tay phí Trucking không gỡ; loại hàng "check case" thì khóa giá, nhập tay không mở', async () => {
  const { TRUCKING_RULE_NAME } = require('../../src/domain/quote-coverage');
  const id = await seed();
  await addRule(id, { ruleCategory: 'UNSUPPORTED_RULE', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: `TRUCKING_${id.slice(0, 6)}`,
    commodityNameVi: TRUCKING_RULE_NAME, surchargeAmount: 0, surchargeUnit: 'NOTE_ONLY', ruleStatus: 'NEED_REVIEW', notes: 'Ô A30: Giá chưa gồm phí trucking' });
  const fees = [{ name: 'Phí Trucking', amount: 500000, unit: 'PER_SHIPMENT', markup: 'PASS_THROUGH' }];
  const r = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, requireVat: false, manualFees: fees });
  assert.equal(r.is_quotable, true);
  assert(r.sell_price > 0, 'nội bộ vẫn thấy giá');
  assert(r.assumptions.some((a) => a.code === 'TRUCKING_FEE_NOT_INCLUDED'));
  const snap = await quote.getSnapshotByCode(r.snapshot_code);
  assert.match(snap.export_block_reason, /trucking/);
  assert.equal(snap.customer_view, null);

  const code = `CK_${id.slice(0, 6)}`;
  await addRule(id, { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL', commodityCode: code, commodityNameVi: 'Hàng đặc biệt',
    surchargeAmount: 0, surchargeUnit: 'MANUAL_CHECK_CASE' });
  const check = await quote.simulateQuote({ serviceCode: id, region: 'USA', weightKg: 2, requireVat: false, commodityCode: code, manualFees: fees });
  assert.equal(check.is_quotable, false);
  assert.equal(check.sell_price, null);
  assert.match(check.unquotable_reason, /check case/);
});

test('K33 01/01 câu 4: phí nhập tay theo VAT của phiếu: bảng "đã gồm VAT" thì không cộng VAT cho phí nhập tay; bảng chưa gồm VAT 10% thì cộng 10%', async () => {
  const fees = [{ name: 'Phí Fumi', amount: 500000, unit: 'PER_SHIPMENT', markup: 'PASS_THROUGH' }];
  const added = async (id) => {
    const ask = { serviceCode: id, region: 'USA', weightKg: 2, requireVat: true, markupPercent: 10 };
    const without = await quote.simulateQuote(ask);
    const withFee = await quote.simulateQuote({ ...ask, manualFees: fees });
    return { diff: withFee.sell_price - without.sell_price, vat: withFee.manual_fee_totals.vat };
  };
  assert.deepEqual(await added(await seed()), { diff: 500000, vat: 0 });
  assert.deepEqual(await added(await seed({ vatStatus: 'EXCL', vatRatePercent: 10 })), { diff: 550000, vat: 50000 });
});

test('K33 01/01 VAT 8% hết hạn: bảng "chưa gồm VAT 8%" khóa báo giá; tạo bản chỉnh sửa, đổi VAT cả sheet sang 10%, duyệt với ngày 01/01/2027 thì báo giá lại được, bảng cũ thành "đã thay"', async () => {
  const id = await seed({ vatStatus: 'EXCL', vatRatePercent: 8 });
  const ask = { serviceCode: id, region: 'USA', weightKg: 2, requireVat: true, shipDate: '2027-01-02' };
  const locked = await quote.simulateQuote(ask);
  assert.equal(locked.is_quotable, false);
  assert.match(locked.unquotable_reason, /8%/);

  const revision = await candidate.cloneRevision(id);
  await candidate.bulkUpdateItems(revision.id, [], undefined, 'Ops A', undefined, 'TEST', undefined, 'EXCL', 10);
  await candidate.approveBatch(revision.id, 'Ops A', 'REPLACE_SAME', '2027-01-01');
  await candidate.activateBatch(revision.id, 'Ops A', 'REPLACE_SAME', '2027-01-01');

  const again = await quote.simulateQuote(ask);
  assert.equal(again.is_quotable, true, again.unquotable_reason);
  assert.equal(again.level3_final_allin, Math.round(100000 * 1.1));
  // Bảng cũ chuyển "đã thay" (không còn dùng để báo giá), dừng ở ngày kích hoạt bản mới
  const old = await prisma.candidateBatch.findUnique({ where: { id } });
  assert.deepEqual([old.batchStatus, old.supersededByBatchId], ['SUPERSEDED', revision.id]);
  assert.equal((await prisma.candidateBatch.findUnique({ where: { id: revision.id } })).batchStatus, 'ACTIVE');
});
