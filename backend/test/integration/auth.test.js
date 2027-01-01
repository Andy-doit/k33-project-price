// Đăng nhập và phân quyền trên app thật (AppModule), SQLite tạm, không gọi mạng ngoài.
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

let temp, prisma, app, base, auth;
const PASSWORD = 'mat-khau-thu-1';

before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-auth-'));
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
  auth = app.get(AuthService);
  await prisma.customer.create({ data: { id: 'c-thu', code: 'KHTHU', name: 'Khách thử' } });
  for (const [username, role] of [['quantri', 'ADMIN'], ['ops1', 'OPS'], ['sale1', 'SALES'], ['khach1', 'CUSTOMER']]) {
    await auth.createUser({ username, role, password: PASSWORD, customerId: role === 'CUSTOMER' ? 'c-thu' : undefined });
  }
});
after(async () => {
  if (app) await app.close();
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

async function call(method, url, { cookie, body } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* không phải JSON */ }
  return { status: res.status, body: json, setCookie: res.headers.get('set-cookie') };
}

async function loginAs(username) {
  const res = await call('POST', '/api/v1/auth/login', { body: { username, password: PASSWORD } });
  assert.equal(res.status, 200, `đăng nhập ${username}`);
  return res.setCookie.split(';')[0];
}

/** Mọi đường API của app, đọc từ metadata của Nest */
function allRoutes() {
  const { ModulesContainer, Reflector } = require('@nestjs/core');
  const { PATH_METADATA, METHOD_METADATA } = require('@nestjs/common/constants');
  const { ROLES_KEY, PUBLIC_KEY } = dist('modules/auth/roles');
  const reflector = app.get(Reflector);
  const methods = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'ALL', 'OPTIONS', 'HEAD'];
  const routes = [];
  for (const mod of app.get(ModulesContainer).values()) {
    for (const wrapper of mod.controllers.values()) {
      const cls = wrapper.metatype;
      const prefix = Reflect.getMetadata(PATH_METADATA, cls) || '';
      for (const name of Object.getOwnPropertyNames(cls.prototype)) {
        const handler = cls.prototype[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const sub = Reflect.getMetadata(PATH_METADATA, handler);
        if (sub === undefined) continue;
        routes.push({
          method: methods[Reflect.getMetadata(METHOD_METADATA, handler)],
          path: `/${prefix}/${sub}`.replace(/\/+/g, '/').replace(/\/$/, ''),
          roles: reflector.getAllAndOverride(ROLES_KEY, [handler, cls]),
          isPublic: Boolean(reflector.getAllAndOverride(PUBLIC_KEY, [handler, cls])),
          where: `${cls.name}.${name}`,
        });
      }
    }
  }
  return routes;
}

test('mọi đường API đều khai báo ai được gọi (không đường nào bỏ ngỏ)', () => {
  const routes = allRoutes();
  assert.ok(routes.length > 60, `chỉ thấy ${routes.length} đường`);
  const missing = routes.filter((r) => !r.isPublic && !r.roles).map((r) => r.where);
  assert.deepEqual(missing, []);
  const publicOnes = routes.filter((r) => r.isPublic).map((r) => `${r.method} ${r.path}`).sort();
  assert.deepEqual(publicOnes, [
    'GET /api/v1/auth/me',
    'GET /api/v1/health/liveness',
    'GET /api/v1/health/readiness',
    'GET /api/v1/public/quotes/:token',
    'POST /api/v1/auth/login',
    'POST /api/v1/auth/logout',
  ]);
  // Khách hàng chỉ đổi mật khẩu của mình và dùng cổng khách
  const forCustomer = routes.filter((r) => r.roles?.includes('CUSTOMER')).map((r) => `${r.method} ${r.path}`);
  assert.deepEqual(forCustomer.sort(), [
    'GET /api/v1/portal/quotes/:code',
    'GET /api/v1/portal/summary',
    'POST /api/v1/auth/password',
    'POST /api/v1/portal/requests',
  ]);
});

test('chưa đăng nhập: mọi đường không công khai trả 401', async () => {
  for (const r of allRoutes().filter((x) => !x.isPublic)) {
    const url = r.path.replace(/:[A-Za-z]+/g, 'x');
    const res = await call(r.method, url, { body: r.method === 'GET' ? undefined : {} });
    assert.equal(res.status, 401, `${r.method} ${url}`);
  }
  assert.equal((await call('GET', '/api/v1/health/readiness')).status, 200);
});

test('đăng nhập: sai thì 401 cùng một câu, đúng thì cookie HttpOnly và biết vai trò', async () => {
  const wrong = await call('POST', '/api/v1/auth/login', { body: { username: 'sale1', password: 'sai-mat-khau-1' } });
  const nobody = await call('POST', '/api/v1/auth/login', { body: { username: 'khong-co-ai', password: 'sai-mat-khau-1' } });
  assert.equal(wrong.status, 401);
  assert.equal(nobody.status, 401);
  assert.equal(wrong.body.message, nobody.body.message);
  assert.equal((await call('POST', '/api/v1/auth/login', { body: {} })).status, 400);

  const ok = await call('POST', '/api/v1/auth/login', { body: { username: ' Sale1 ', password: PASSWORD } });
  assert.equal(ok.status, 200);
  assert.match(ok.setCookie, /k33_session=[\w-]{40,}/);
  assert.match(ok.setCookie, /HttpOnly/i);
  assert.match(ok.setCookie, /SameSite=Lax/i);
  assert.equal(ok.body.role, 'SALES');
  assert.equal(ok.body.sees_cost, false);
  assert.equal(JSON.stringify(ok.body).includes('password'), false);

  const me = await call('GET', '/api/v1/auth/me', { cookie: ok.setCookie.split(';')[0] });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.username, 'sale1');
  const anonymous = await call('GET', '/api/v1/auth/me');
  assert.deepEqual([anonymous.status, anonymous.body], [200, { user: null }]);
  // DB chỉ giữ mã băm: token trong cookie không nằm trong bảng
  const token = ok.setCookie.split(';')[0].split('=')[1];
  const sessions = await prisma.session.findMany();
  assert.ok(sessions.every((s) => s.tokenHash !== token));
  const user = await prisma.user.findUnique({ where: { username: 'sale1' } });
  assert.ok(user.passwordHash.startsWith('scrypt$') && !user.passwordHash.includes(PASSWORD));
});

