// Quy tắc tính giá theo đại lý: câu hỏi theo sheet, câu trả lời ghi vào dòng giá / quy tắc, máy tính giá dùng lại.
// Chạy trên bản build (dist), SQLite tạm, không gọi mạng ngoài. Số tiền là số giả.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const root = path.resolve(__dirname, '../..');
require('tsconfig-paths').register({ baseUrl: path.join(root, 'dist'), paths: {
  '@domain/*': ['domain/*'], '@modules/*': ['modules/*'], '@infrastructure/*': ['infrastructure/*'],
} });
require('reflect-metadata');
const dist = (p) => require(path.join(root, 'dist', p));
const { PrismaService } = dist('infrastructure/prisma/prisma.service');
const { DomainPricingEngine } = dist('domain/pricing-engine.service');
const { checkFileLimits, SPLIT_BILLS } = dist('domain/file-limits');
const { MAX_PROVISIONAL } = dist('domain/remote-zip-duplicate');
const { exportBlockReason } = dist('domain/export-gate');
const { answerMemoryKey } = dist('modules/skill/answer-memory');
const { pricingRuleQuestions, applyPricingRuleAnswer, loadPartnerPreset } = dist('modules/skill/lib/pricing-rules');

const engine = new DomainPricingEngine();
const rate = (o = {}) => ({
  id: randomUUID(), batchId: 'b', receiptId: 'r', rowSequence: 1, partnerId: 'P', carrierCode: 'UPS',
  serviceCode: 'SVC', serviceName: 'SVC', serviceType: 'FLAT', regionCode: 'USA', destZone: 'Zone 1',
  weightFrom: 20, weightTo: 20, weightStep: 0.5, rateUnit: 'PER_SHIPMENT', currency: 'VND', baseRate: 2000000,
  fuelStatus: 'INCLUDED', vatStatus: 'INCLUDED', dimDivisor: 5000,
  provenance: { type: 'EXCEL_CELL', fileName: 't.xlsx', sheetName: 'AIR X', cellAddress: 'B2' },
  ruleCheckStatus: 'VALID', ruleViolationReasons: [], ...o,
});
const quote = (rates, weightKg, extra = {}, remote = []) =>
  engine.calculateQuote({ serviceCode: 'SVC', region: 'USA', weightKg, requireVat: false, ...extra }, rates, [],
    new Map(remote.map((r, i) => [String(i), r])), [], {});
const item = (sheet, weightFrom, rateUnit = 'PER_KG', minBillableWeight = null) => ({ sourceSheetName: sheet, weightFrom, rateUnit, minBillableWeight });
const rule = (o) => ({ id: randomUUID(), sourceSheetName: 'AIR X', notes: null, zipcodePattern: null, surchargeAmount: 0, surchargeUnit: 'PER_SHIPMENT', currency: 'VND', ...o });

test('trên 20 kg làm tròn lên 1 kg: 20,01 kg tính 21 kg thay vì bị chặn ở khoảng hở', () => {
  const band = (step) => [rate(), rate({ weightFrom: 21, weightTo: 45, rateUnit: 'PER_KG', baseRate: 100000, weightStep: step })];
  assert.equal(quote(band(0.5), 20.01).isQuotable, false);
  const r = quote(band(1), 20.01);
  assert.equal(r.isQuotable, true);
  assert.equal(r.chargeableWeightKg, 21);
  assert.equal(quote(band(1), 44.01).chargeableWeightKg, 45);
});

test('cân tính tối thiểu: hàng 15 kg ở bảng bắt đầu từ 21 kg được tính 21 kg', () => {
  const bands = (min) => [rate({ weightFrom: 21, weightTo: 45, rateUnit: 'PER_KG', baseRate: 100000, weightStep: 1, minBillableWeight: min })];
  assert.equal(quote(bands(null), 15).isQuotable, false);
  const r = quote(bands(21), 15);
  assert.equal(r.chargeableWeightKg, 21);
  assert.equal(r.level1RawRate, 2100000);
});

