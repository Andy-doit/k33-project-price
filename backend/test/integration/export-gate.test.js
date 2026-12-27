// Máy chủ chặn gửi khách: giá chưa đủ điều kiện thì không có tin nhắn copy, không có phiếu in.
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
const { QuoteService } = dist('modules/quote/quote.service');
const { exportBlockReason } = dist('domain/export-gate');
const { buildCustomerMessage } = dist('modules/quote/customer-message');

let temp, prisma, service;
const snapshot = (id, snapshotCode, extra = {}) => ({
  id, snapshotCode, partnerId: 'PARTNERX', serviceCode: 'SEA_FREIGHT', region: 'USA',
  actualWeightKg: 5, chargeableWeightKg: 5, level1RawRate: 100, level3Final: 1000, isQuotable: 1,
  requestPayload: JSON.stringify({ quoteCurrency: 'VND' }),
  breakdownJson: JSON.stringify([{ code: 'BASE_FREIGHT', amount: 1000, status: 'CHARGED' }]),
  createdAt: '2026-12-15 00:00:00', ...extra,
});

before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-gate-'));
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  assert(!schema.includes('k33_pricing.db'), 'phải trỏ sang database tạm trước khi db push');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').split(path.sep).join('/')}` } } });
  await prisma.$connect();
  service = new QuoteService(prisma, {});
  await prisma.quoteSnapshot.create({ data: snapshot('s1', 'QT-OK') });
  await prisma.quoteSnapshot.create({ data: snapshot('s2', 'QT-BOUNDARY', {
    requestPayload: JSON.stringify({ quoteCurrency: 'VND', assumptionCodes: ['WEIGHT_BOUNDARY_AMBIGUOUS'] }),
  }) });
  await prisma.quoteSnapshot.create({ data: snapshot('s3', 'NHAP-QT-DRAFT') });
  await prisma.quoteSnapshot.create({ data: snapshot('s4', 'QT-FULL', {
    requestPayload: JSON.stringify({
      quoteCurrency: 'VND', countryHint: 'Thailand', originLabel: 'TP.HCM', quoteValidUntil: '2026-12-22',
      assumptionCodes: ['HELD_SURCHARGES_NOT_CHARGED'],
    }),
  }) });
});
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

test('bản lưu đủ điều kiện thì có phiếu khách', async () => {
  const found = await service.getSnapshotByCode('QT-OK');
  assert.equal(found.export_block_reason, null);
  assert.equal(found.customer_view.total, 1000);
});

test('phiếu khách có nước nhận, nơi nhận hàng, hạn hiệu lực và nhắc phụ phí chưa cộng', async () => {
  const view = (await service.getSnapshotByCode('QT-FULL')).customer_view;
  assert.equal(view.destination_country, 'Thailand');
  assert.equal(view.origin, 'TP.HCM');
  assert.equal(view.valid_until, '2026-12-22');
  assert.equal(view.extra_costs_possible, true);
  // Phiếu lưu trước khi có các trường này: để trống, không bịa
  const old = (await service.getSnapshotByCode('QT-OK')).customer_view;
  assert.deepEqual([old.destination_country, old.origin, old.valid_until, old.extra_costs_possible], [null, null, null, false]);
});

test('ngày báo giá theo giờ Việt Nam', () => {
  const { vnToday } = dist('modules/quote/customer-message');
  assert.equal(vnToday(new Date('2026-12-15T18:30:00Z')), '2026-12-16');
  assert.equal(vnToday(new Date('2026-12-15T16:59:00Z')), '2026-12-15');
});

test('cảnh báo đã lưu cùng bản báo giá vẫn chặn phiếu in', async () => {
  const found = await service.getSnapshotByCode('QT-BOUNDARY');
  assert.match(found.export_block_reason, /mốc/);
  assert.equal(found.customer_view, null);
});

test('bản nháp bị chặn ở cả danh sách', async () => {
  const list = await service.listSnapshots('');
  const draft = list.find((row) => row.snapshot_code === 'NHAP-QT-DRAFT');
  assert.match(draft.export_block_reason, /chưa duyệt/);
  assert.equal(draft.customer_view, null);
});

