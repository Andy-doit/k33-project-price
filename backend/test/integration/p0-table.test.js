// Bảng giá P0: đơn giá trọn gói phải gồm cả VAT, không ẩn nấc cân lớn, không hiện mã đại lý thay cho tên.
// Chạy trên bản build (dist), SQLite tạm, không gọi mạng ngoài.
const { test, before, after } = require('node:test');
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
const { RatesService } = dist('modules/rates/rates.service');
const { unitAllin } = dist('domain/unit-allin');
const { ApproveBatchDto } = dist('modules/candidate/candidate.controller');
const { validate } = require('class-validator');
const { plainToInstance } = require('class-transformer');

let temp, prisma;
const item = (id, extra) => ({
  id, batchId: 'b1', rowSequence: 1, partnerId: 'DOI_TAC_X', serviceCode: 'CN', serviceName: 'China', serviceType: 'EXPRESS',
  regionCode: 'MULTI_ZONE', destZone: 'Dịch vụ giá rẻ', weightFrom: 1001, weightTo: 99999, baseRate: 50000,
  // VAT 10%, không dùng 8%: mức giảm 8% hết hạn 31/12/2026 nên từ 01/01/2027 đơn giá cộng 8% bị khóa theo ngày chạy test
  baselineAllinRate: 50000, fuelStatus: 'INCLUDED', vatStatus: 'EXCL', vatRatePercent: 10, currency: 'VND',
  sourceSheetIndex: 0, sourceSheetName: 'Ảnh · CHINA', sourceCellAddress: 'C9', sourceRowIndex: 14, sourceColIndex: 3,
  ...extra,
});

before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-p0-'));
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  assert(!schema.includes('k33_pricing.db'), 'phải trỏ sang database tạm trước khi db push');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').split(path.sep).join('/')}` } } });
  await prisma.$connect();
  await prisma.sourceReceipt.create({ data: {
    id: 'r1', receiptCode: 'RCP-1', partnerId: 'DOI_TAC_X', partnerName: 'Đối tác X', channel: 'PORTAL_UPLOAD',
    receivedAt: '2026-12-15 00:00:00', sourceFilename: 'doi-tac-x.jpg', fileSha256: 'x', fileSizeBytes: 1, intakeStatus: 'VALIDATED',
  } });
  await prisma.candidateBatch.create({ data: {
    id: 'b1', receiptId: 'r1', batchCode: 'BAT-X-1', parserVersion: '{}', batchStatus: 'ACTIVE', effectiveFrom: '2026-07-07',
  } });
  await prisma.candidateItem.create({ data: item('i1') });
  await prisma.candidateItem.create({ data: item('i2', { rowSequence: 2, weightFrom: 21, weightTo: 30, baseRate: 60000, baselineAllinRate: 60000, vatStatus: 'UNKNOWN', vatRatePercent: null }) });
});
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

test('màn P0 thấy cả nấc "1001+", tên đại lý đúng, đơn giá trọn gói gồm VAT', async () => {
  const rows = await new RatesService(prisma).getRates('ALL', 10000);
  assert.equal(rows.length, 2);
  const big = rows.find((r) => r.id === 'i1');
  assert.equal(big.partner_name, 'Đối tác X');
  assert.equal(big.unit_allin, 55000);
  assert.equal(big.allin_lock_reason, null);
  const unknownVat = rows.find((r) => r.id === 'i2');
  assert.equal(unknownVat.unit_allin, null);
  assert.equal(unknownVat.allin_lock_reason, 'Chưa rõ VAT');
});

test('đơn giá trọn gói: thiếu thông tin nào thì khóa đúng lý do, không đoán', () => {
  const base = { baseRate: 100, baselineAllinRate: 110, fuelStatus: 'EXCL', fuelRatePercent: 10, vatStatus: 'EXCL', vatRatePercent: 8, currency: 'VND' };
  assert.deepEqual(unitAllin(base), { value: 119, lockReason: null });
  assert.equal(unitAllin({ ...base, vatStatus: 'INCLUDED' }).value, 110);
  assert.equal(unitAllin({ ...base, currency: 'USD', baselineAllinRate: 10.5 }).value, 11.34);
  assert.equal(unitAllin({ ...base, fuelStatus: 'UNKNOWN' }).lockReason, 'Chưa rõ PPXD');
  assert.equal(unitAllin({ ...base, fuelRatePercent: null }).lockReason, 'Thiếu mức % PPXD');
  assert.equal(unitAllin({ ...base, vatRatePercent: null }).lockReason, 'Thiếu mức % VAT');
  assert.equal(unitAllin({ ...base, currency: 'UNKNOWN' }).lockReason, 'Chưa rõ loại tiền');
  assert.equal(unitAllin({ ...base, baseRate: 0 }).lockReason, 'Chưa có giá gốc');
});

