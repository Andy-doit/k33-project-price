// Thông báo trong app (bảng giá hết hạn, file chờ duyệt) và thông tin công ty trên phiếu báo giá.
// App thật (AppModule), SQLite tạm, không gọi mạng ngoài.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
require('tsconfig-paths').register({ baseUrl: path.join(root, 'dist'), paths: {
  '@domain/*': ['domain/*'], '@modules/*': ['modules/*'], '@infrastructure/*': ['infrastructure/*'], '@common/*': ['common/*'],
} });
require('reflect-metadata');
const dist = (p) => require(path.join(root, 'dist', p));

const PASSWORD = 'mat-khau-thu-1';
const PARTNER = 'ZETA_CARGO';
const PARTNER_NAME = 'ZETA CARGO LOGISTICS';
const BASE_RATE = 1234567;
let temp, prisma, app, base;
const cookies = {};

before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-notice-'));
  process.env.K33_STORAGE_DIR = path.join(temp, 'raw');
  process.env.AI_ENABLED = 'off';
  process.env.AI_PROBE_ON_BOOT = 'off';
  process.env.K33_CPU_WORKER = 'off';
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });

  const { PrismaService } = dist('infrastructure/prisma/prisma.service');
  const { AppModule } = dist('app.module');
  const { AuthService } = dist('modules/auth/auth.service');
  const { Test } = require('@nestjs/testing');
  const { ValidationPipe } = require('@nestjs/common');
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').replace(/\\/g, '/')}` } } });
  await prisma.$connect();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(PrismaService).useValue(prisma).compile();
  app = moduleRef.createNestApplication({ logger: false });
  app.use(require('express').json());
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  await prisma.sourceReceipt.create({ data: { id: 'r1', receiptCode: 'R1', partnerId: PARTNER, partnerName: PARTNER_NAME, channel: 'UPLOAD', receivedAt: 'x', sourceFilename: 'zeta.xlsx', fileSha256: 's', fileSizeBytes: 1, intakeStatus: 'RECEIVED' } });
  await prisma.candidateBatch.create({ data: { id: 'b1', receiptId: 'r1', batchCode: 'B1', batchStatus: 'ACTIVE', parserVersion: 'v1' } });
  await prisma.candidateItem.create({ data: {
    id: 'i1', batchId: 'b1', rowSequence: 1, partnerId: PARTNER, serviceCode: 'ZETA_AIR_US', serviceName: 'ZETA AIR US 3-5 ngày', serviceType: 'STANDARD',
    regionCode: 'USA', destZone: 'CALIFORNIA', weightFrom: 0, weightTo: 9999, rateUnit: 'PER_SHIPMENT', baseRate: BASE_RATE, currency: 'VND',
    vatStatus: 'INCLUDED', fuelStatus: 'INCLUDED', sourceSheetIndex: 0, sourceSheetName: 'ZETA AIR', sourceCellAddress: 'C27', sourceRowIndex: 27, sourceColIndex: 3,
  } });

  const auth = app.get(AuthService);
  for (const [username, role, canSeeCost] of [['quantri', 'ADMIN'], ['ops1', 'OPS'], ['sale1', 'SALES'], ['sale2', 'SALES', true]]) {
    await auth.createUser({ username, role, password: PASSWORD, canSeeCost });
    const res = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: PASSWORD }) });
    cookies[username] = res.headers.get('set-cookie').split(';')[0];
  }
});
after(async () => {
  if (app) await app.close();
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

async function call(who, method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookies[who] },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, body: text ? JSON.parse(text) : null };
}