test('ZIP có hai mức phí vùng xa: đã chốt thì tính mức cao hơn và không cho gửi khách; chưa chốt thì khóa', () => {
  const zip = (amount, mode) => ({ zipcode: '00008', zoneType: 'REMOTE', surchargeAmount: amount, surchargeUnit: 'PER_SHIPMENT', currency: 'VND', partnerId: 'P', targetRegion: 'USA', combinationMode: mode });
  const rates = [rate({ weightFrom: 5, weightTo: 5, baseRate: 1000000 })];
  const locked = quote(rates, 5, { destinationZip: '00008', countryHint: 'USA' }, [zip(200000, 'UNRESOLVED'), zip(650000, MAX_PROVISIONAL)]);
  assert.equal(locked.isQuotable, false);
  const r = quote(rates, 5, { destinationZip: '00008', countryHint: 'USA' }, [zip(200000, MAX_PROVISIONAL), zip(650000, MAX_PROVISIONAL)]);
  assert.equal(r.isQuotable, true);
  assert.ok(r.breakdown.some((b) => b.amount === 650000));
  assert.ok(r.assumptions.some((a) => a.code === 'REMOTE_ZIP_PROVISIONAL'));
  assert.match(exportBlockReason({ is_quotable: true, assumptions: r.assumptions }), /giá tạm/);
});

test('vượt kg/bill: đã chốt "tổng lô, chia bill" thì không khóa và nói số bill; chưa chốt vẫn khóa', () => {
  const limit = { ruleCategory: 'LIMIT', sourceSheetName: 'AIR X', notes: 'Trọng Lượng Tối Đa /Bill/Địa Chỉ : 70Kg' };
  assert.ok(checkFileLimits([limit], { weightKg: 100 }, 5000, 'AIR X').blockReason);
  const split = checkFileLimits([{ ...limit, combinationMode: SPLIT_BILLS }], { weightKg: 100 }, 5000, 'AIR X');
  assert.equal(split.blockReason, null);
  assert.match(split.assumptions[0].messageVi, /2 bill/);
  // Giới hạn theo kiện không phải giới hạn bill: chế độ chia bill không mở khóa
  const perPiece = checkFileLimits([{ ...limit, notes: 'Tối đa 30kg/kiện', combinationMode: SPLIT_BILLS }], { weightKg: 40 }, 5000, 'AIR X');
  assert.ok(perPiece.blockReason);
});

test('câu hỏi quy tắc theo sheet: chỉ hỏi khi sheet có trường hợp đó, gợi ý của đại lý lên đầu và ghi nguồn', () => {
  const items = [
    item('AIR X', 0.5, 'PER_SHIPMENT'), item('AIR X', 21),
    item('SEA X', 21), item('SEA Y', 21, 'PER_KG', 21), item('SMALL', 0.5, 'PER_SHIPMENT'),
  ];
  const rules = [
    rule({ ruleCategory: 'LIMIT', notes: 'Trọng Lượng Tối Đa /Bill/Địa Chỉ : 70Kg' }),
    rule({ ruleCategory: 'LIMIT', sourceSheetName: 'SEA X', notes: 'Tối đa 30kg/kiện' }),
    rule({ ruleCategory: 'REMOTE_ZIPCODE', sourceSheetName: 'Remote', zipcodePattern: '00008', surchargeAmount: 200000 }),
    rule({ ruleCategory: 'REMOTE_ZIPCODE', sourceSheetName: 'Remote', zipcodePattern: '00008', surchargeAmount: 650000 }),
    rule({ ruleCategory: 'REMOTE_ZIPCODE', sourceSheetName: 'Remote', zipcodePattern: '10001', surchargeAmount: 200000 }),
  ];
  const preset = { match: ['P'], source: 'theo xác nhận của đại lý', sheets: { 'air x': { weight_step: 'STEP_1', bill_limit: 'ASK_SUPPLIER' } } };
  const qs = pricingRuleQuestions(items, rules, preset);
  const keys = qs.map((q) => q.questionKey).sort();
  assert.deepEqual(keys, [
    'RULE_BILL_LIMIT:AIR X', 'RULE_MIN_BILLABLE:SEA X', 'RULE_REMOTE_DUP:Remote',
    'RULE_WEIGHT_STEP:AIR X', 'RULE_WEIGHT_STEP:SEA X', 'RULE_WEIGHT_STEP:SEA Y',
  ]);
  assert.ok(qs.every((q) => q.severity === 'RECOMMENDED'));
  const step = qs.find((q) => q.questionKey === 'RULE_WEIGHT_STEP:AIR X');
  assert.equal(step.suggestedOptions[0].value, 'STEP_1');
  assert.match(step.suggestedOptions[0].label, /theo xác nhận của đại lý/);
  assert.match(qs.find((q) => q.questionKey === 'RULE_BILL_LIMIT:AIR X').suggestedOptions[0].label, /^Chưa rõ – hỏi đại lý/);
  assert.doesNotMatch(qs.find((q) => q.questionKey === 'RULE_WEIGHT_STEP:SEA X').suggestedOptions[0].label, /theo xác nhận/);
  assert.deepEqual(qs.find((q) => q.questionKey === 'RULE_REMOTE_DUP:Remote').suggestedOptions[0].payload.zips, ['00008']);
  // Mọi câu quy tắc đều có đường "chưa rõ, hỏi đại lý"
  assert.ok(qs.every((q) => q.suggestedOptions.some((o) => o.value === 'ASK_SUPPLIER' && o.payload.ask_supplier === true)));
});