test('nhập sai 5 lần thì khóa tên đăng nhập đó 15 phút, kể cả mật khẩu đúng', async () => {
  await auth.createUser({ username: 'bikhoa', role: 'OPS', password: PASSWORD });
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await call('POST', '/api/v1/auth/login', { body: { username: 'bikhoa', password: 'sai-mat-khau-' + i } })).status, 401);
  }
  const locked = await call('POST', '/api/v1/auth/login', { body: { username: 'bikhoa', password: PASSWORD } });
  assert.equal(locked.status, 429);
  const realNow = auth.now;
  auth.now = () => Date.now() + 16 * 60 * 1000;
  try {
    assert.equal((await call('POST', '/api/v1/auth/login', { body: { username: 'bikhoa', password: PASSWORD } })).status, 200);
  } finally {
    auth.now = realNow;
  }
});

test('trang trạng thái máy chủ: người ngoài chỉ thấy READY, không thấy số đợt hay số giá', async () => {
  const anon = await call('GET', '/api/v1/health/readiness');
  assert.equal(anon.status, 200);
  assert.equal(anon.body.status, 'READY');
  assert.equal(anon.body.batches_in_db, undefined);
  assert.equal(anon.body.rates_in_db, undefined);
  const khach = await call('GET', '/api/v1/health/readiness', { cookie: await loginAs('khach1') });
  assert.equal(khach.body.batches_in_db, undefined);
  const staff = await call('GET', '/api/v1/health/readiness', { cookie: await loginAs('sale1') });
  assert.equal(typeof staff.body.batches_in_db, 'number');
});

