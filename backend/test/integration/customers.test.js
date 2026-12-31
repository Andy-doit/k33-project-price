// Khách hàng: Sales chỉ thấy và báo giá cho khách mình phụ trách; mức lời riêng theo khách;
// phiếu báo giá ghi khách + người lập, Sales chỉ xem phiếu của mình/khách mình.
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
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-cust-'));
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

const ASK = { region: 'USA', weight_kg: 5 };
const ids = {};

test('Sales tạo khách thì khách thuộc về mình; Sales khác không thấy, không báo giá được cho khách đó', async () => {
  const a = await call('sale1', 'POST', '/api/v1/customers', { name: 'Công ty An Bình', phone: '0900000001', sales_user_id: 'ai-do-khac' });
  assert.equal(a.status, 201);
  assert.match(a.body.code, /^KH\d{4}$/);
  const me = (await call('quantri', 'GET', '/api/v1/users')).body.find((u) => u.username === 'sale1');
  assert.equal(a.body.sales_user_id, me.id, 'Sales không tự giao khách cho người khác');
  ids.anBinh = a.body.id;

  const b = await call('sale2', 'POST', '/api/v1/customers', { name: 'Shop Bình Minh', code: 'bm01' });
  assert.equal(b.status, 201);
  assert.equal(b.body.code, 'BM01');
  ids.binhMinh = b.body.id;
  assert.equal((await call('sale1', 'POST', '/api/v1/customers', { name: 'Trùng mã', code: 'BM01' })).status, 400);

  assert.deepEqual((await call('sale1', 'GET', '/api/v1/customers')).body.map((c) => c.name), ['Công ty An Bình']);
  assert.equal((await call('ops1', 'GET', '/api/v1/customers')).body.length, 2, 'Ops thấy mọi khách');

  const other = await call('sale1', 'POST', '/api/v1/quotes/compare', { ...ASK, markup_percent: 10, customer_id: ids.binhMinh });
  assert.equal(other.status, 404, 'không dò được khách của người khác');
  assert.equal((await call('sale1', 'PATCH', `/api/v1/customers/${ids.binhMinh}`, { phone: '1' })).status, 404);
});

test('chỉ Quản trị đổi người phụ trách và khóa khách; khách khóa thì không báo giá mới', async () => {
  const users = (await call('quantri', 'GET', '/api/v1/users')).body;
  const sale2 = users.find((u) => u.username === 'sale2');
  const ops = users.find((u) => u.username === 'ops1');
  assert.equal((await call('sale1', 'PATCH', `/api/v1/customers/${ids.anBinh}`, { sales_user_id: sale2.id })).status, 400);
  assert.equal((await call('ops1', 'PATCH', `/api/v1/customers/${ids.anBinh}`, { active: false })).status, 400);
  assert.equal((await call('quantri', 'PATCH', `/api/v1/customers/${ids.anBinh}`, { sales_user_id: ops.id })).status, 400, 'chỉ giao cho tài khoản Sales');
  const ok = await call('sale1', 'PATCH', `/api/v1/customers/${ids.anBinh}`, { contact_name: 'Chị Lan', email: '' });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.contact_name, 'Chị Lan');

  const locked = await call('quantri', 'POST', '/api/v1/customers', { name: 'Khách đã nghỉ' });
  await call('quantri', 'PATCH', `/api/v1/customers/${locked.body.id}`, { active: false });
  const blocked = await call('ops1', 'POST', '/api/v1/quotes/compare', { ...ASK, customer_id: locked.body.id });
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.message, /khóa/);
  assert.equal((await call('ops1', 'GET', '/api/v1/customers')).body.some((c) => c.id === locked.body.id), false);
  assert.equal((await call('ops1', 'GET', '/api/v1/customers?include_inactive=1')).body.some((c) => c.id === locked.body.id), true);
});