test('câu trả lời quy tắc được nhớ theo sheet cho file sau của cùng đại lý', () => {
  const q = { questionKey: 'RULE_WEIGHT_STEP:AIR X', questionVi: 'a', contextVi: 'b' };
  assert.equal(answerMemoryKey(q, 'STEP_1'), 'RULE_WEIGHT_STEP:AIR X');
  assert.equal(answerMemoryKey({ ...q, contextVi: 'khác' }, 'STEP_1'), 'RULE_WEIGHT_STEP:AIR X');
});

test('file gợi ý theo đại lý: không có file thì không gợi ý; khớp theo mã hoặc tên đại lý', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-preset-'));
  const saved = process.env.K33_RULE_PRESETS_FILE;
  try {
    process.env.K33_RULE_PRESETS_FILE = path.join(temp, 'none.json');
    assert.equal(loadPartnerPreset('P', 'P LOGISTICS'), null);
    const file = path.join(temp, 'presets.json');
    fs.writeFileSync(file, JSON.stringify({ partners: [{ match: ['p logistics'], source: 's', sheets: {} }] }));
    process.env.K33_RULE_PRESETS_FILE = file;
    assert.equal(loadPartnerPreset('X', 'P LOGISTICS').source, 's');
    assert.equal(loadPartnerPreset('X', 'OTHER'), null);
  } finally {
    if (saved === undefined) delete process.env.K33_RULE_PRESETS_FILE;
    else process.env.K33_RULE_PRESETS_FILE = saved;
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

let temp, prisma;
before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-rules-'));
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  assert(!schema.includes('k33_pricing.db'), 'phải trỏ sang database tạm trước khi db push');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').split(path.sep).join('/')}` } } });
  await prisma.$connect();
});
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

