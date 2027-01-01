// Link xem phiếu cho khách: chỉ người xem được phiếu mới tạo được link; khách mở không cần đăng nhập,
// chỉ thấy phần phiếu gửi khách; link hết hạn/thu hồi thì không mở nữa. App thật, SQLite tạm.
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
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-share-'));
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

const pub = async (token) => {
  const res = await fetch(`${base}/api/v1/public/quotes/${token}`);
  const text = await res.text();
  return { status: res.status, text, body: text ? JSON.parse(text) : null };
};

let code;
test('người xem được phiếu tạo link, Sales khác thì không; khách mở không cần đăng nhập và không thấy giá vốn hay nhà cung cấp', async () => {
  const made = await call('quantri', 'POST', '/api/v1/quotes/simulate', { service_code: 'ZETA_AIR_US', region: 'USA', weight_kg: 5, markup_percent: 20 });
  assert.equal(made.status, 201, made.text);
  code = made.body.snapshot_code;
  // sale1 không lập phiếu này và không phụ trách khách nào: không tạo được link (404 như không có)
  assert.equal((await call('sale1', 'POST', `/api/v1/quotes/snapshots/${code}/shares`)).status, 404);

  const share = await call('quantri', 'POST', `/api/v1/quotes/snapshots/${code}/shares`);
  assert.equal(share.status, 201, share.text);
  assert.match(share.body.token, /^[A-Za-z0-9_-]{32}$/);
  const expires = Date.parse(share.body.expires_at);
  assert.ok(expires > Date.now() && expires <= Date.now() + 30 * 86_400_000 + 1000);

  const row = await prisma.quoteShare.findUnique({ where: { id: share.body.id } });
  assert.notEqual(row.tokenHash, share.body.token, 'DB chỉ lưu mã băm');

  const seen = await pub(share.body.token);
  assert.equal(seen.status, 200, seen.text);
  assert.equal(seen.body.snapshot_code, code);
  const stored = await prisma.quoteSnapshot.findUnique({ where: { snapshotCode: code } });
  assert.equal(seen.body.total, stored.level3Final);
  assert.ok(Math.abs(seen.body.total - BASE_RATE * 1.2) < 1);
  assert.equal(seen.body.document.company_name, 'K33 Express & Logistics');
  assert.ok(seen.body.customer_view);
  assert.ok(!/ZETA|1234567|level1|level2|markup|partner|service_code|breakdown/i.test(seen.text), seen.text);

  const listed = await call('quantri', 'GET', `/api/v1/quotes/snapshots/${code}/shares`);
  assert.equal(listed.body.length, 1);
  assert.equal(listed.body[0].view_count, 1);
  assert.equal('token' in listed.body[0], false, 'danh sách không trả lại token');

  const logs = await prisma.auditLog.findMany({ where: { action: 'Tạo link gửi khách' } });
  // Ghi cả lần sale1 bị từ chối (404) lẫn lần tạo được
  assert.deepEqual(logs.map((l) => `${l.username}|${l.status}`).sort(), ['quantri|201', 'sale1|404']);
  assert.ok(logs.every((l) => l.target === code || l.target?.includes(code)), JSON.stringify(logs));
  assert.ok(!JSON.stringify(logs).includes(share.body.token), 'nhật ký không ghi token');
});

test('F297: file ghi giá đã gồm VAT, bỏ tick "Xuất hóa đơn VAT" thì link khách vẫn ghi đã gồm VAT', async () => {
  const made = await call('quantri', 'POST', '/api/v1/quotes/simulate', { service_code: 'ZETA_AIR_US', region: 'USA', weight_kg: 5, markup_percent: 20, require_vat: false });
  assert.equal(made.status, 201, made.text);
  const snap = await call('quantri', 'GET', `/api/v1/quotes/snapshots/${made.body.snapshot_code}`);
  assert.equal(snap.status, 200, snap.text);
  assert.equal(snap.body.customer_view.vat_included, true);
  const share = await call('quantri', 'POST', `/api/v1/quotes/snapshots/${made.body.snapshot_code}/shares`);
  assert.equal(share.status, 201, share.text);
  const seen = await pub(share.body.token);
  assert.equal(seen.status, 200, seen.text);
  assert.equal(seen.body.vat_included, true);
});