test('vai trò: Sales chỉ vào màn báo giá, Ops không đổi API Key, Quản trị vào hết, khách chưa vào gì', async () => {
  const sale = await loginAs('sale1');
  const ops = await loginAs('ops1');
  const admin = await loginAs('quantri');
  const khach = await loginAs('khach1');

  // Sales chưa được xem giá vốn: chỉ màn báo giá, bảng giá có giá vốn bị chặn
  assert.equal((await call('GET', '/api/v1/rates/mandatory-fees', { cookie: sale })).status, 403);
  assert.equal((await call('GET', '/api/v1/quotes/regions', { cookie: sale })).status, 200);
  assert.equal((await call('GET', '/api/v1/quotes/snapshots', { cookie: sale })).status, 200);
  assert.equal((await call('GET', '/api/v1/intake/uploads', { cookie: sale })).status, 403);
  assert.equal((await call('GET', '/api/v1/skills', { cookie: sale })).status, 403);
  assert.equal((await call('PUT', '/api/v1/catalog/fx-rates/USD', { cookie: sale, body: { rate_to_vnd: 1 } })).status, 403);
  assert.equal((await call('PUT', '/api/v1/system/ai-config/enabled', { cookie: sale, body: { enabled: true } })).status, 403);

  assert.equal((await call('GET', '/api/v1/intake/uploads', { cookie: ops })).status, 200);
  assert.equal((await call('PUT', '/api/v1/system/ai-config', { cookie: ops, body: {} })).status, 403);
  assert.equal((await call('DELETE', '/api/v1/system/ai-config', { cookie: ops })).status, 403);

  assert.equal((await call('GET', '/api/v1/intake/uploads', { cookie: admin })).status, 200);
  assert.equal((await call('GET', '/api/v1/skills', { cookie: admin })).status, 200);

  // F72: chỉ Quản trị thấy dạng key / key đã che; Sales và Ops chỉ biết AI bật/tắt
  for (const [who, cookie] of [['sale', sale], ['ops', ops]]) {
    const status = (await call('GET', '/api/v1/system/ai-config', { cookie })).body;
    assert.equal(status.maskedKey, null, who);
    assert.ok(status.providers.every((p) => p.maskedKey === null && p.keyHint === ''), who);
    assert.equal(typeof status.enabled, 'boolean', who);
  }
  const adminStatus = (await call('GET', '/api/v1/system/ai-config', { cookie: admin })).body;
  assert.ok(adminStatus.providers.some((p) => p.keyHint), 'Quản trị vẫn thấy gợi ý dạng key');
  const { statusForRole } = require('../../dist/infrastructure/ai-gateway/ai-gateway.controller');
  const withKey = { ...adminStatus, maskedKey: 'sk-…TEST', providers: adminStatus.providers.map((p) => ({ ...p, maskedKey: 'sk-…TEST' })) };
  assert.equal(statusForRole(withKey, 'SALES').maskedKey, null);
  assert.ok(statusForRole(withKey, 'OPS').providers.every((p) => p.maskedKey === null));
  assert.equal(statusForRole(withKey, 'ADMIN').maskedKey, 'sk-…TEST');

  assert.equal((await call('GET', '/api/v1/auth/me', { cookie: khach })).body.user.role, 'CUSTOMER');
  assert.equal((await call('GET', '/api/v1/rates/mandatory-fees', { cookie: khach })).status, 403);
  assert.equal((await call('GET', '/api/v1/quotes/snapshots', { cookie: khach })).status, 403);
});

test('người ngoài nhập sai liên tục chỉ khóa máy của họ, chủ tài khoản ở máy khác vẫn vào được', async () => {
  await auth.createUser({ username: 'bidoso', role: 'OPS', password: PASSWORD });
  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(auth.login('bidoso', 'sai-' + i, '203.0.113.9'), (e) => e.getStatus() === 401);
  }
  await assert.rejects(auth.login('bidoso', PASSWORD, '203.0.113.9'), (e) => e.getStatus() === 429);
  const ok = await auth.login('bidoso', PASSWORD, '198.51.100.7');
  assert.equal(ok.user.username, 'bidoso');
});

test('Quản trị đặt lại mật khẩu thì người đang bị khóa vì nhập sai vào lại được ngay', async () => {
  const u = await auth.createUser({ username: 'quenmk', role: 'SALES', password: PASSWORD });
  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(auth.login('quenmk', 'sai-' + i, '203.0.113.20'), (e) => e.getStatus() === 401);
  }
  await assert.rejects(auth.login('quenmk', PASSWORD, '203.0.113.20'), (e) => e.getStatus() === 429);
  const NEW = PASSWORD + '-moi';
  await auth.resetPassword(u.id, NEW);
  const ok = await auth.login('quenmk', NEW, '203.0.113.20');
  assert.equal(ok.user.username, 'quenmk');
});