test('trả lời quy tắc ghi đúng sheet, đúng dòng; "hỏi đại lý" trả về cách tính cũ; không đánh dấu phụ phí là đã duyệt', async () => {
  const now = new Date().toISOString();
  await prisma.sourceReceipt.create({ data: { id: 'r1', receiptCode: 'R1', partnerId: 'P', partnerName: 'P', channel: 'UPLOAD', receivedAt: now, sourceFilename: 'p.xlsx', fileSha256: 'x', fileSizeBytes: 1, intakeStatus: 'PARSED' } });
  await prisma.candidateBatch.create({ data: { id: 'b1', receiptId: 'r1', batchCode: 'B1', parserVersion: 'test' } });
  const mk = (sheet, weightFrom, rateUnit) => prisma.candidateItem.create({ data: {
    id: randomUUID(), batchId: 'b1', rowSequence: 1, partnerId: 'P', serviceCode: 'S', serviceName: 'S', serviceType: 'FLAT',
    regionCode: 'USA', destZone: 'Z', weightFrom, weightTo: weightFrom + 10, rateUnit, baseRate: 1000, fuelStatus: 'INCLUDED',
    sourceSheetIndex: 0, sourceSheetName: sheet, sourceCellAddress: 'B2', sourceRowIndex: 2, sourceColIndex: 2,
  } });
  await Promise.all([mk('AIR X', 0.5, 'PER_SHIPMENT'), mk('AIR X', 21, 'PER_KG'), mk('AIR X', 45, 'PER_KG'), mk('AIR Y', 21, 'PER_KG')]);
  const zipRule = (zip, amount) => prisma.surchargeRule.create({ data: {
    id: randomUUID(), receiptId: 'r1', partnerId: 'P', ruleCategory: 'REMOTE_ZIPCODE', targetRegion: 'USA',
    surchargeAmount: amount, surchargeUnit: 'PER_SHIPMENT', zipcodePattern: zip, sourceSheetName: 'Remote', ruleStatus: 'APPROVED',
  } });
  await Promise.all([zipRule('00008', 200000), zipRule('00008', 650000), zipRule('10001', 200000)]);

  const answer = (action, payload, sheet = 'AIR X') => prisma.$transaction((tx) => applyPricingRuleAnswer(tx, {
    batchId: 'b1', receiptId: 'r1', sheet, action, payload, editor: 'test', answer: 'test', nowIso: now,
  }));
  const steps = async () => (await prisma.candidateItem.findMany({ where: { batchId: 'b1' }, orderBy: [{ sourceSheetName: 'asc' }, { weightFrom: 'asc' }] }))
    .map((i) => `${i.sourceSheetName} ${i.weightFrom} ${i.weightStep}`);

  await answer('SET_WEIGHT_STEP', { above_kg: 20, step: 1 });
  assert.deepEqual(await steps(), ['AIR X 0.5 0.5', 'AIR X 21 1', 'AIR X 45 1', 'AIR Y 21 0.5']);
  assert.equal(await prisma.candidateEditLog.count({ where: { batchId: 'b1', fieldName: 'weight_step' } }), 2);
  await answer('SET_WEIGHT_STEP', { above_kg: 20, step: 0.5, ask_supplier: true });
  assert.deepEqual(await steps(), ['AIR X 0.5 0.5', 'AIR X 21 0.5', 'AIR X 45 0.5', 'AIR Y 21 0.5']);
  await assert.rejects(answer('SET_WEIGHT_STEP', { step: 3 }), /không hợp lệ/);

  await answer('SET_MIN_BILLABLE', { min_kg: 21 }, 'AIR Y');
  assert.equal((await prisma.candidateItem.findFirst({ where: { sourceSheetName: 'AIR Y' } })).minBillableWeight, 21);

  await answer('SET_REMOTE_DUPLICATE', { mode: MAX_PROVISIONAL, zips: ['00008'] }, 'Remote');
  const zips = await prisma.surchargeRule.findMany({ where: { receiptId: 'r1' }, orderBy: { zipcodePattern: 'asc' } });
  assert.deepEqual(zips.map((z) => `${z.zipcodePattern} ${z.combinationMode}`).sort(), ['00008 MAX_PROVISIONAL', '00008 MAX_PROVISIONAL', '10001 UNRESOLVED']);
  assert.ok(zips.every((z) => z.verifiedBy === null), 'chọn cách tính không phải là duyệt mức phí');
});