test('mức lời riêng theo khách được áp khi báo giá cho khách đó; phiếu ghi khách và người lập', async () => {
  assert.equal((await call('quantri', 'PUT', '/api/v1/pricing-policies', { markup_percent: 20 })).status, 200);
  assert.equal((await call('quantri', 'PUT', '/api/v1/pricing-policies', { customer_id: ids.anBinh, markup_percent: 12 })).status, 200);
  assert.equal((await call('quantri', 'PUT', '/api/v1/pricing-policies', { customer_id: 'khong-co', markup_percent: 12 })).status, 400);

  const cost = (await call('ops1', 'POST', '/api/v1/quotes/compare', { ...ASK, markup_percent: 0 })).body.options[0].level3_final_allin;
  const walkIn = await call('sale1', 'POST', '/api/v1/quotes/compare', ASK);
  assert.equal(walkIn.body.options[0].markup_percent, 20, 'khách lẻ: mức mặc định');
  const forCustomer = await call('sale1', 'POST', '/api/v1/quotes/compare', { ...ASK, customer_id: ids.anBinh });
  assert.equal(forCustomer.body.options[0].markup_percent, 12, 'khách An Bình: mức riêng (thấp hơn mặc định vẫn đúng)');
  assert.equal(forCustomer.body.options[0].sell_price, Math.round(cost * 1.12));

  const saved = await call('sale1', 'POST', '/api/v1/quotes/simulate', { option_ref: forCustomer.body.options[0].option_ref, weight_kg: 5, customer_id: ids.anBinh });
  assert.equal(saved.status, 201);
  ids.snap = saved.body.snapshot_code;
  // sale2 được xem giá vốn nên gửi mã dịch vụ như Ops
  const walkInSaved = await call('sale2', 'POST', '/api/v1/quotes/simulate', { service_code: 'ZETA_AIR_US', region: 'USA', weight_kg: 5 });
  assert.equal(walkInSaved.status, 201, walkInSaved.text);
  ids.snap2 = walkInSaved.body.snapshot_code;

  const detail = await call('sale1', 'GET', `/api/v1/quotes/snapshots/${ids.snap}`);
  assert.equal(detail.body.customer_name, 'Công ty An Bình');
  assert.equal(detail.body.created_by, 'sale1');
  assert.equal(detail.body.level3_final, Math.round(cost * 1.12));
});

test('F238: danh sách mức lời: Sales chỉ thấy mức chung và mức của khách mình; Ops thấy hết', async () => {
  const of = async (who) => (await call(who, 'GET', '/api/v1/pricing-policies')).body.map((p) => p.customer_id ?? 'chung').sort();
  assert.deepEqual(await of('sale1'), [ids.anBinh, 'chung'].sort());
  assert.deepEqual(await of('sale2'), ['chung'], 'mức riêng của khách sale1 không gửi cho sale2');
  assert.deepEqual(await of('ops1'), [ids.anBinh, 'chung'].sort());
});

test('Sales chỉ xem phiếu mình lập hoặc của khách mình; Quản trị lọc được theo khách', async () => {
  const mine = (await call('sale1', 'GET', '/api/v1/quotes/snapshots')).body.map((s) => s.snapshot_code);
  assert.deepEqual(mine, [ids.snap]);
  assert.equal((await call('sale1', 'GET', `/api/v1/quotes/snapshots/${ids.snap2}`)).status, 404);
  const all = (await call('quantri', 'GET', '/api/v1/quotes/snapshots')).body.map((s) => s.snapshot_code).sort();
  assert.deepEqual(all, [ids.snap, ids.snap2].sort());
  const byCustomer = (await call('quantri', 'GET', `/api/v1/quotes/snapshots?customer_id=${ids.anBinh}`)).body.map((s) => s.snapshot_code);
  assert.deepEqual(byCustomer, [ids.snap]);
  assert.deepEqual((await call('quantri', 'GET', '/api/v1/quotes/snapshots?search=An%20B%C3%ACnh')).body.map((s) => s.snapshot_code), [ids.snap]);
  // Người không xem giá vốn không tìm được theo mã nhà cung cấp
  assert.deepEqual((await call('sale1', 'GET', `/api/v1/quotes/snapshots?search=${PARTNER}`)).body, []);
  assert.equal((await call('quantri', 'GET', `/api/v1/quotes/snapshots?search=${PARTNER}`)).body.length, 2);

  // Khách chuyển sang Sales khác thì người mới thấy phiếu của khách đó
  const sale2 = (await call('quantri', 'GET', '/api/v1/users')).body.find((u) => u.username === 'sale2');
  await call('quantri', 'PATCH', `/api/v1/customers/${ids.anBinh}`, { sales_user_id: sale2.id });
  assert.deepEqual((await call('sale2', 'GET', '/api/v1/quotes/snapshots')).body.map((s) => s.snapshot_code).sort(), [ids.snap, ids.snap2].sort());
});