test('đăng xuất hoặc bị khóa tài khoản thì phiên cũ hết dùng được', async () => {
  const sale = await loginAs('sale1');
  const out = await call('POST', '/api/v1/auth/logout', { cookie: sale });
  assert.equal(out.status, 200);
  assert.match(out.setCookie, /k33_session=;/);
  assert.equal((await call('GET', '/api/v1/auth/me', { cookie: sale })).body.user, null);
  assert.equal((await call('GET', '/api/v1/rates/mandatory-fees', { cookie: sale })).status, 401);

  const ops = await loginAs('ops1');
  await prisma.user.update({ where: { username: 'ops1' }, data: { active: false } });
  assert.equal((await call('GET', '/api/v1/auth/me', { cookie: ops })).body.user, null);
  assert.equal((await call('GET', '/api/v1/intake/uploads', { cookie: ops })).status, 401);
  assert.equal((await call('POST', '/api/v1/auth/login', { body: { username: 'ops1', password: PASSWORD } })).status, 401);
  await prisma.user.update({ where: { username: 'ops1' }, data: { active: true } });
});

test('phiên hết hạn sau 7 ngày không dùng; còn dùng thì tự gia hạn', async () => {
  const sale = await loginAs('sale1');
  const realNow = auth.now;
  try {
    auth.now = () => Date.now() + 2 * 60 * 60 * 1000;
    const renewed = await call('GET', '/api/v1/auth/me', { cookie: sale });
    assert.equal(renewed.status, 200);
    assert.match(renewed.setCookie || '', /k33_session=/);
    auth.now = () => Date.now() + 2 * 60 * 60 * 1000 + 8 * 24 * 60 * 60 * 1000;
    assert.equal((await call('GET', '/api/v1/auth/me', { cookie: sale })).body.user, null);
  } finally {
    auth.now = realNow;
  }
});

test('tạo tài khoản: chặn mật khẩu ngắn, tên trùng, vai trò lạ; chỉ Sales mới bật được xem giá vốn', async () => {
  await assert.rejects(auth.createUser({ username: 'ngan', role: 'OPS', password: '123' }), /ít nhất 10/);
  await assert.rejects(auth.createUser({ username: 'sale1', role: 'OPS', password: PASSWORD }), /đã có/);
  await assert.rejects(auth.createUser({ username: 'lau', role: 'BOSS', password: PASSWORD }), /Vai trò/);
  await assert.rejects(auth.createUser({ username: 'Có Dấu', role: 'OPS', password: PASSWORD }), /Tên đăng nhập/);
  const ops = await auth.createUser({ username: 'ops2', role: 'OPS', password: PASSWORD, canSeeCost: true });
  assert.equal(ops.canSeeCost, false);
  const sale = await auth.createUser({ username: 'sale2', role: 'SALES', password: PASSWORD, canSeeCost: true });
  assert.equal(sale.canSeeCost, true);
});

test('Quản trị quản lý tài khoản: Sales không vào được; đổi vai trò hay khóa thì phiên cũ hết', async () => {
  const admin = await loginAs('quantri');
  const sale = await loginAs('sale1');
  assert.equal((await call('GET', '/api/v1/users', { cookie: sale })).status, 403);
  assert.equal((await call('POST', '/api/v1/users', { cookie: sale, body: { username: 'x1', password: PASSWORD, role: 'ADMIN' } })).status, 403);

  const created = await call('POST', '/api/v1/users', { cookie: admin, body: { username: 'sale9', display_name: 'Sales 9', password: PASSWORD, role: 'SALES' } });
  assert.equal(created.status, 201);
  const list = await call('GET', '/api/v1/users', { cookie: admin });
  const row = list.body.find((u) => u.username === 'sale9');
  assert.equal(row.can_see_cost, false);
  assert.equal(JSON.stringify(list.body).includes('password'), false);

  const sale9 = await loginAs('sale9');
  assert.equal((await call('GET', '/api/v1/rates?region=ALL', { cookie: sale9 })).status, 403);
  // Bật xem giá vốn: có hiệu lực ngay ở lần gọi sau, không cần đăng nhập lại
  assert.equal((await call('PATCH', `/api/v1/users/${row.id}`, { cookie: admin, body: { can_see_cost: true } })).status, 200);
  assert.equal((await call('GET', '/api/v1/rates?region=ALL', { cookie: sale9 })).status, 200);
  // Đổi vai trò: phiên cũ bị đăng xuất
  assert.equal((await call('PATCH', `/api/v1/users/${row.id}`, { cookie: admin, body: { role: 'OPS' } })).status, 200);
  assert.equal((await call('GET', '/api/v1/auth/me', { cookie: sale9 })).body.user, null);
  const asOps = await loginAs('sale9');
  assert.equal((await call('GET', '/api/v1/auth/me', { cookie: asOps })).body.user.sees_cost, true);
  assert.equal((await prisma.user.findUnique({ where: { username: 'sale9' } })).canSeeCost, false, 'chỉ Sales mới giữ cờ xem giá vốn');
});