test('sheet mới chưa chốt quy tắc thì khóa riêng sheet đó; sheet đã có ở bản trước không bị khóa', async () => {
  const { ruleLockedSheets, newSheetsOf } = dist('modules/candidate/sheet-novelty');
  const { quoteCoverage } = dist('domain/quote-coverage');
  const now = new Date().toISOString();
  await prisma.sourceReceipt.create({ data: { id: 'rn', receiptCode: 'RN', partnerId: 'NEW', partnerName: 'NEW', channel: 'UPLOAD', receivedAt: now, sourceFilename: 'n.xlsx', fileSha256: 'n', fileSizeBytes: 1, intakeStatus: 'PARSED' } });
  const batch = (id, version) => prisma.candidateBatch.create({ data: { id, receiptId: 'rn', batchCode: id, parserVersion: 'test', versionNumber: version } });
  await batch('v1', 1);
  await batch('v2', 2);
  const item = (batchId, sheet) => prisma.candidateItem.create({ data: {
    id: randomUUID(), batchId, rowSequence: 1, partnerId: 'NEW', serviceCode: 'S', serviceName: 'S', serviceType: 'FLAT',
    regionCode: 'USA', destZone: 'Z', weightFrom: 21, weightTo: 45, rateUnit: 'PER_KG', baseRate: 1000, fuelStatus: 'INCLUDED',
    sourceSheetIndex: 0, sourceSheetName: sheet, sourceCellAddress: 'B2', sourceRowIndex: 2, sourceColIndex: 2,
  } });
  await Promise.all([item('v1', 'AIR A'), item('v2', 'AIR A'), item('v2', 'AIR B')]);
  const ask = (batchId, sheet, status, payload) => prisma.clarificationQuestion.create({ data: {
    id: randomUUID(), batchId, questionKey: `RULE_WEIGHT_STEP:${sheet}`, category: 'PRICING_RULE', severity: 'RECOMMENDED',
    targetSheet: sheet, questionVi: 'q', suggestedOptionsJson: '[]', status, answerPayloadJson: payload ? JSON.stringify(payload) : null, createdAt: now,
  } });
  await Promise.all([ask('v1', 'AIR A', 'OPEN'), ask('v2', 'AIR A', 'OPEN'), ask('v2', 'AIR B', 'OPEN')]);

  assert.deepEqual([...(await newSheetsOf(prisma, 'v1'))], ['AIR A'], 'bảng đầu tiên: mọi sheet đều mới');
  assert.deepEqual([...(await newSheetsOf(prisma, 'v2'))], ['AIR B']);
  assert.deepEqual(await ruleLockedSheets(prisma, 'v2'), ['AIR B']);

  const setAnswer = (payload) => prisma.clarificationQuestion.updateMany({
    where: { batchId: 'v2', targetSheet: 'AIR B' }, data: { status: 'ANSWERED', answerPayloadJson: JSON.stringify(payload) },
  });
  await setAnswer({ action: 'SET_WEIGHT_STEP', step: 0.5, ask_supplier: true });
  assert.deepEqual(await ruleLockedSheets(prisma, 'v2'), ['AIR B'], 'đang chờ hỏi đại lý thì vẫn khóa');
  await setAnswer({ action: 'SET_WEIGHT_STEP', step: 1 });
  assert.deepEqual(await ruleLockedSheets(prisma, 'v2'), []);

  const context = { heldRules: [], priceSheets: ['AIR B'], unread: [], dimUnknownSheets: [], ruleLockedSheets: ['AIR B'] };
  assert.match(quoteCoverage(context, 'AIR B', { weightKg: 30 }).blockReason, /Sheet mới "AIR B" chưa chốt quy tắc/);
  assert.equal(quoteCoverage(context, 'AIR A', { weightKg: 30 }).blockReason, null);
});

test('câu quy tắc của sheet mới nói trước là "chưa rõ" sẽ tạm khóa sheet', () => {
  const qs = pricingRuleQuestions([item('AIR B', 21), item('AIR A', 21)], [], null, new Set(['AIR B']));
  const label = (sheet) => qs.find((q) => q.targetSheet === sheet).suggestedOptions.find((o) => o.value === 'ASK_SUPPLIER').label;
  assert.match(label('AIR B'), /tạm khóa báo giá sheet này/);
  assert.match(label('AIR A'), /giữ cách tính hiện tại/);
});

test('câu hỏi làm tròn nói theo mốc thật của file (21 kg), không cố định 20 kg', () => {
  const qs = pricingRuleQuestions([item('AIR X', 20.5, 'PER_SHIPMENT'), item('AIR X', 21)], [], null);
  const q = qs.find((x) => x.questionKey === 'RULE_WEIGHT_STEP:AIR X');
  assert.match(q.questionVi, /từ 21 kg trở lên/);
  assert.equal(q.suggestedOptions[0].label, 'Từ 21 kg làm tròn lên 1 kg');
  assert.match(q.contextVi, /Ví dụ 21,01 kg: làm tròn 0,5 kg là 21,5 kg, lên 1 kg là 22 kg/);
});