test('link sai, hết hạn hoặc thu hồi đều không mở được, cùng một câu', async () => {
  const share = await call('quantri', 'POST', `/api/v1/quotes/snapshots/${code}/shares`);
  const wrong = await pub('A'.repeat(32));
  assert.equal(wrong.status, 404);

  assert.equal((await call('sale1', 'POST', `/api/v1/quotes/shares/${share.body.id}/revoke`)).status, 404, 'người không xem được phiếu không thu hồi được');
  const revoked = await call('quantri', 'POST', `/api/v1/quotes/shares/${share.body.id}/revoke`);
  assert.equal(revoked.status, 201);
  assert.equal(revoked.body.revoked, true);
  const afterRevoke = await pub(share.body.token);
  assert.equal(afterRevoke.status, 404);
  assert.equal(afterRevoke.body.message, wrong.body.message);

  const other = await call('quantri', 'POST', `/api/v1/quotes/snapshots/${code}/shares`);
  await prisma.quoteShare.update({ where: { id: other.body.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const expired = await pub(other.body.token);
  assert.equal(expired.status, 404);
  assert.equal(expired.body.message, wrong.body.message);
});

test('phiếu nháp hoặc bị chặn gửi khách thì không tạo được link', async () => {
  await prisma.quoteSnapshot.update({ where: { snapshotCode: code }, data: { isQuotable: 0 } });
  const blocked = await call('quantri', 'POST', `/api/v1/quotes/snapshots/${code}/shares`);
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.message, /tạm khóa/);
});

test('thu hồi lại một link đã thu hồi: giữ người và giờ thu hồi lần đầu', async () => {
  await prisma.quoteSnapshot.update({ where: { snapshotCode: code }, data: { isQuotable: 1 } });
  const share = await call('quantri', 'POST', `/api/v1/quotes/snapshots/${code}/shares`);
  assert.equal((await call('quantri', 'POST', `/api/v1/quotes/shares/${share.body.id}/revoke`)).status, 201);
  const first = await prisma.quoteShare.findUnique({ where: { id: share.body.id } });
  await new Promise((r) => setTimeout(r, 20));
  const again = await call('quantri', 'POST', `/api/v1/quotes/shares/${share.body.id}/revoke`);
  assert.equal(again.status, 201);
  assert.equal(again.body.revoked, true);
  const after = await prisma.quoteShare.findUnique({ where: { id: share.body.id } });
  assert.equal(after.revokedAt.getTime(), first.revokedAt.getTime());
  assert.equal(after.revokedBy, first.revokedBy);
});

test('N45: phiếu khách ẩn tên phụ phí có tên đại lý kể cả khi viết có dấu hay viết rời; tên phụ phí thường không bị ẩn nhầm', () => {
  const { buildCustomerView } = dist('modules/quote/customer-view');
  const labels = (hiddenNames, names) =>
    buildCustomerView({
      total: 1_000_000,
      hiddenNames,
      serviceTexts: [],
      breakdown: names.map((labelVi, i) => ({ code: `MANDATORY_${i}`, labelVi, amount: 10_000, status: 'CHARGED' })),
    }).lines.slice(1).map((l) => l.label);
  // Đại lý giả: người dùng gõ "Việt Nhật Express" nên mã là VIET_NHAT_EXPRESS
  assert.deepEqual(
    labels(['VIET_NHAT_EXPRESS'], ['Phụ phí Việt Nhật', 'Phí VIỆT-NHẬT Express', 'Phụ thu hàng Việt Nam', 'Phí xuất khẩu', 'Phụ phí Express']),
    ['Phụ phí khác', 'Phụ phí khác', 'Phụ thu hàng Việt Nam', 'Phí xuất khẩu', 'Phụ phí Express'],
  );
  // Tên trong danh mục khác mã: so cả tên, bỏ chữ chung "Công ty TNHH", "Logistics"
  assert.deepEqual(
    labels(['ACME', 'Công ty TNHH Bình Minh Logistics'], ['Phụ phí Bình Minh', 'Phí BINH MINH', 'Phí giao buổi sáng', 'Phụ phí ACME']),
    ['Phụ phí khác', 'Phụ phí khác', 'Phí giao buổi sáng', 'Phụ phí khác'],
  );
});
