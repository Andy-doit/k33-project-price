// Cổng khách và hộp yêu cầu báo giá: khách gửi yêu cầu, Sales của khách đó báo giá bằng phiếu,
// khách chỉ xem được phiếu đã gắn vào yêu cầu của mình. App thật, SQLite tạm.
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
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-req-'));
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

async function login(username) {
  const res = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: PASSWORD }) });
  assert.equal(res.status, 200, username);
  cookies[username] = res.headers.get('set-cookie').split(';')[0];
}

let customerId, requestId, quoteCode;
const sale1Id = async () => (await prisma.user.findUnique({ where: { username: 'sale1' } })).id;

test('Quản trị tạo tài khoản khách phải chọn khách; khách đăng nhập thấy cổng của mình, không vào được màn nội bộ', async () => {
  const c = await call('quantri', 'POST', '/api/v1/customers', { name: 'Công ty Thử Cổng', sales_user_id: await sale1Id() });
  assert.equal(c.status, 201, c.text);
  customerId = c.body.id;
  assert.equal((await call('quantri', 'PUT', '/api/v1/pricing-policies', { markup_percent: 20 })).status, 200);

  const noCustomer = await call('quantri', 'POST', '/api/v1/users', { username: 'khach0', password: PASSWORD, role: 'CUSTOMER' });
  assert.equal(noCustomer.status, 400);
  const made = await call('quantri', 'POST', '/api/v1/users', { username: 'khach1', password: PASSWORD, role: 'CUSTOMER', customer_id: customerId });
  assert.equal(made.status, 201, made.text);
  await login('khach1');

  const me = await call('khach1', 'GET', '/api/v1/auth/me');
  assert.equal(me.body.user.customer_id, customerId);
  const summary = await call('khach1', 'GET', '/api/v1/portal/summary');
  assert.equal(summary.status, 200, summary.text);
  assert.equal(summary.body.customer.name, 'Công ty Thử Cổng');
  assert.equal(summary.body.sales_name, 'sale1');
  assert.deepEqual(summary.body.requests, []);

  for (const url of ['/api/v1/quotes/snapshots', '/api/v1/customers', '/api/v1/quote-requests', '/api/v1/notifications']) {
    assert.equal((await call('khach1', 'GET', url)).status, 403, url);
  }
  assert.equal((await call('sale1', 'GET', '/api/v1/portal/summary')).status, 403);
});

test('khách gửi yêu cầu; chỉ Sales phụ trách thấy trong hộp và trên chuông', async () => {
  assert.equal((await call('khach1', 'POST', '/api/v1/portal/requests', { country: ' ', weight_kg: 5 })).status, 400);
  const sent = await call('khach1', 'POST', '/api/v1/portal/requests', { country: 'Mỹ', weight_kg: 5, length_cm: 30, width_cm: 20, height_cm: 10, goods: 'Quần áo', note: 'Cần gấp' });
  assert.equal(sent.status, 201, sent.text);
  assert.match(sent.body.code, /^YC\d{6}-[0-9A-F]{6}$/);
  requestId = sent.body.id;

  const inbox = await call('sale1', 'GET', '/api/v1/quote-requests?status=OPEN');
  assert.deepEqual(inbox.body.map((r) => `${r.code}|${r.customer_name}|${r.country}|${r.weight_kg}|${r.created_by}`), [`${sent.body.code}|Công ty Thử Cổng|Mỹ|5|khach1`]);
  assert.deepEqual((await call('sale2', 'GET', '/api/v1/quote-requests')).body, [], 'Sales khác không thấy');
  assert.equal((await call('ops1', 'GET', '/api/v1/quote-requests')).body.length, 1);

  const bell = await call('sale1', 'GET', '/api/v1/notifications');
  assert.ok(bell.body.some((n) => n.nav === 'requests' && n.title === '1 yêu cầu báo giá của khách đang chờ'), bell.text);
  assert.ok(!(await call('sale2', 'GET', '/api/v1/notifications')).body.some((n) => n.nav === 'requests'));

  // Ghi cả lần gửi thiếu nước nhận (400) lẫn lần gửi được
  const logs = await prisma.auditLog.findMany({ where: { action: 'Khách gửi yêu cầu báo giá' } });
  assert.deepEqual(logs.map((l) => `${l.username}|${l.status}`).sort(), ['khach1|201', 'khach1|400']);
});