test('khoảng hở 44–45 kg hết khi dòng giá theo kg làm tròn lên 1 kg', () => {
  const { refreshWeightGapFindings, gapCoveredByStep } = dist('domain/weight-gaps');
  const row = (from, to, unit, step) => ({ sheetName: 'S', serviceCode: 'A', destZone: 'Z', rateUnit: unit, weightFrom: from, weightTo: to, weightStep: step });
  const finding = { code: 'WEIGHT_GAP', sheetName: 'S', cellAddress: 'B50', titleVi: 't', detailVi: 'd' };
  const other = { code: 'TIER_CLIFF', sheetName: 'S', cellAddress: 'B1', titleVi: 't', detailVi: 'd' };
  const table = (step) => [row(20.5, 20.5, 'PER_SHIPMENT', 0.5), row(21, 44, 'PER_KG', step), row(45, 70, 'PER_KG', step), row(71, 99, 'PER_KG', step)];
  assert.deepEqual(refreshWeightGapFindings([finding, other], table(1)), [other]);
  assert.deepEqual(refreshWeightGapFindings([finding, other], table(0.5)), [finding, other]);
  // Giá theo mốc không làm tròn nên khoảng hở vẫn còn
  assert.equal(gapCoveredByStep(20, 21, { rateUnit: 'PER_SHIPMENT', weightStep: 1 }), false);
  assert.equal(gapCoveredByStep(44, 45, { rateUnit: 'PER_KG', weightStep: null }), false);
  assert.equal(gapCoveredByStep(44, 46, { rateUnit: 'PER_KG', weightStep: 1 }), false);
});

// F114: phụ phí bắt buộc ngoại tệ không được cộng như tiền đồng. Số tiền, tỷ giá là số giả (TEST).
const mand = (o) => ({ partnerId: 'P', receiptId: 'r', serviceCode: 'SVC', ruleCategory: 'MANDATORY_FEE', ruleStatus: 'ACTIVE',
  combinationMode: 'ADDITIVE', commodityCode: 'GO_GREEN', commodityNameVi: 'Phí TEST', targetRegion: 'ALL',
  surchargeAmount: 15, surchargeUnit: 'PER_SHIPMENT', minSurchargeAmount: null, sourceSheetName: 'AIR X', ...o });
const quoteWithMand = (rates, fees, options = {}) =>
  engine.calculateQuote({ serviceCode: 'SVC', region: 'USA', weightKg: 20, requireVat: false }, rates, [], new Map(), fees, options);

test('F114 phí bắt buộc USD trên bảng giá VND: có tỷ giá thì đổi ra đồng, không cộng 15 đ', () => {
  const r = quoteWithMand([rate()], [mand({ currency: 'USD' })], { fxRates: { USD: 25000 } });
  const line = r.breakdown.find((b) => b.code === 'MANDATORY_GO_GREEN');
  assert.equal(line.status, 'CHARGED');
  assert.equal(line.amount, 375000);
});

test('F114 phí bắt buộc USD trên bảng giá VND: chưa có tỷ giá thì khoá, không đoán', () => {
  const r = quoteWithMand([rate()], [mand({ currency: 'USD' })]);
  const line = r.breakdown.find((b) => b.code === 'MANDATORY_GO_GREEN');
  assert.equal(line.status, 'UNKNOWN');
  assert.equal(line.amount, 0);
  assert.equal(r.isQuotable, false);
});

test('F114 phí bắt buộc USD theo kg trên bảng giá USD: cộng thẳng, giữ số lẻ', () => {
  const r = quoteWithMand([rate({ currency: 'USD', baseRate: 100 })], [mand({ currency: 'USD', surchargeUnit: 'PER_KG', surchargeAmount: 0.15 })]);
  const line = r.breakdown.find((b) => b.code === 'MANDATORY_GO_GREEN');
  assert.equal(line.status, 'CHARGED');
  assert.equal(line.amount, 3);
});