test('không tự khóa mất Quản trị cuối cùng; đặt lại và tự đổi mật khẩu', async () => {
  const admin = await loginAs('quantri');
  const me = (await call('GET', '/api/v1/auth/me', { cookie: admin })).body.user;
  const others = await prisma.user.findMany({ where: { role: 'ADMIN', id: { not: me.id } } });
  assert.equal(others.length, 0);
  const demote = await call('PATCH', `/api/v1/users/${me.id}`, { cookie: admin, body: { role: 'OPS' } });
  assert.equal(demote.status, 400);
  assert.match(demote.body.message, /Quản trị cuối cùng/);
  assert.equal((await call('PATCH', `/api/v1/users/${me.id}`, { cookie: admin, body: { active: false } })).status, 400);

  const target = await prisma.user.findUnique({ where: { username: 'khach1' } });
  const khach = await loginAs('khach1');
  assert.equal((await call('POST', `/api/v1/users/${target.id}/password`, { cookie: admin, body: { password: 'ngan' } })).status, 400);
  assert.equal((await call('POST', `/api/v1/users/${target.id}/password`, { cookie: admin, body: { password: 'mat-khau-moi-2' } })).status, 200);
  assert.equal((await call('GET', '/api/v1/auth/me', { cookie: khach })).body.user, null, 'đặt lại mật khẩu thì phiên cũ hết');
  assert.equal((await call('POST', '/api/v1/auth/login', { body: { username: 'khach1', password: 'mat-khau-moi-2' } })).status, 200);

  const sale = await loginAs('sale1');
  const other = await loginAs('sale1');
  assert.equal((await call('POST', '/api/v1/auth/password', { cookie: sale, body: { current_password: 'sai-mat-khau-1', new_password: 'mat-khau-moi-3' } })).status, 400);
  assert.equal((await call('POST', '/api/v1/auth/password', { cookie: sale, body: { current_password: PASSWORD, new_password: 'mat-khau-moi-3' } })).status, 200);
  assert.ok((await call('GET', '/api/v1/auth/me', { cookie: sale })).body.user, 'phiên đang dùng vẫn giữ');
  assert.equal((await call('GET', '/api/v1/auth/me', { cookie: other })).body.user, null, 'phiên khác bị đăng xuất');
  await prisma.user.update({ where: { username: 'sale1' }, data: { passwordHash: user1Hash } });
});

let user1Hash;
before(async () => {
  user1Hash = (await prisma.user.findUnique({ where: { username: 'sale1' } }))?.passwordHash;
});

test('nhật ký ghi ai làm gì, không ghi mật khẩu; chỉ Quản trị xem được', async () => {
  const admin = await loginAs('quantri');
  await call('PUT', '/api/v1/pricing-policies', { cookie: admin, body: { markup_percent: 12 } });
  const tier = (await call('GET', '/api/v1/pricing-policies', { cookie: admin })).body.find((t) => t.customer_id === null && t.region === null);
  assert.equal((await call('DELETE', `/api/v1/pricing-policies/${tier.id}`, { cookie: admin })).status, 200);
  const logs = await call('GET', '/api/v1/audit?limit=200', { cookie: admin });
  assert.equal(logs.status, 200);
  const actions = logs.body.map((l) => `${l.username}|${l.action}`);
  assert.ok(actions.includes('quantri|Tạo tài khoản'));
  assert.ok(actions.includes('quantri|Đặt lại mật khẩu'));
  assert.ok(actions.includes('quantri|Đặt mức lời'));
  assert.ok(actions.includes('sale1|Đăng nhập'));
  assert.ok(actions.includes('bikhoa|Đăng nhập thất bại'));
  assert.ok(actions.includes('sale1|Đổi mật khẩu của mình'));
  // Thao tác tự ghi nhật ký riêng cũng có kết quả, không để trống
  assert.ok(logs.body.filter((l) => l.action === 'Đặt mức lời').every((l) => l.status === 200));
  // R123: mã máy ở cột Đối tượng có tên đi kèm (đặt lại mật khẩu ghi mã tài khoản)
  const reset = logs.body.find((l) => l.action === 'Đặt lại mật khẩu');
  assert.match(reset.target, /^[0-9a-f-]{36}$/);
  assert.match(reset.names[reset.target], /^tài khoản /);
  assert.ok(logs.body.every((l) => l.names && typeof l.names === 'object'));
  assert.equal(logs.body.find((l) => l.action === 'Xóa mức lời').target, 'mặc định', 'xóa mức lời ghi tầng bằng chữ, không ghi mã');
  const text = JSON.stringify(logs.body);
  for (const secret of [PASSWORD, 'mat-khau-moi-2', 'mat-khau-moi-3', 'sai-mat-khau']) assert.equal(text.includes(secret), false, `lộ ${secret}`);
  assert.equal((await call('GET', '/api/v1/audit', { cookie: await loginAs('ops1') })).status, 403);
});

