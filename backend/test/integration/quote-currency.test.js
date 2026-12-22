// Giá ngoại tệ không được lưu/hiện như đồng; phí giao nội địa không được báo như cước.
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

let temp, prisma, service;
const item = (id, serviceCode, destZone, rowSequence = 1) => ({ id, batchId: 'b1', rowSequence, partnerId: 'P', serviceCode, serviceName: serviceCode, serviceType: 'STANDARD', regionCode: 'USA', destZone, weightFrom: 0, weightTo: 9999, rateUnit: 'PER_SHIPMENT', baseRate: 590, currency: 'USD', vatStatus: 'INCLUDED', fuelStatus: 'INCLUDED', sourceSheetIndex: 0, sourceSheetName: 'SEA US', sourceCellAddress: 'C27', sourceRowIndex: 27, sourceColIndex: 3 });
before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-cur-'));
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  assert(!schema.includes('k33_pricing.db'), 'phải trỏ sang database tạm trước khi db push');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').split(path.sep).join('/')}` } } });
  await prisma.$connect();
  service = new QuoteService(prisma, {});
  await prisma.sourceReceipt.create({ data: { id: 'r1', receiptCode: 'R1', partnerId: 'P', partnerName: 'P', channel: 'UPLOAD', receivedAt: 'x', sourceFilename: 'a.xlsx', fileSha256: 's', fileSizeBytes: 1, intakeStatus: 'RECEIVED' } });
  await prisma.candidateBatch.create({ data: { id: 'b1', receiptId: 'r1', batchCode: 'B1', batchStatus: 'ACTIVE', parserVersion: 'v1' } });
  await prisma.candidateItem.create({ data: item('i1', 'SEA_LOCAL', 'PHÍ GIAO NỘI ĐỊA (đơn giá/ lô)') });
  await prisma.candidateItem.create({ data: item('i2', 'SEA_FREIGHT', 'CALIFORNIA') });
});
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

const quote = (serviceCode) => service.simulateQuote({ partnerId: 'P', serviceCode, region: 'USA', weightKg: 30 });

test('phí giao nội địa không báo giá được, nói rõ lý do', async () => {
  const result = await quote('SEA_LOCAL');
  assert.equal(result.is_quotable, false);
  assert.match(result.unquotable_reason, /phí giao nội địa/);
  assert.equal(result.sell_price, null);
  assert.match((await service.getSnapshotByCode(result.snapshot_code)).unquotable_reason, /phí giao nội địa/);
});

test('bản lưu nhớ đúng loại tiền, bản cũ suy từ bảng giá', async () => {
  const result = await quote('SEA_FREIGHT');
  assert.equal(result.is_quotable, true);
  assert.equal((await service.getSnapshotByCode(result.snapshot_code)).currency, 'USD');
  await prisma.quoteSnapshot.update({ where: { snapshotCode: result.snapshot_code }, data: { requestPayload: '{}' } });
  assert.equal((await service.getSnapshotByCode(result.snapshot_code)).currency, 'USD');
  await prisma.candidateItem.create({ data: { ...item('i3', 'SEA_FREIGHT', 'CALIFORNIA', 3), currency: 'VND' } });
  const listed = (await service.listSnapshots()).find((s) => s.snapshot_code === result.snapshot_code);
  assert.equal(listed.currency, null, 'hai loại tiền thì không đoán');
});

const { compareOptions, topPerCurrency } = dist('modules/quote/option-order');
const option = (partner_id, currency, total) => ({ partner_id, currency, is_quotable: true, level3_final_allin: total, level1_raw_rate: total });

test('không so số khác đơn vị tiền; cắt top theo từng loại tiền', () => {
  const sorted = [option('A', 'USD', 600), option('B', 'VND', 3000000), option('C', 'VND', 2000000), option('C', 'VND', 2500000), option('D', 'AUD', 900)].sort(compareOptions);
  assert.deepEqual(sorted.map((o) => o.currency), ['VND', 'VND', 'VND', 'AUD', 'USD']);
  assert.deepEqual(topPerCurrency(sorted, 1, false).map((o) => [o.currency, o.level3_final_allin]), [['VND', 2000000], ['AUD', 900], ['USD', 600]]);
  assert.deepEqual(topPerCurrency(sorted, 3, true).filter((o) => o.currency === 'VND').map((o) => o.partner_id), ['C', 'B']);
});

test('So sánh giá: VND đứng trước dù số ngoại tệ nhỏ hơn, phí giao nội địa không xuất hiện', async () => {
  await prisma.candidateItem.deleteMany({ where: { id: 'i3' } });
  await prisma.candidateItem.create({ data: { ...item('i4', 'SEA_VND', 'TEXAS', 4), baseRate: 3000000, currency: 'VND' } });
  const result = await service.compareQuotes({ region: 'USA', weightKg: 30 });
  assert.deepEqual(result.options.map((o) => [o.service_code, o.currency]), [['SEA_VND', 'VND'], ['SEA_FREIGHT', 'USD']]);
});

test('vatNote: Sales thấy tỷ lệ VAT đã cộng, kể cả 0%', () => {
  const { vatNote } = dist('modules/quote/quote.service');
  assert.equal(vatNote([{ code: 'TAX_VAT', labelVi: 'Thuế GTGT (VAT 0%)', status: 'CHARGED' }]), 'Gồm VAT 0%');
  assert.equal(vatNote([{ code: 'TAX_VAT', labelVi: 'Thuế GTGT (VAT 8%)', status: 'CHARGED' }]), 'Gồm VAT 8%');
  assert.equal(vatNote([{ code: 'TAX_VAT', labelVi: 'Thuế GTGT (VAT)', status: 'EXCLUDED' }]), 'Chưa gồm VAT');
  assert.equal(vatNote([{ code: 'TAX_VAT', labelVi: 'Thuế GTGT (VAT)', status: 'INCLUDED' }]), 'VAT đã gồm trong giá file');
  assert.equal(vatNote([{ code: 'TAX_VAT', labelVi: 'Thuế GTGT (VAT)', status: 'UNKNOWN' }]), null);
  assert.equal(vatNote([]), null);
});

test('So sánh giá: hiện tên đại lý như lúc nạp file, không hiện mã nội bộ', async () => {
  await prisma.sourceReceipt.update({ where: { id: 'r1' }, data: { partnerName: 'Đại lý Thử P' } });
  try {
    const result = await service.compareQuotes({ region: 'USA', weightKg: 30 });
    assert.ok(result.options.length > 0);
    for (const o of result.options) assert.equal(o.partner_name, 'Đại lý Thử P');
    assert.equal((await quote('SEA_FREIGHT')).partner_name, 'Đại lý Thử P');
  } finally {
    await prisma.sourceReceipt.update({ where: { id: 'r1' }, data: { partnerName: 'P' } });
  }
});