test('Sales lưu phiếu cho yêu cầu: phải đúng khách; lưu xong yêu cầu thành "đã báo giá" và khách xem được phiếu', async () => {
  const cmp = await call('sale1', 'POST', '/api/v1/quotes/compare', { region: 'USA', weight_kg: 5, customer_id: customerId });
  assert.equal(cmp.status, 201, cmp.text);
  const ref = cmp.body.options[0].option_ref;

  const wrong = await call('sale1', 'POST', '/api/v1/quotes/simulate', { option_ref: ref, weight_kg: 5, request_id: requestId });
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.message, /đúng khách/);
  assert.equal((await call('sale2', 'POST', '/api/v1/quotes/simulate', { service_code: 'ZETA_AIR_US', region: 'USA', weight_kg: 5, request_id: requestId })).status, 404);

  const saved = await call('sale1', 'POST', '/api/v1/quotes/simulate', { option_ref: ref, weight_kg: 5, customer_id: customerId, request_id: requestId, country: 'Mỹ', length_cm: 30, width_cm: 20, height_cm: 10 });
  assert.equal(saved.status, 201, saved.text);
  quoteCode = saved.body.snapshot_code;

  const summary = await call('khach1', 'GET', '/api/v1/portal/summary');
  assert.equal(summary.body.requests[0].status, 'QUOTED');
  assert.equal(summary.body.requests[0].snapshot_code, quoteCode);
  assert.equal(summary.body.requests[0].handled_by, null, 'khách không thấy tài khoản nội bộ');

  const view = await call('khach1', 'GET', `/api/v1/portal/quotes/${quoteCode}`);
  assert.equal(view.status, 200, view.text);
  assert.equal(view.body.customer_name, 'Công ty Thử Cổng');
  assert.equal(view.body.link_expires_at, null);
  assert.ok(!/ZETA|1234567|level1|level2|markup|partner|service_code|breakdown/i.test(view.text), view.text);

  // Phiếu không gắn vào yêu cầu của khách này thì không xem được
  const other = await call('quantri', 'POST', '/api/v1/quotes/simulate', { service_code: 'ZETA_AIR_US', region: 'USA', weight_kg: 7, customer_id: customerId });
  assert.equal((await call('khach1', 'GET', `/api/v1/portal/quotes/${other.body.snapshot_code}`)).status, 404);
});

test('N47: yêu cầu bị đóng đúng lúc Sales đang tính giá: lưu phiếu xong yêu cầu vẫn đóng, khách không xem được phiếu', async () => {
  const sent = await call('khach1', 'POST', '/api/v1/portal/requests', { country: 'Mỹ', weight_kg: 4 });
  assert.equal(sent.status, 201, sent.text);
  const { QuoteRequestService } = dist('modules/quote/quote-request.service');
  const requests = app.get(QuoteRequestService);
  const real = requests.assertQuotable;
  // Giả lập Ops bấm đóng ngay sau khi Sales qua bước kiểm yêu cầu còn mở
  requests.assertQuotable = async function (...args) {
    const row = await real.apply(this, args);
    await prisma.quoteRequest.update({ where: { id: sent.body.id }, data: { status: 'CLOSED', closeReason: 'TEST đóng giữa chừng' } });
    return row;
  };
  try {
    const cmp = await call('sale1', 'POST', '/api/v1/quotes/compare', { region: 'USA', weight_kg: 4, customer_id: customerId });
    const saved = await call('sale1', 'POST', '/api/v1/quotes/simulate', { option_ref: cmp.body.options[0].option_ref, weight_kg: 4, customer_id: customerId, request_id: sent.body.id, country: 'Mỹ', length_cm: 30, width_cm: 20, height_cm: 10 });
    assert.equal(saved.status, 201, saved.text);
    const row = await prisma.quoteRequest.findUnique({ where: { id: sent.body.id } });
    assert.equal(row.status, 'CLOSED');
    assert.equal(row.closeReason, 'TEST đóng giữa chừng');
    assert.equal((await call('khach1', 'GET', `/api/v1/portal/quotes/${saved.body.snapshot_code}`)).status, 404);
  } finally {
    requests.assertQuotable = real;
  }
});

test('đóng yêu cầu phải ghi lý do; đóng rồi không báo giá vào nữa; khách bị khóa thì không gửi yêu cầu mới', async () => {
  const sent = await call('khach1', 'POST', '/api/v1/portal/requests', { country: 'Úc', weight_kg: 2 });
  assert.equal((await call('sale1', 'POST', `/api/v1/quote-requests/${sent.body.id}/close`, { reason: '  ' })).status, 400);
  assert.equal((await call('sale2', 'POST', `/api/v1/quote-requests/${sent.body.id}/close`, { reason: 'x' })).status, 404);
  const closed = await call('sale1', 'POST', `/api/v1/quote-requests/${sent.body.id}/close`, { reason: 'Chưa có tuyến đi Úc' });
  assert.equal(closed.status, 200, closed.text);
  assert.equal(closed.body.status, 'CLOSED');
  const again = await call('quantri', 'POST', '/api/v1/quotes/simulate', { service_code: 'ZETA_AIR_US', region: 'USA', weight_kg: 2, customer_id: customerId, request_id: sent.body.id });
  assert.equal(again.status, 400);
  assert.match(again.body.message, /đã đóng/);
  const summary = await call('khach1', 'GET', '/api/v1/portal/summary');
  assert.equal(summary.body.requests.find((r) => r.id === sent.body.id).close_reason, 'Chưa có tuyến đi Úc');

  // Hai người bấm đóng cùng lúc: chỉ một lần được ghi, lý do lưu là của người thắng
  const race = await call('khach1', 'POST', '/api/v1/portal/requests', { country: 'Úc', weight_kg: 3 });
  const both = await Promise.all([
    call('sale1', 'POST', `/api/v1/quote-requests/${race.body.id}/close`, { reason: 'Lý do A' }),
    call('quantri', 'POST', `/api/v1/quote-requests/${race.body.id}/close`, { reason: 'Lý do B' }),
  ]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 400]);
  const winner = both.find((r) => r.status === 200).body.close_reason;
  const after = await call('khach1', 'GET', '/api/v1/portal/summary');
  assert.equal(after.body.requests.find((r) => r.id === race.body.id).close_reason, winner);

  await call('quantri', 'PATCH', `/api/v1/customers/${customerId}`, { active: false });
  const locked = await call('khach1', 'POST', '/api/v1/portal/requests', { country: 'Mỹ', weight_kg: 1 });
  assert.equal(locked.status, 400);
  assert.match(locked.body.message, /tạm khóa/);
});