test('F114 phí bắt buộc VND (hoặc chưa ghi loại tiền) giữ cách tính cũ', () => {
  const r = quoteWithMand([rate()], [mand({ surchargeAmount: 50000 })]);
  const line = r.breakdown.find((b) => b.code === 'MANDATORY_GO_GREEN');
  assert.equal(line.status, 'CHARGED');
  assert.equal(line.amount, 50000);
});

// F127: phí bắt buộc theo kiện / theo món nhân số khách nhập (thiếu thì khoá); phí cao điểm theo đúng loại tiền. Số giả TEST.
const quoteReq = (extra, rates, fees, options = {}) =>
  engine.calculateQuote({ serviceCode: 'SVC', region: 'USA', weightKg: 20, requireVat: false, ...extra }, rates, [], new Map(), fees, options);

test('F127 phí bắt buộc theo kiện nhân số kiện, không cộng một lần', () => {
  const r = quoteReq({ packageCount: 3 }, [rate()], [mand({ surchargeUnit: 'PER_PACKAGE', surchargeAmount: 50000 })]);
  const line = r.breakdown.find((b) => b.code === 'MANDATORY_GO_GREEN');
  assert.equal(line.status, 'CHARGED');
  assert.equal(line.amount, 150000);
});

test('F127 phí bắt buộc theo kiện chưa nhập số kiện: tính 1 kiện và ghi rõ giả định', () => {
  const r = quoteReq({}, [rate()], [mand({ surchargeUnit: 'PER_PACKAGE', surchargeAmount: 50000 })]);
  assert.equal(r.breakdown.find((b) => b.code === 'MANDATORY_GO_GREEN').amount, 50000);
  assert.ok(r.assumptions.some((a) => a.code === 'PACKAGE_COUNT_ASSUMED' && /Phí TEST/.test(a.messageVi)));
});

test('F127 phí bắt buộc theo món mà chưa nhập số món thì khoá, không coi là 1', () => {
  const r = quoteReq({}, [rate()], [mand({ surchargeUnit: 'PER_ITEM', surchargeAmount: 50000 })]);
  const line = r.breakdown.find((b) => b.code === 'MANDATORY_GO_GREEN');
  assert.equal(line.status, 'UNKNOWN');
  assert.equal(r.isQuotable, false);
});

test('phụ thu loại hàng theo món chưa nhập số lượng: khoá, câu báo chỉ ô cần nhập, không có mã nội bộ', () => {
  const goods = (o = {}) => ({ partnerId: 'P', receiptId: 'r', serviceCode: 'SVC', targetRegion: 'ALL', commodityCode: 'TEST_ITEM',
    commodityNameVi: 'Hàng TEST', surchargeAmount: 20000, surchargeUnit: 'PER_ITEM', currency: 'VND', minSurchargeAmount: null,
    tiersJson: null, sourceSheetName: 'AIR X', ...o });
  const run = (extra, c) => engine.calculateQuote({ serviceCode: 'SVC', region: 'USA', weightKg: 20, requireVat: false, commodityCode: 'TEST_ITEM', ...extra },
    [rate()], [c], new Map(), [], {});
  for (const c of [goods(), goods({ tiersJson: JSON.stringify({ requiresItemCount: true }) })]) {
    const missing = run({}, c);
    assert.equal(missing.isQuotable, false);
    assert.match(missing.unquotableReason, /nhập số lượng ở ô "Số lượng món \/ chai \/ cái"/);
    const text = JSON.stringify([missing.unquotableReason, missing.breakdown]);
    assert.doesNotMatch(text, /item_count|\(BLOCKED\)|PER_ITEM\)/);
  }
  const counted = run({ itemCount: 3 }, goods());
  assert.equal(counted.breakdown.find((b) => b.code === 'SURCHARGE_TEST_ITEM').amount, 60000);

  // Phụ thu theo kiện (VD đọc từ ảnh "/kiện"): nhân số kiện, không hỏi số món; chưa nhập số kiện thì tính 1 kiện và ghi rõ
  const perPackage = goods({ surchargeUnit: 'PER_PACKAGE' });
  const two = run({ packageCount: 2 }, perPackage);
  assert.equal(two.isQuotable, true);
  assert.equal(two.breakdown.find((b) => b.code === 'SURCHARGE_TEST_ITEM').amount, 40000);
  const one = run({}, perPackage);
  assert.equal(one.breakdown.find((b) => b.code === 'SURCHARGE_TEST_ITEM').amount, 20000);
  assert.ok(one.assumptions.some((a) => a.code === 'PACKAGE_COUNT_ASSUMED' && /Hàng TEST/.test(a.messageVi)));
  assert.equal(run({ packageCount: 2, itemCount: 40 }, perPackage).breakdown.find((b) => b.code === 'SURCHARGE_TEST_ITEM').amount, 40000);
});