test('B3: chỉ Quản trị và Ops gửi được phí nhập tay; sai dữ liệu thì 400', async () => {
  const fee = { name: 'Phí Trucking', amount: 500000, unit: 'PER_SHIPMENT', markup: 'PASS_THROUGH' };
  for (const who of ['sale1', 'sale2']) {
    const res = await call(who, 'POST', '/api/v1/quotes/compare', { ...ASK, manual_fees: [fee] });
    assert.equal(res.status, 403, `${who} không được nhập phí bằng tay: ${res.text}`);
  }
  const plain = await call('ops1', 'POST', '/api/v1/quotes/compare', { ...ASK, markup_percent: 0 });
  const withFee = await call('ops1', 'POST', '/api/v1/quotes/compare', { ...ASK, markup_percent: 0, manual_fees: [fee] });
  assert.equal(withFee.status, 201);
  const first = plain.body.options.find((o) => o.is_quotable);
  const same = withFee.body.options.find((o) => o.service_code === first.service_code);
  assert(same.sell_price >= first.sell_price + 500000, 'phí chi hộ cộng nguyên số vào giá bán');
  assert.equal((await call('quantri', 'POST', '/api/v1/quotes/compare', { ...ASK, manual_fees: [fee] })).status, 201);

  const bad = [
    Array.from({ length: 11 }, () => fee),
    [{ ...fee, amount: 0 }],
    [{ ...fee, name: '' }],
    [{ ...fee, name: '   ' }],
    [{ ...fee, unit: 'PER_ITEM' }],
    [{ ...fee, markup: 'MAYBE' }],
    [{ ...fee, name: 'x'.repeat(81) }],
  ];
  for (const manual_fees of bad) {
    assert.equal((await call('ops1', 'POST', '/api/v1/quotes/compare', { ...ASK, manual_fees })).status, 400, JSON.stringify(manual_fees).slice(0, 60));
  }
});

test('B2: phí nhập tay có ô "Nguồn / ghi chú": ghi ở dòng chi tiết nội bộ, không lên phiếu khách, không tới Sales', async () => {
  const fee = { name: 'Phí Trucking', amount: 500000, unit: 'PER_SHIPMENT', markup: 'PASS_THROUGH' };
  const saved = await call('ops1', 'POST', '/api/v1/quotes/simulate', {
    service_code: 'ZETA_AIR_US', region: 'USA', weight_kg: 5,
    manual_fees: [{ ...fee, note: '  Đại lý báo   qua Zalo 31/12 ' }, { ...fee, name: 'Phí Fumi', note: '   ' }],
  });
  assert.equal(saved.status, 201, saved.text);
  const lines = saved.body.breakdown.filter((b) => b.code.startsWith('MANUAL_FEE_'));
  assert.equal(lines.length, 2);
  assert.match(lines[0].notes, /· Nguồn\/ghi chú: Đại lý báo qua Zalo 31\/12$/);
  assert.doesNotMatch(lines[1].notes, /Nguồn\/ghi chú/, 'ghi chú chỉ có dấu cách thì không ghi gì');

  const snap = await call('ops1', 'GET', `/api/v1/quotes/snapshots/${saved.body.snapshot_code}`);
  assert.equal(snap.status, 200, snap.text);
  assert.doesNotMatch(JSON.stringify(snap.body.customer_view), /Zalo/, 'phiếu khách không có ghi chú nội bộ');
  // Sales không được xem giá vốn: bản lưu chỉ giữ trường cho phép, không có danh sách phí nhập tay
  const { salesSnapshot } = dist('modules/quote/sales-view');
  assert.doesNotMatch(JSON.stringify(salesSnapshot(snap.body, (t) => t)), /Zalo/);

  const tooLong = await call('ops1', 'POST', '/api/v1/quotes/compare', { ...ASK, manual_fees: [{ ...fee, note: 'x'.repeat(121) }] });
  assert.equal(tooLong.status, 400, 'ghi chú tối đa 120 ký tự');
  const notText = await call('ops1', 'POST', '/api/v1/quotes/compare', { ...ASK, manual_fees: [{ ...fee, note: 5 }] });
  assert.equal(notText.status, 400);
});