test('duyệt, kích hoạt, hủy phải có tên người làm', async () => {
  const errors = async (body) => (await validate(plainToInstance(ApproveBatchDto, body))).map((e) => e.property);
  assert.deepEqual(await errors({}), ['reviewer_name']);
  assert.deepEqual(await errors({ reviewer_name: '   ' }), ['reviewer_name']);
  assert.deepEqual(await errors({ reviewer_name: 'Trưởng phòng Ops K33' }), []);
});

const { cheaperNextBand } = dist('domain/break-weight');
const { reducedVatExpired } = dist('domain/vat-policy');
const { buildCustomerMessage, quoteValidUntil } = dist('modules/quote/customer-message');

test('nặng hơn mà rẻ hơn: gợi ý nấc trên, không đổi giá', () => {
  // Bảng giả: 1 kg 200.000; 2–30 kg cộng 40.000/kg; 31–100 kg 42.000/kg
  const first = { rateUnit: 'PER_SHIPMENT', weightFrom: 1, weightTo: 1, baseRate: 200000 };
  const step = { rateUnit: 'PER_STEP', weightFrom: 2, weightTo: 30, baseRate: 40000, weightStep: 1 };
  const perKg = { rateUnit: 'PER_KG', weightFrom: 31, weightTo: 100, baseRate: 42000 };
  const rates = [first, step, perKg];
  const hint = cheaperNextBand(step, 30, 1360000, rates);
  assert.equal(hint.weightKg, 31);
  assert.equal(hint.rawAmount, 1302000);
  assert.equal(cheaperNextBand(step, 10, 560000, rates), null);
});

test('VAT 8% hết hạn sau 31/12/2026', () => {
  assert.equal(reducedVatExpired(8, '2026-12-31'), false);
  assert.equal(reducedVatExpired(8, '2027-01-01'), true);
  assert.equal(reducedVatExpired(10, '2027-01-01'), false);
  const row = { baseRate: 100, baselineAllinRate: 100, fuelStatus: 'INCLUDED', vatStatus: 'EXCL', vatRatePercent: 8, currency: 'VND' };
  assert.equal(unitAllin(row, '2027-01-02').lockReason, 'VAT 8% hết hạn 31/12/2026, cần xác nhận mức mới');
  assert.equal(unitAllin(row, '2026-12-15').value, 108);
});

test('F240: giá đã cộng VAT 8% (giảm tạm thời tới 31/12/2026): hạn phiếu không vượt ngày hết mức giảm', () => {
  assert.equal(quoteValidUntil('2026-12-27', null, 'Gồm VAT 8%'), '2026-12-31');
  assert.equal(quoteValidUntil('2026-12-27', '2026-12-29', 'Gồm VAT 8%'), '2026-12-29', 'bảng hết trước thì theo bảng');
  assert.equal(quoteValidUntil('2026-12-20', null, 'Gồm VAT 8%'), '2026-12-27', 'cả tuần nằm trong mức giảm: đủ 7 ngày');
  assert.equal(quoteValidUntil('2026-12-27', null, 'Gồm VAT 10%'), '2027-01-03');
  assert.equal(quoteValidUntil('2026-12-27', null, 'VAT đã gồm trong giá file'), '2027-01-03');
  assert.equal(quoteValidUntil('2026-12-27', null, 'Chưa gồm VAT'), '2027-01-03');
  const option = { chargeable_weight_kg: 5, currency: 'VND', sell_price: 1000000, level3_final_allin: 1000000, price_list_valid_to: null, vat_note: 'Gồm VAT 8%' };
  assert.match(buildCustomerMessage(option, [option], { country: 'USA', today: '2026-12-27' }), /hiệu lực đến: 31\/12\/2026/);
});

test('tin nhắn khách: kho nhận, loại hàng, hạn báo giá', () => {
  assert.equal(quoteValidUntil('2026-12-15'), '2026-12-22');
  assert.equal(quoteValidUntil('2026-12-15', '2026-12-18'), '2026-12-18');
  assert.equal(quoteValidUntil('2026-12-15', '2027-03-01'), '2026-12-22');
  const option = {
    partner_name: 'Đối tác X', sheet_name: 'SHEET A - AIR', dest_zone: 'MỸ PHẨM', chargeable_weight_kg: 30,
    currency: 'VND', sell_price: 1500000, level3_final_allin: 1500000, origin: 'TP.HCM', price_list_valid_to: null,
  };
  const text = buildCustomerMessage(option, [option], { country: 'Malaysia', today: '2026-12-15' });
  assert.match(text, /Nhận hàng tại: kho TP\.HCM/);
  assert.match(text, /Loại hàng áp dụng: Mỹ phẩm/);
  assert.match(text, /hiệu lực đến: 22\/12\/2026/);
  assert.doesNotMatch(text, /Đối tác X|SHEET A - AIR/);
  assert.match(buildCustomerMessage({ ...option, dest_zone: 'TẠP HÓA-THỰC PHẨM' }, [], {}), /Loại hàng áp dụng: Tạp hóa, Thực phẩm/);
});