test('F127 phí cao điểm USD/kg trên bảng giá VND đổi qua tỷ giá, không cộng như tiền đồng', () => {
  const peak = mand({ commodityCode: 'X_PEAK_AMERICAS', targetRegion: 'AMERICAS', surchargeUnit: 'PER_KG', surchargeAmount: 0.2, currency: 'USD' });
  const ok = quoteReq({ countryHint: 'Mỹ' }, [rate()], [peak], { fxRates: { USD: 25000 } });
  const line = ok.breakdown.find((b) => b.code === 'MANDATORY_X_PEAK_AMERICAS');
  assert.equal(line.status, 'CHARGED');
  assert.equal(line.amount, 100000);
  const noFx = quoteReq({ countryHint: 'Mỹ' }, [rate()], [peak]);
  assert.equal(noFx.breakdown.find((b) => b.code === 'MANDATORY_X_PEAK_AMERICAS').status, 'UNKNOWN');
  assert.equal(noFx.isQuotable, false);
});

test('F295: cân quy đổi vừa vượt một nấc thì sang nấc kế, không bị làm tròn xuống', () => {
  const perKg = [rate({ weightFrom: 0.5, weightTo: 45, rateUnit: 'PER_KG', baseRate: 100000, weightStep: 0.5 })];
  // 10 × 73 × 137 = 100.010 cm³ ÷ 5000 = 20,002 kg → hãng tính 20,5 kg
  const over = quote(perKg, 5, { lengthCm: 10, widthCm: 73, heightCm: 137 });
  assert.equal(over.dimWeightKg, 20.01);
  assert.equal(over.chargeableWeightKg, 20.5);
  // Đúng mốc thì giữ mốc: 100 × 50 × 20 = 100.000 cm³ → 20 kg
  const exact = quote(perKg, 5, { lengthCm: 100, widthCm: 50, heightCm: 20 });
  assert.equal(exact.dimWeightKg, 20);
  assert.equal(exact.chargeableWeightKg, 20);
  // Số lẻ của kích thước không đẩy nhầm lên: 30,5 × 20 × 10 = 6.100 cm³ → 1,22 kg → 1,5 kg
  const odd = quote(perKg, 1, { lengthCm: 30.5, widthCm: 20, heightCm: 10 });
  assert.equal(odd.dimWeightKg, 1.22);
  assert.equal(odd.chargeableWeightKg, 1.5);
});

test('F288: nhãn PPXD/VAT trên phiếu viết phần trăm kiểu Việt (22,5%), số tiền không đổi', () => {
  const r = quote([rate({ fuelStatus: 'EXCL', fuelRatePercent: 22.5, vatStatus: 'EXCL', vatRatePercent: 8 })], 20, { requireVat: true });
  const fuel = r.breakdown.find((b) => b.code === 'FUEL_SURCHARGE');
  assert.equal(fuel.labelVi, 'Phụ phí nhiên liệu xăng dầu (PPXD 22,5%)');
  assert.equal(fuel.notes, 'Tính 22,5% trên cước cơ bản');
  assert.equal(fuel.amount, 450000);
  const vat = r.breakdown.find((b) => b.code === 'TAX_VAT');
  assert.equal(vat.labelVi, 'Thuế GTGT (VAT 8%)');
  assert.equal(vat.amount, 196000);
});