const vnDay = (offset) => {
  const d = new Date(Date.now() + 7 * 3600_000);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

test('thông báo: Ops thấy bảng hết hạn/sắp hết hạn có tên và file chờ duyệt còn câu phải trả lời; Sales chỉ thấy số bảng', async () => {
  await prisma.candidateBatch.update({ where: { id: 'b1' }, data: { effectiveTo: vnDay(-1) } });
  await prisma.sourceReceipt.create({ data: { id: 'r2', receiptCode: 'R2', partnerId: 'OMEGA', partnerName: 'OMEGA EXPRESS', channel: 'UPLOAD', receivedAt: 'x', sourceFilename: 'omega.xlsx', fileSha256: 's2', fileSizeBytes: 1, intakeStatus: 'RECEIVED' } });
  await prisma.candidateBatch.create({ data: { id: 'b2', receiptId: 'r2', batchCode: 'B2', batchStatus: 'ACTIVE', parserVersion: 'v1', effectiveTo: vnDay(3) } });
  await prisma.candidateBatch.create({ data: { id: 'b3', receiptId: 'r2', batchCode: 'B3', batchStatus: 'ACTIVE', parserVersion: 'v1', effectiveTo: vnDay(30) } });
  await prisma.candidateBatch.create({ data: { id: 'b4', receiptId: 'r2', batchCode: 'B4', batchStatus: 'PENDING_REVIEW', parserVersion: 'v1' } });
  for (const [id, severity, status] of [['q1', 'BLOCKER', 'OPEN'], ['q2', 'BLOCKER', 'OPEN'], ['q3', 'BLOCKER', 'ANSWERED'], ['q4', 'INFO', 'OPEN']]) {
    await prisma.clarificationQuestion.create({ data: { id, batchId: 'b4', questionKey: `K_${id}`, category: 'X', severity, status, questionVi: '?', suggestedOptionsJson: '[]', createdAt: 'x' } });
  }

  const ops = await call('ops1', 'GET', '/api/v1/notifications');
  assert.equal(ops.status, 200);
  const titles = ops.body.map((n) => `${n.level}|${n.title}|${n.nav}|${n.batch_id}`);
  assert.ok(titles.some((t) => t.startsWith(`danger|Bảng giá ${PARTNER_NAME} đã hết hạn`) && t.endsWith('|assistant|b1')), titles.join('\n'));
  assert.ok(titles.some((t) => t.startsWith('warn|Bảng giá OMEGA EXPRESS hết hạn sau 3 ngày') && t.endsWith('|b2')), titles.join('\n'));
  assert.ok(!titles.some((t) => t.endsWith('|b3')), 'bảng còn 30 ngày không báo');
  assert.ok(titles.includes('warn|File omega.xlsx còn 2 câu phải trả lời|assistant|b4'), titles.join('\n'));

  const sale = await call('sale1', 'GET', '/api/v1/notifications');
  assert.equal(sale.status, 200);
  assert.deepEqual(sale.body.map((n) => `${n.level}|${n.title}|${n.nav}|${n.batch_id}`), [
    'danger|1 bảng giá đã hết hạn|compare|null',
    'warn|1 bảng giá hết hạn trong 7 ngày tới|compare|null',
  ]);
  assert.ok(!/ZETA|OMEGA|xlsx/i.test(sale.text), 'Sales không thấy tên nhà cung cấp hay tên file');

  // Sales được xem giá vốn thấy tên bảng, nhưng không thấy file chờ duyệt (không phải việc của Sales)
  const sale2 = await call('sale2', 'GET', '/api/v1/notifications');
  assert.ok(sale2.body.some((n) => n.title.includes(PARTNER_NAME) && n.nav === 'rates'));
  assert.ok(!sale2.body.some((n) => n.batch_id === 'b4'));

  // Trả lời hết câu bắt buộc thì đổi thành "chờ duyệt"
  await prisma.clarificationQuestion.updateMany({ where: { batchId: 'b4' }, data: { status: 'ANSWERED' } });
  const after = await call('ops1', 'GET', '/api/v1/notifications');
  assert.ok(after.body.some((n) => n.level === 'info' && n.title === 'File omega.xlsx đã trả lời đủ, chờ duyệt'));
});

test('F254: bảng sắp hết hạn đã có bảng hẹn ngày nối tiếp (cùng đại lý, ngày sau hết hạn): Ops thấy "đã có bảng thay", Sales không bị nhắc', async () => {
  // b2 (OMEGA) hết hạn sau 3 ngày; hẹn bảng mới của OMEGA từ ngày thứ 4
  await prisma.sourceReceipt.create({ data: { id: 'r-next', receiptCode: 'R-NEXT', partnerId: 'OMEGA', partnerName: 'OMEGA EXPRESS', channel: 'UPLOAD', receivedAt: 'x', sourceFilename: 'omega-2027.xlsx', fileSha256: 's-next', fileSizeBytes: 1, intakeStatus: 'RECEIVED' } });
  await prisma.candidateBatch.create({ data: { id: 'b-next', receiptId: 'r-next', batchCode: 'B-NEXT', batchStatus: 'SCHEDULED', parserVersion: 'v1', effectiveFrom: vnDay(4) } });
  // "Cùng dịch vụ" = trùng sheet giá (sameService), như lúc áp dụng thay bảng
  const row = (id, batchId, sheet) => prisma.candidateItem.create({ data: {
    id, batchId, rowSequence: 1, partnerId: 'OMEGA', serviceCode: `S_${id}`, serviceName: 'OMEGA', serviceType: 'STANDARD',
    regionCode: 'USA', destZone: 'Z1', weightFrom: 0, weightTo: 30, rateUnit: 'PER_KG', baseRate: 1000, currency: 'VND',
    vatStatus: 'INCLUDED', fuelStatus: 'INCLUDED', sourceSheetIndex: 0, sourceSheetName: sheet, sourceCellAddress: 'B2', sourceRowIndex: 2, sourceColIndex: 2,
  } });
  await row('i-b2', 'b2', 'OMEGA AIR');
  await row('i-next', 'b-next', 'OMEGA AIR');
  try {
    const ops = await call('ops1', 'GET', '/api/v1/notifications');
    const b2 = ops.body.filter((n) => n.batch_id === 'b2');
    assert.equal(b2.length, 1, JSON.stringify(b2));
    assert.equal(b2[0].level, 'info');
    assert.match(b2[0].title, /^Bảng giá OMEGA EXPRESS hết hạn sau 3 ngày \(.+\), đã có bảng thay từ /);
    assert.match(b2[0].detail, /omega-2027\.xlsx/);
    assert.ok(!/tạm khóa/.test(b2[0].detail));

    const sale = await call('sale1', 'GET', '/api/v1/notifications');
    assert.ok(!sale.body.some((n) => /hết hạn trong 7 ngày/.test(n.title)), JSON.stringify(sale.body));
    assert.ok(sale.body.some((n) => n.title === '1 bảng giá đã hết hạn'), 'bảng đã hết hạn vẫn báo');

    // F268: bảng hẹn ngày khác dịch vụ (sheet khác) không phải bảng thay: vẫn nhắc xin bảng mới
    await prisma.candidateItem.update({ where: { id: 'i-next' }, data: { sourceSheetName: 'OMEGA SEA' } });
    const other = await call('ops1', 'GET', '/api/v1/notifications');
    assert.ok(other.body.some((n) => n.batch_id === 'b2' && n.level === 'warn' && /Nên xin bảng giá mới/.test(n.detail)), JSON.stringify(other.body));
    await prisma.candidateItem.update({ where: { id: 'i-next' }, data: { sourceSheetName: 'OMEGA AIR' } });

    // Bảng hẹn chỉ thay một phần (bảng cũ còn sheet OMEGA SEA mà bảng hẹn không có): sheet đó vẫn hết giá, vẫn nhắc xin bảng mới
    await row('i-b2-sea', 'b2', 'OMEGA SEA');
    const partial = await call('ops1', 'GET', '/api/v1/notifications');
    assert.ok(partial.body.some((n) => n.batch_id === 'b2' && n.level === 'warn' && /Nên xin bảng giá mới/.test(n.detail)), JSON.stringify(partial.body));
    const salePartial = await call('sale1', 'GET', '/api/v1/notifications');
    assert.ok(salePartial.body.some((n) => /hết hạn trong 7 ngày/.test(n.title)), 'Sales vẫn được nhắc');
    await prisma.candidateItem.delete({ where: { id: 'i-b2-sea' } });

    // Bảng hẹn lệch ngày (có khoảng trống) thì vẫn nhắc như cũ
    await prisma.candidateBatch.update({ where: { id: 'b-next' }, data: { effectiveFrom: vnDay(6) } });
    const gap = await call('ops1', 'GET', '/api/v1/notifications');
    assert.ok(gap.body.some((n) => n.batch_id === 'b2' && n.level === 'warn' && /Nên xin bảng giá mới/.test(n.detail)));
  } finally {
    await prisma.candidateItem.deleteMany({ where: { id: { in: ['i-b2', 'i-next', 'i-b2-sea'] } } });
    await prisma.candidateBatch.delete({ where: { id: 'b-next' } });
    await prisma.sourceReceipt.delete({ where: { id: 'r-next' } });
  }
});

test('F241: bảng đang dùng có giá cộng VAT 8%: báo trước 14 ngày cho Quản trị/Ops, sau ngày hết mức giảm thì báo đang khóa; Sales không nhận', async () => {
  const { NotificationService } = dist('modules/notification/notification.service');
  const notifications = app.get(NotificationService);
  await prisma.sourceReceipt.create({ data: { id: 'r8', receiptCode: 'R8', partnerId: 'VATTEST', partnerName: 'VAT TEST CARGO', channel: 'UPLOAD', receivedAt: 'x', sourceFilename: 'vat.xlsx', fileSha256: 's8', fileSizeBytes: 1, intakeStatus: 'RECEIVED' } });
  const item = (id, batchId) => prisma.candidateItem.create({ data: {
    id, batchId, rowSequence: 1, partnerId: 'VATTEST', serviceCode: `VAT_${id}`, serviceName: 'VAT TEST', serviceType: 'STANDARD',
    regionCode: 'USA', destZone: 'Z1', weightFrom: 0, weightTo: 30, rateUnit: 'PER_KG', baseRate: 1000, currency: 'VND',
    vatStatus: 'EXCL', vatRatePercent: 8, fuelStatus: 'INCLUDED', sourceSheetIndex: 0, sourceSheetName: 'VAT', sourceCellAddress: 'B2', sourceRowIndex: 2, sourceColIndex: 2,
  } });
  await prisma.candidateBatch.create({ data: { id: 'b8', receiptId: 'r8', batchCode: 'B8', batchStatus: 'ACTIVE', parserVersion: 'v1' } });
  await item('i8', 'b8');
  // Bảng hết hạn trước ngày hết mức giảm: không liên quan
  await prisma.candidateBatch.create({ data: { id: 'b9', receiptId: 'r8', batchCode: 'B9', batchStatus: 'ACTIVE', parserVersion: 'v1', effectiveTo: '2026-12-31' } });
  await item('i9', 'b9');
  const ops = { id: 'x', username: 'ops-test', role: 'OPS', canSeeCost: true };
  const vat = async (who, today) => (await notifications.forUser(who, today)).filter((n) => n.id.startsWith('vat8:'));

  assert.deepEqual(await vat(ops, '2026-12-10'), [], 'còn hơn 14 ngày: chưa báo');
  const soon = await vat(ops, '2026-12-27');
  assert.equal(soon.length, 1);
  assert.equal(soon[0].level, 'warn');
  assert.equal(soon[0].title, '1 bảng giá cộng VAT 8% sẽ tạm khóa báo giá từ 01/01/2027');
  assert.match(soon[0].detail, /VAT TEST CARGO/);
  assert.match(soon[0].detail, /ngày hiệu lực 01\/01\/2027/);
  assert.equal(soon[0].batch_id, 'b8');
  const locked = await vat(ops, '2027-01-02');
  assert.equal(locked[0].level, 'danger');
  assert.equal(locked[0].title, '1 bảng giá đang tạm khóa vì VAT 8% đã hết hạn');
  assert.match(locked[0].detail, /nút "Đổi VAT cả sheet"\) rồi duyệt với ngày hiệu lực 01\/01\/2027/);
  assert.deepEqual(await vat({ ...ops, role: 'SALES' }, '2026-12-27'), [], 'Sales không nhận (không sửa được giá)');
  await prisma.candidateItem.deleteMany({ where: { id: { in: ['i8', 'i9'] } } });
  await prisma.candidateBatch.deleteMany({ where: { id: { in: ['b8', 'b9'] } } });
});