test('các điều kiện chặn', () => {
  assert.equal(exportBlockReason({ is_quotable: true }), null);
  assert.match(exportBlockReason({ is_preview: true, is_quotable: true }), /chưa duyệt/);
  assert.match(exportBlockReason({ is_quotable: false }), /khóa/);
  const line = (code, status) => ({ is_quotable: true, breakdown: [{ code, status }] });
  assert.match(exportBlockReason(line('SURCHARGE_REMOTE_CHECK', 'UNKNOWN')), /vùng xa/);
  assert.equal(exportBlockReason(line('SURCHARGE_REMOTE_CHECK', 'INCLUDED')), null);
  assert.match(exportBlockReason(line('FLUCTUATION_FEE', 'UNKNOWN')), /biến động/);
  assert.match(exportBlockReason(line('TRUCKING_FEE', 'UNKNOWN')), /giao nhận/);
  for (const [code, text] of [
    ['REMOTE_AREA_UNCHECKED', /vùng xa/], ['WEIGHT_BOUNDARY_AMBIGUOUS', /mốc/], ['MANDATORY_FEE_NOT_CHARGED', /chưa gồm/],
    ['FLUCTUATION_FEE_NOT_INCLUDED', /biến động/], ['TRUCKING_FEE_NOT_INCLUDED', /giao nhận/],
  ]) {
    assert.match(exportBlockReason({ is_quotable: true, assumptions: [{ code }] }), text);
  }
});

test('tin nhắn gửi khách không có tên đại lý, giá mua và ghi rõ giá tạm tính', () => {
  const option = {
    partner_name: 'PARTNERX', sheet_name: 'UPS 7-10 ngày', dest_zone: 'CALIFORNIA', service_name: 'PARTNERX UPS',
    chargeable_weight_kg: 5, currency: 'VND', sell_price: 1150000, level3_final_allin: 1000000, assumptions: [],
  };
  const message = buildCustomerMessage(option, [option], { country: 'US', requireVat: true });
  assert.match(message, /UPS/);
  assert.match(message, /1\.150\.000 đ/);
  assert.match(message, /GIÁ TẠM TÍNH: .*mã bưu chính, kích thước kiện/);
  assert.doesNotMatch(message, /PARTNERX|1\.000\.000|CALIFORNIA/);
});

test('F293: tin nhắn gửi khách ghi VAT theo giá thật, file đã gồm VAT thì không ghi "Chưa VAT"', () => {
  const option = (vat_note) => ({
    service_name: 'TEST UPS', chargeable_weight_kg: 5, currency: 'VND', sell_price: 1080000, level3_final_allin: 1000000, vat_note,
  });
  // Bỏ tick "Xuất hóa đơn VAT" nhưng file ghi giá đã gồm VAT: máy không trừ VAT ra được
  assert.match(buildCustomerMessage(option('VAT đã gồm trong giá file'), [], { requireVat: false }), /Tổng cước \(Đã gồm VAT\): 1\.080\.000 đ/);
  assert.match(buildCustomerMessage(option('Chưa gồm VAT'), [], { requireVat: false }), /Tổng cước \(Chưa VAT\)/);
  assert.match(buildCustomerMessage(option('Gồm VAT 8%'), [], { requireVat: true }), /Tổng cước \(Đã gồm VAT\)/);
  // Lựa chọn không có vat_note (máy chủ cũ): theo tick như trước
  assert.match(buildCustomerMessage(option(undefined), [], { requireVat: false }), /Tổng cước \(Chưa VAT\)/);
  assert.match(buildCustomerMessage(option(undefined), [], {}), /Tổng cước \(Đã gồm VAT\)/);
});

test('tin nhắn gửi khách nói rõ kho đến kho hay giao tận nơi', () => {
  const option = (service_name) => ({ service_name, chargeable_weight_kg: 30, currency: 'VND', sell_price: 1000, level3_final_allin: 1000 });
  const message = (name) => buildCustomerMessage(option(name), [], {});
  assert.match(message('ĐẠI LÝ X · THAILAND - TRUCK (KHO - KHO (VND/KG))'), /Hình thức: Kho đến kho/);
  assert.match(message('THAILAND - TRUCK (BANGKOK (GIAO TẬN NƠI))'), /Hình thức: Giao tận nơi/);
  assert.doesNotMatch(message('SEA US · SEA US TRUCKING (KHO CALIFORNIA)'), /Hình thức/);
  assert.doesNotMatch(message('KHO - KHO và GIAO TẬN NƠI'), /Hình thức/);
});

test('F89: tin nhắn gửi khách viết cân lẻ kiểu Việt (2,5 kg), không viết 2.5 dễ đọc nhầm với hàng nghìn', () => {
  const option = (kg) => ({ service_name: 'TEST', chargeable_weight_kg: kg, currency: 'VND', sell_price: 1000, level3_final_allin: 1000 });
  assert.match(buildCustomerMessage(option(2.5), [], {}), /Trọng lượng tính cước: 2,5 kg/);
  assert.match(buildCustomerMessage(option(31), [], {}), /Trọng lượng tính cước: 31 kg/);
});