test('F105: bảng giá đang dùng trả mức % PPXD để màn hiện "PPXD +x%" cạnh đơn giá trọn gói', async () => {
  await prisma.candidateItem.create({ data: item('i3', { rowSequence: 3, weightFrom: 31, weightTo: 40, baseRate: 100000, baselineAllinRate: 110000, fuelStatus: 'EXCL', fuelRatePercent: 10 }) });
  const rows = await new RatesService(prisma).getRates('ALL', 10000);
  assert.equal(rows.find((r) => r.id === 'i3').fuel_rate_percent, 10);
  assert.equal(rows.find((r) => r.id === 'i1').fuel_rate_percent, null);
});

test('D12: bảng giá đang dùng lọc, tìm, chia trang ở máy chủ giống cách màn cũ lọc ở trình duyệt', async () => {
  const { RatesController } = dist('modules/rates/rates.controller');
  await prisma.candidateItem.create({ data: item('i4', { rowSequence: 4, weightFrom: 0.5, weightTo: 0.5, regionCode: 'USA', serviceName: 'Hàng Mỹ', destZone: 'ZONE 2' }) });
  await prisma.candidateItem.create({ data: item('i5', { rowSequence: 5, weightFrom: 1, weightTo: 1, destZone: 'GIAO NỘI ĐỊA HCM' }) });
  await prisma.candidateItem.create({ data: item('i6', { rowSequence: 6, weightFrom: 2, weightTo: 2, ruleCheckStatus: 'ERROR' }) });
  const svc = new RatesService(prisma);
  const old = (await svc.getRates('ALL', 10000)).filter((r) => !/GIAO\s*NỘI\s*ĐỊA/i.test(r.dest_zone));
  const page = await svc.listRates({ region: 'ALL', offset: 0, limit: 2 });
  assert.equal(page.total, old.length);
  assert.equal(page.local_count, 1, 'dòng giao nội địa được đếm riêng');
  assert.deepEqual(page.items.map((r) => r.id), ['i4', 'i2'], 'đúng thứ tự cân tăng dần, cắt đúng 2 dòng');
  assert.deepEqual(page.items[1], old.find((r) => r.id === 'i2'), 'dòng trả về giống hệt API cũ');
  assert.deepEqual((await svc.listRates({ offset: 2, limit: 2 })).items.map((r) => r.id), ['i3', 'i1']);
  assert.deepEqual([...page.regions].sort(), ['MULTI_ZONE', 'USA']);
  assert.deepEqual((await svc.listRates({ local: true })).items.map((r) => r.id), ['i5']);
  assert.deepEqual((await svc.listRates({ region: 'USA' })).items.map((r) => r.id), ['i4']);
  assert.equal((await svc.listRates({ region: 'USA' })).local_count, 0);
  // tìm không phân biệt hoa thường, cả chữ có dấu; trong tên đại lý, dịch vụ, vùng, sheet
  assert.equal((await svc.listRates({ q: 'ĐỐI TÁC x' })).total, old.length);
  assert.deepEqual((await svc.listRates({ q: 'hàng mỹ' })).items.map((r) => r.id), ['i4']);
  assert.deepEqual((await svc.listRates({ q: 'zone 2' })).items.map((r) => r.id), ['i4']);
  assert.equal((await svc.listRates({ q: 'ảnh · china' })).total, old.length);
  assert.equal((await svc.listRates({ q: 'không có' })).total, 0);
  // giới hạn số dòng một trang
  assert.equal((await svc.listRates({ limit: 100000 })).limit, 500);
  // CSV: đủ mọi dòng đã lọc, chỉ cột cần, giá trọn gói giống API cũ
  const exp = await svc.exportRates({ region: 'ALL' });
  assert.equal(exp.total, old.length);
  assert.deepEqual(exp.items.map((r) => r.id), (await svc.listRates({ limit: 500 })).items.map((r) => r.id));
  const e2 = exp.items.find((r) => r.id === 'i1');
  assert.equal(e2.unit_allin, old.find((r) => r.id === 'i1').unit_allin);
  assert.deepEqual(e2.provenance, { sheet_name: 'Ảnh · CHINA', cell_address: 'C9' });
  assert.equal(e2.rule_violation_reasons, undefined, 'không gửi cột nặng không dùng');
  // tham số sai bị từ chối rõ ràng, tham số lặp không làm lỗi 500
  const ctl = new RatesController(svc);
  await assert.rejects(() => ctl.getRatesPage('ALL', '', '0', 'abc', '100'), /offset phải là số nguyên/);
  await assert.rejects(() => ctl.getRatesPage('ALL', '', '0', '0', '-1'), /limit phải là số nguyên/);
  await assert.rejects(() => ctl.getRatesPage('ALL', 'x'.repeat(201)), /dài quá 200/);
  assert.equal((await ctl.getRatesPage(['USA', 'ALL'], ['a', 'b'])).total, old.length + 0, 'region/q dạng mảng coi như không lọc');
});