test('N32: nhật ký hiện tên thay mã cho ghi nhớ đại lý, câu hỏi bảng giá và hướng dẫn đọc file', async () => {
  const { AuditService } = dist('modules/audit/audit.service');
  const BATCH = '11111111-1111-4111-8111-111111111111';
  const SKILL = '22222222-2222-4222-8222-222222222222';
  const QUESTION = '33333333-3333-4333-8333-333333333333';
  const GUIDE = '44444444-4444-4444-8444-444444444444';
  const row = (id, action, target) => ({ id, at: new Date('2027-01-01T03:00:00Z'), username: 'ops1', action, target, status: 200, detail: null });
  const none = { findMany: async () => [] };
  const only = (id, data) => ({ findMany: async ({ where }) => (where.id.in.includes(id) ? [{ id, ...data }] : []) });
  const service = new AuditService({
    auditLog: {
      findMany: async () => [
        row('a1', 'Sửa ghi nhớ theo đại lý', SKILL),
        row('a2', 'Trả lời câu hỏi bảng giá', `${BATCH}, ${QUESTION}`),
        row('a3', 'Sửa hướng dẫn đọc file', GUIDE),
      ],
    },
    candidateBatch: only(BATCH, { batchCode: 'BG-MAU-01' }),
    customer: none, user: none, quoteShare: none, quoteRequest: none, candidateItem: none, surchargeRule: none,
    partnerSkill: only(SKILL, { skillCode: 'SK-DAI_LY_MAU-V2' }),
    clarificationQuestion: only(QUESTION, { questionVi: 'Bảng giá dùng ngoại tệ (PLN) nhưng chưa có tỷ giá quy đổi về VND. Ops chốt tỷ giá nào để tính All-In?' }),
    guidanceDocument: only(GUIDE, { title: 'Cách đọc bảng giá mẫu' }),
  });
  const [skill, answer, guide] = await service.list({});
  assert.equal(skill.names[SKILL], 'ghi nhớ SK-DAI_LY_MAU-V2');
  assert.equal(answer.names[BATCH], 'bảng BG-MAU-01');
  assert.equal(answer.names[QUESTION], 'câu hỏi "Bảng giá dùng ngoại tệ (PLN) nhưng chưa có tỷ giá quy đổi về…"');
  assert.equal(guide.names[GUIDE], 'hướng dẫn "Cách đọc bảng giá mẫu"');
});