test('thông tin trên phiếu: mặc định chỉ có tên công ty; Quản trị sửa được, người khác chỉ đọc; logo phải là ảnh PNG/JPG/WebP', async () => {
  const first = await call('sale1', 'GET', '/api/v1/settings/quote-document');
  assert.equal(first.status, 200);
  assert.equal(first.body.company_name, 'K33 Express & Logistics');
  assert.equal(first.body.phone, '');
  assert.equal(first.body.terms, '');

  assert.equal((await call('ops1', 'PUT', '/api/v1/settings/quote-document', { phone: '1' })).status, 403);
  assert.equal((await call('sale1', 'PUT', '/api/v1/settings/quote-document', { phone: '1' })).status, 403);

  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  const saved = await call('quantri', 'PUT', '/api/v1/settings/quote-document', {
    address: '  Số thử, Quận thử  ', phone: '0900 000 000', terms: 'Dòng 1\r\nDòng 2', logo_data_url: logo, unknown_field: 'x',
  });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.body.address, 'Số thử, Quận thử');
  assert.equal(saved.body.terms, 'Dòng 1\nDòng 2');
  assert.equal(saved.body.company_name, 'K33 Express & Logistics', 'ô không gửi giữ nguyên');
  assert.equal('unknown_field' in saved.body, false);

  const read = await call('ops1', 'GET', '/api/v1/settings/quote-document');
  assert.equal(read.body.logo_data_url, logo);

  const svg = await call('quantri', 'PUT', '/api/v1/settings/quote-document', { logo_data_url: 'data:image/svg+xml;base64,PHN2Zz4=' });
  assert.equal(svg.status, 400);
  assert.equal((await call('quantri', 'PUT', '/api/v1/settings/quote-document', { company_name: '   ' })).status, 400);

  const logs = await prisma.auditLog.findMany({ where: { action: 'Sửa thông tin trên phiếu báo giá' } });
  assert.ok(logs.some((l) => l.username === 'quantri' && l.status === 200));
  assert.ok(!logs.some((l) => (l.detail || '').includes('base64')), 'nhật ký không ghi nội dung gửi lên');
});

test('phiếu báo giá ghi tên hiển thị của người lập', async () => {
  await prisma.candidateBatch.update({ where: { id: 'b1' }, data: { effectiveTo: null } });
  await prisma.user.update({ where: { username: 'sale2' }, data: { displayName: 'Nguyễn Thử' } });
  const res = await call('sale2', 'POST', '/api/v1/quotes/simulate', { service_code: 'ZETA_AIR_US', region: 'USA', weight_kg: 5 });
  assert.equal(res.status, 201, res.text);
  const list = await call('sale2', 'GET', '/api/v1/quotes/snapshots');
  const mine = list.body.find((s) => s.snapshot_code === res.body.snapshot_code);
  assert.equal(mine.created_by, 'sale2');
  assert.equal(mine.created_by_name, 'Nguyễn Thử');
  const one = await call('sale2', 'GET', `/api/v1/quotes/snapshots/${res.body.snapshot_code}`);
  assert.equal(one.status, 200, one.text);
  assert.equal(one.body.created_by_name, 'Nguyễn Thử');
});