test('F37: hai Quản trị hạ quyền nhau cùng lúc thì chỉ một bên được, luôn còn một Quản trị', async () => {
  const second = await auth.createUser({ username: 'quantri2', role: 'ADMIN', password: PASSWORD });
  const first = await prisma.user.findUnique({ where: { username: 'quantri' } });
  const results = await Promise.allSettled([
    auth.updateUser(first.id, { role: 'OPS' }),
    auth.updateUser(second.id, { role: 'OPS' }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, 'chỉ một bên được hạ quyền');
  assert.match(results.find((r) => r.status === 'rejected').reason.message, /Quản trị cuối cùng/);
  assert.equal(await prisma.user.count({ where: { role: 'ADMIN', active: true } }), 1);
  await prisma.user.update({ where: { id: first.id }, data: { role: 'ADMIN' } });
  await prisma.user.delete({ where: { id: second.id } });
});

test('F100: PPXD và tỷ giá ghi đúng người đang đăng nhập khi trang không gửi tên', async () => {
  const ops = await loginAs('ops1');
  const created = await call('POST', '/api/v1/catalog/surcharges/fuel', { cookie: ops, body: { partner_id: 'NCC_F100', target_region: 'ALL', surcharge_amount: 12, confirmation_channel: 'FILE', confirmation_ref: 'TEST' } });
  assert.equal(created.status, 201);
  assert.equal((await call('POST', `/api/v1/catalog/surcharges/fuel/${created.body.id}/approve`, { cookie: ops, body: {} })).status, 201);
  assert.equal((await call('POST', `/api/v1/catalog/surcharges/fuel/${created.body.id}/activate`, { cookie: ops, body: {} })).status, 201);
  const rule = (await call('GET', '/api/v1/catalog/surcharges/fuel?partner_id=NCC_F100', { cookie: ops })).body.find((r) => r.id === created.body.id);
  assert.equal(rule.verified_by, 'ops1');
  assert.equal(rule.activated_by, 'ops1');
  assert.equal((await call('PUT', '/api/v1/catalog/fx-rates/USD', { cookie: ops, body: { rate_to_vnd: 25450 } })).status, 200);
  const fx = (await call('GET', '/api/v1/catalog/fx-rates', { cookie: ops })).body.find((r) => r.currency === 'USD');
  assert.equal(fx.updated_by, 'ops1');
});

test('F101: "thay quy tắc" khi áp dụng PPXD chỉ nhận PPXD đang dùng của cùng đối tác', async () => {
  const ops = await loginAs('ops1');
  const make = async (partner, region) => {
    const r = await call('POST', '/api/v1/catalog/surcharges/fuel', { cookie: ops, body: { partner_id: partner, target_region: region, surcharge_amount: 10, confirmation_channel: 'FILE', confirmation_ref: 'TEST' } });
    assert.equal(r.status, 201);
    await call('POST', `/api/v1/catalog/surcharges/fuel/${r.body.id}/approve`, { cookie: ops, body: {} });
    return r.body.id;
  };
  const other = await make('NCC_F101_KHAC', 'ALL');
  assert.equal((await call('POST', `/api/v1/catalog/surcharges/fuel/${other}/activate`, { cookie: ops, body: {} })).status, 201);
  const mine = await make('NCC_F101', 'ZONE 1');
  const res = await call('POST', `/api/v1/catalog/surcharges/fuel/${mine}/activate`, { cookie: ops, body: { supersede_rule_id: other } });
  assert.equal(res.status, 400);
  const list = (await call('GET', '/api/v1/catalog/surcharges/fuel?partner_id=NCC_F101_KHAC', { cookie: ops })).body;
  assert.equal(list.find((r) => r.id === other).rule_status, 'ACTIVE');
  assert.equal((await call('GET', '/api/v1/catalog/surcharges/fuel?partner_id=NCC_F101', { cookie: ops })).body.find((r) => r.id === mine).rule_status, 'APPROVED');
  // Cùng đối tác, khác vùng, đang dùng: vẫn thay được như trước
  const mineAll = await make('NCC_F101', 'ALL');
  assert.equal((await call('POST', `/api/v1/catalog/surcharges/fuel/${mineAll}/activate`, { cookie: ops, body: {} })).status, 201);
  const ok = await call('POST', `/api/v1/catalog/surcharges/fuel/${mine}/activate`, { cookie: ops, body: { supersede_rule_id: mineAll } });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.superseded_count, 1);
});

test('F102: mức PPXD theo đối tác trên 100% bị chặn', async () => {
  const ops = await loginAs('ops1');
  const res = await call('POST', '/api/v1/catalog/surcharges/fuel', { cookie: ops, body: { partner_id: 'NCC_F102', target_region: 'ALL', surcharge_amount: 850, confirmation_channel: 'FILE', confirmation_ref: 'TEST' } });
  assert.equal(res.status, 400);
  assert.equal((await call('GET', '/api/v1/catalog/surcharges/fuel?partner_id=NCC_F102', { cookie: ops })).body.length, 0);
});

test('F103: cân tối đa gõ sai ở bảng cước trả 400 có câu báo, không 500', async () => {
  const ops = await loginAs('ops1');
  const bad = await call('GET', '/api/v1/rates?region=ALL&max_weight=abc', { cookie: ops });
  assert.equal(bad.status, 400);
  assert.match(bad.body.message, /max_weight/);
  assert.equal((await call('GET', '/api/v1/rates?region=ALL&max_weight=30.5', { cookie: ops })).status, 200);
  assert.equal((await call('GET', '/api/v1/rates?region=ALL', { cookie: ops })).status, 200);
});
