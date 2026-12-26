const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const root = path.resolve(__dirname, '../..');
require('ts-node').register({ project: path.join(root, 'tsconfig.json'), transpileOnly: true });
require('tsconfig-paths').register({ baseUrl: root, paths: {
  '@domain/*': ['src/domain/*'], '@modules/*': ['src/modules/*'],
  '@infrastructure/*': ['src/infrastructure/*'],
} });
const { HttpException, BadRequestException, NotFoundException } = require('@nestjs/common');
const { AllExceptionsFilter, isDbBusy } = require('../../src/common/filters/all-exceptions.filter');
const { writeRateLimit, publicRateLimit, sameOriginWrites } = require('../../src/common/http/security.middleware');
const { assertUploadAllowed } = require('../../src/modules/intake/intake.controller');
const { readSessionToken, setSessionCookie, sessionCookieName } = require('../../src/modules/auth/session-cookie');

function fakeRes() {
  const res = { headers: {}, headersSent: false };
  res.status = (code) => { res.code = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  res.setHeader = (k, v) => { res.headers[k] = v; };
  return res;
}
const hostOf = (res) => ({ switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ method: 'GET', url: '/x?y=1' }) }) });

test('lỗi 4xx giữ nguyên thông báo cho người dùng', () => {
  const res = fakeRes();
  new AllExceptionsFilter().catch(new NotFoundException('Không tìm thấy đợt giá'), hostOf(res));
  assert.equal(res.code, 404);
  assert.match(JSON.stringify(res.body), /Không tìm thấy đợt giá/);
});

test('F74: lỗi kiểm dữ liệu trả tiếng Việt kèm tên trường dễ hiểu; câu đã viết riêng giữ nguyên', async () => {
  const { ValidationPipe } = require('@nestjs/common');
  const { CompareQuotesDto } = require('../../src/modules/quote/quote.controller');
  let error;
  try {
    await new ValidationPipe({ transform: true, whitelist: true }).transform({ region: 'X'.repeat(81), weight_kg: 1e308 }, { type: 'body', metatype: CompareQuotesDto });
  } catch (e) { error = e; }
  assert.ok(error, 'phải bị chặn');
  const res = fakeRes();
  new AllExceptionsFilter().catch(error, hostOf(res));
  assert.equal(res.code, 400);
  const text = res.body.message.join(' | ');
  assert.match(text, /Cân nặng \(kg\) không được lớn hơn 100000/);
  assert.match(text, /Khu vực dài tối đa 80 ký tự/);
  assert.doesNotMatch(text, /must|should/);
  const own = fakeRes();
  new AllExceptionsFilter().catch(new BadRequestException(['Cần tên người duyệt.']), hostOf(own));
  assert.deepEqual(own.body.message, ['Cần tên người duyệt.']);
});

test('lỗi 5xx không lộ đường dẫn file hay câu SQL', () => {
  const res = fakeRes();
  new AllExceptionsFilter().catch(new Error('SQLITE_ERROR at C:\\data\\k33_pricing.db: select * from secret'), hostOf(res));
  assert.equal(res.code, 500);
  assert.doesNotMatch(JSON.stringify(res.body), /SQLITE|k33_pricing|select/i);
  const res2 = fakeRes();
  new AllExceptionsFilter().catch(new HttpException('chi tiết nội bộ C:\\x', 503), hostOf(res2));
  assert.equal(res2.code, 503);
  assert.doesNotMatch(JSON.stringify(res2.body), /nội bộ/);
});

test('giới hạn thao tác ghi: chỉ chặn POST vượt mức, GET luôn qua, hết cửa sổ thì mở lại', () => {
  let t = 1000;
  const limiter = writeRateLimit(3, 60_000, () => t);
  const call = (method) => { const res = fakeRes(); let passed = false; limiter({ method, ip: '1.1.1.1' }, res, () => { passed = true; }); return { passed, res }; };
  assert.ok(call('POST').passed && call('POST').passed && call('POST').passed);
  const blocked = call('POST');
  assert.equal(blocked.passed, false);
  assert.equal(blocked.res.code, 429);
  assert.ok(blocked.res.headers['Retry-After']);
  assert.ok(call('GET').passed);
  t += 61_000;
  assert.ok(call('POST').passed);
});

test('giới hạn đường công khai: chỉ đếm /api/v1/public/, đường khác không bị ảnh hưởng', () => {
  const limiter = publicRateLimit(2, 60_000, () => 1000);
  const call = (url) => { const res = fakeRes(); let passed = false; limiter({ method: 'GET', originalUrl: url, ip: '2.2.2.2' }, res, () => { passed = true; }); return { passed, res }; };
  assert.ok(call('/api/v1/public/quotes/a').passed && call('/api/v1/public/quotes/b').passed);
  const blocked = call('/api/v1/public/quotes/c');
  assert.equal(blocked.passed, false);
  assert.equal(blocked.res.code, 429);
  assert.ok(call('/api/v1/quotes/snapshots').passed);
});

test('chỉ nhận đuôi file mà bộ đọc hỗ trợ', () => {
  for (const ok of ['a.xlsx', 'B.CSV', 'x.PDF', 'ảnh.jpeg', 'c:\\tmp\\a.png']) assert.doesNotThrow(() => assertUploadAllowed(ok), ok);
  for (const bad of ['a.exe', 'a.html', 'a', 'a.xlsx.js', '.xlsx.svg']) assert.throws(() => assertUploadAllowed(bad), BadRequestException, bad);
});

test('D30: tên file quá 255 ký tự (chỉ gặp khi gọi thẳng API) bị từ chối, báo rõ; 255 ký tự kể cả dấu và emoji vẫn nhận', () => {
  const name = (n) => `${'ả'.repeat(n - 5)}.xlsx`;
  assert.doesNotThrow(() => assertUploadAllowed(name(255)));
  assert.doesNotThrow(() => assertUploadAllowed(`${'😀'.repeat(250)}.xlsx`), 'emoji đếm là một ký tự');
  assert.throws(() => assertUploadAllowed(name(256)), (err) => err instanceof BadRequestException && /255 ký tự/.test(err.message));
  assert.throws(() => assertUploadAllowed(name(2004)), BadRequestException);
});

test('file rỗng 0 byte báo "rỗng", không bảo "chọn file"', () => {
  const { IntakeController } = require('../../src/modules/intake/intake.controller');
  const ctrl = Object.create(IntakeController.prototype);
  const empty = { buffer: Buffer.alloc(0), originalname: 'bang-gia.csv' };
  assert.throws(() => ctrl.queueUpload(empty), (e) => e instanceof BadRequestException && /"bang-gia\.csv" rỗng \(0 byte\)/.test(e.message));
  assert.throws(() => ctrl.queueUpload(undefined), (e) => e instanceof BadRequestException && /Vui lòng chọn file/.test(e.message));
});

test('nhận ra nhà cung cấp từ tên file, mơ hồ thì không đoán', () => {
  const { detectPartnerFromFilename } = require('../../src/domain/partner-code');
  const cases = {
    'WL. FWĐ 07.12.2026.xlsx': 'WLE',
    'BẢNG GIÁ TỔNG HỢP DỊCH VỤ HP ÁP DỤNG TỪ NGÀY 07-12-26 .xlsx': 'HONG_PHONG',
    'CYL  EXPRESS _CHUYÊN TUYẾN NZ_FWD SPECIAL RATE_2026.xlsx': 'CYL',
    'GIÁ FWD SEA US, EU, AUS NAM ĐẾ 01.12.2026 (1).xlsx': 'NAM_DE',
    'HAN-FWD-KANGO AIR-SEA SERVICES APPLY 07 DEC 2026.xlsx': 'KANGO',
    '(MKLOG) FWD 02-11-2026(Update).xlsx': 'MKLOG',
    'PARCEL D2D SERVICE - LOGASIA NOV 30 2026.xlsx': 'LOGASIA',
    'SPT_BGDL_CHUYENTUYEN_23_11.xlsx': 'SPT',
  };
  for (const [name, id] of Object.entries(cases)) assert.equal(detectPartnerFromFilename(name), id, name);
  for (const name of ['DHL SIN 2026 VIP.xlsx', 'BẢNG GIÁ ASIAN , FWD - MỚI 2026 (1).xlsx', 'GIÁ FWD - AUS BAY NHANH - ÁP 01-12-2026 (1).xlsx', 'KANGO vs LOGASIA.xlsx', 'TABLE WLE.xlsx'.replace('WLE', 'ABC')]) {
    assert.equal(detectPartnerFromFilename(name), null, name);
  }
});

test('khoảng hở cân nặng: nhiều khoảng trong một sheet chỉ thành một cảnh báo', () => {
  require('tsconfig-paths').register({ baseUrl: root, paths: { '@domain/*': ['src/domain/*'], '@modules/*': ['src/modules/*'], '@infrastructure/*': ['src/infrastructure/*'] } });
  const { RateTableValidator } = require('../../src/modules/parser/validators/rate-table.validator');
  const item = (w, rate, row) => ({
    sheetName: 'DHL', serviceCode: 'DHL_X', destZone: 'US', weightFrom: w, weightTo: w, baseRate: rate,
    rateUnit: 'PER_SHIPMENT', rowIndex: row, cellAddress: `C${row}`, currency: 'VND',
  });
  const items = [1, 2, 3, 4, 5].map((w, i) => item(w, 100000 + i * 10000, i + 3));
  const { findings } = new RateTableValidator().validateWorkbook({ items, specialCellMarkers: [], sheetCatalog: [], surcharges: [], countryZones: [], fixedFxHints: [] });
  const gaps = findings.filter((f) => f.code === 'WEIGHT_GAP');
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].meta.gapCount, 4);
  assert.match(gaps[0].detailVi, /1–2kg/);
  assert.match(gaps[0].detailVi, /4–5kg/);
});

test('tên người duyệt/sửa lấy theo tài khoản đăng nhập, không theo chữ gửi lên; không thêm ô lạ', async () => {
  const { ActorNameInterceptor } = require('../../src/modules/auth/actor-name.interceptor');
  const run = (req) => {
    const ctx = { getType: () => 'http', switchToHttp: () => ({ getRequest: () => req }) };
    let called = false;
    new ActorNameInterceptor().intercept(ctx, { handle: () => { called = true; return 'ok'; } });
    assert.ok(called);
    return req.body;
  };
  const user = { id: 'u1', username: 'ops1', displayName: 'Nguyễn Thử', role: 'OPS', canSeeCost: true };
  const body = run({ user, body: { reviewer_name: 'Quản trị giả', editor_name: '', note: 'x' } });
  assert.deepEqual(body, { reviewer_name: 'Nguyễn Thử', editor_name: 'Nguyễn Thử', note: 'x' });
  assert.equal(run({ user: { ...user, displayName: ' ' }, body: { actor_name: 'ai đó' } }).actor_name, 'ops1');
  assert.deepEqual(run({ user: undefined, body: { reviewer_name: 'khách' } }), { reviewer_name: 'khách' });
  const raw = Buffer.from('abc');
  assert.equal(run({ user, body: raw }), raw);
});

test('chặn thao tác ghi do trang khác gửi kèm cookie (CSRF), không chặn chính ứng dụng hay script', () => {
  const guard = sameOriginWrites(['https://app.k33.test']);
  const call = (method, headers) => { const res = fakeRes(); let passed = false; guard({ method, headers }, res, () => { passed = true; }); return { passed, res }; };
  assert.ok(call('POST', { 'sec-fetch-site': 'same-origin', origin: 'https://app.k33.test' }).passed);
  assert.ok(call('GET', { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' }).passed, 'GET không đổi dữ liệu');
  assert.ok(call('POST', {}).passed, 'curl / script không có cookie trình duyệt');
  assert.ok(call('POST', { origin: 'https://app.k33.test/' }).passed, 'origin trong danh sách');
  assert.ok(call('POST', { origin: 'https://abc.ngrok.test', host: 'abc.ngrok.test' }).passed, 'trình duyệt cũ, cùng tên miền');
  const cross = call('POST', { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' });
  assert.equal(cross.passed, false);
  assert.equal(cross.res.code, 403);
  assert.equal(call('DELETE', { 'sec-fetch-site': 'same-site', origin: 'https://other.k33.test' }).passed, false);
  assert.equal(call('POST', { origin: 'https://evil.test', host: 'app.k33.test' }).passed, false);
});

test('DB đang bận thì báo 503 thử lại, không báo lỗi hệ thống', () => {
  assert.ok(isDbBusy(Object.assign(new Error('Transaction failed due to a write conflict'), { code: 'P2034' })));
  assert.ok(isDbBusy(new Error('SqliteFailure: database is locked')));
  // Lệnh ghi qua model (đăng nhập ghi phiên, ghi nhật ký) chờ khoá quá busy_timeout: Prisma trả P1008, không phải "locked"
  assert.ok(isDbBusy(Object.assign(new Error('Operations timed out after `N/A`. Context: The database failed to respond to a query within the configured timeout'), { code: 'P1008' })));
  assert.equal(isDbBusy(new Error('Unique constraint failed')), false);
  const res = fakeRes();
  new AllExceptionsFilter().catch(new Error('Error code 5: database is locked'), hostOf(res));
  assert.equal(res.code, 503);
  assert.equal(res.headers['Retry-After'], '5');
  assert.doesNotMatch(JSON.stringify(res.body), /locked/);
});

test('cookie đăng nhập: có HTTPS thì tên __Host- (không bị trang con ghi đè), chạy http trên máy giữ tên thường', () => {
  const prev = process.env.COOKIE_SECURE;
  const token = 'a'.repeat(43);
  try {
    process.env.COOKIE_SECURE = 'on';
    const set = [];
    setSessionCookie({ cookie: (name, value, opts) => set.push({ name, value, opts }) }, token, new Date(Date.now() + 60_000));
    assert.equal(set[0].name, '__Host-k33_session');
    assert.equal(set[0].opts.secure, true);
    assert.equal(set[0].opts.path, '/');
    assert.equal(set[0].opts.domain, undefined);
    assert.equal(readSessionToken({ headers: { cookie: `__Host-k33_session=${token}` } }), token);
    assert.equal(readSessionToken({ headers: { cookie: `k33_session=${token}` } }), null, 'tên thường không còn được nhận khi có HTTPS');
    process.env.COOKIE_SECURE = 'off';
    assert.equal(sessionCookieName(), 'k33_session');
    assert.equal(readSessionToken({ headers: { cookie: `k33_session=${token}` } }), token);
  } finally {
    if (prev === undefined) delete process.env.COOKIE_SECURE;
    else process.env.COOKIE_SECURE = prev;
  }
});

test('F136: số món phải là số nguyên có giới hạn (tính giá và so sánh), tên trường tiếng Việt', async () => {
  const { ValidationPipe } = require('@nestjs/common');
  const { CompareQuotesDto, SimulateQuoteDto } = require('../../src/modules/quote/quote.controller');
  const pipe = new ValidationPipe({ transform: true, whitelist: true });
  for (const [metatype, base] of [[CompareQuotesDto, { region: 'USA', weight_kg: 2 }], [SimulateQuoteDto, { weight_kg: 2 }]]) {
    for (const bad of [1e12, 2.5]) {
      let error;
      try { await pipe.transform({ ...base, item_count: bad }, { type: 'body', metatype }); } catch (e) { error = e; }
      assert.ok(error, `${metatype.name} item_count=${bad} phải bị chặn`);
      const res = fakeRes();
      new AllExceptionsFilter().catch(error, hostOf(res));
      assert.equal(res.code, 400);
      assert.match(res.body.message.join(' | '), /Số món/);
    }
    const ok = await pipe.transform({ ...base, item_count: 12 }, { type: 'body', metatype });
    assert.equal(ok.item_count, 12);
  }
  let error;
  try { await pipe.transform({ region: 'USA', weight_kg: 2, package_count: 5000 }, { type: 'body', metatype: CompareQuotesDto }); } catch (e) { error = e; }
  const res = fakeRes();
  new AllExceptionsFilter().catch(error, hostOf(res));
  assert.match(res.body.message.join(' | '), /Số kiện không được lớn hơn 1000/);
});

test('F137: số tiền phụ phí (số đơn, tối thiểu, từng bậc) có trần như giá cước', async () => {
  const { ValidationPipe } = require('@nestjs/common');
  const { ReviewSurchargeRuleDto } = require('../../src/modules/candidate/candidate.controller');
  const { applyTierAmounts } = require('../../src/domain/rule-tiers');
  const pipe = new ValidationPipe({ transform: true, whitelist: true });
  for (const field of ['surcharge_amount', 'min_surcharge_amount']) {
    let error;
    try { await pipe.transform({ rule_status: 'APPROVED', [field]: 1e300 }, { type: 'body', metatype: ReviewSurchargeRuleDto }); } catch (e) { error = e; }
    assert.ok(error, `${field}=1e300 phải bị chặn`);
    const res = fakeRes();
    new AllExceptionsFilter().catch(error, hostOf(res));
    assert.match(res.body.message.join(' | '), /Số tiền phụ phí quá lớn/);
    const ok = await pipe.transform({ rule_status: 'APPROVED', [field]: 150000 }, { type: 'body', metatype: ReviewSurchargeRuleDto });
    assert.equal(ok[field], 150000);
  }
  const tiers = JSON.stringify({ weightTiers: [{ minKg: 0, maxKg: 5, amount: 10 }] });
  assert.throws(() => applyTierAmounts(tiers, { weight: [1e300] }), /Số tiền của bậc không hợp lệ/);
  assert.equal(JSON.parse(applyTierAmounts(tiers, { weight: [20] }).tiersJson).weightTiers[0].amount, 20);
});

test('F140: biến môi trường số phải là số dương; đặt sai thì báo rõ khi khởi động, không lặng lẽ dùng số âm', () => {
  const { positiveNumberEnv } = require('../../src/common/config/env-number');
  const env = { A: '', B: '250', C: '-5', D: 'abc', E: '0' };
  assert.equal(positiveNumberEnv('NOT_SET', 300, env), 300);
  assert.equal(positiveNumberEnv('A', 300, env), 300);
  assert.equal(positiveNumberEnv('B', 300, env), 250);
  for (const bad of ['C', 'D', 'E']) {
    assert.throws(() => positiveNumberEnv(bad, 300, env), new RegExp(`${bad} phải là số dương`));
  }
});

test('script deploy/quay về kiểm sức khoẻ bằng đường có thật (không gọi /api/v1/health trống → 404 làm mọi lần deploy tự quay về)', () => {
  const repo = path.resolve(__dirname, '../../..');
  const controller = fs.readFileSync(path.join(repo, 'backend/src/common/health/health.controller.ts'), 'utf8');
  const base = controller.match(/@Controller\('([^']+)'\)/)[1];
  const routes = new Set([...controller.matchAll(/@Get\('([^']+)'\)/g)].map((m) => `/${base}/${m[1]}`));
  const dir = path.join(repo, 'deploy');
  const used = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sh'))) {
    for (const m of fs.readFileSync(path.join(dir, file), 'utf8').matchAll(/127\.0\.0\.1:3001(\/api\/v1\/health[\w/-]*)/g)) used.push([file, m[1]]);
  }
  assert.ok(used.length >= 2, 'remote-deploy.sh và rollback.sh đều có kiểm sức khoẻ');
  for (const [file, url] of used) assert.ok(routes.has(url), `${file} gọi ${url} không có trong HealthController (${[...routes].join(', ')})`);
});

test('F169: backend/.env (shared/backend.env trên VPS) có hiệu lực: COOKIE_SECURE, K33_REF_SECRET được nạp trước mọi module; không ghi đè biến có sẵn; không nạp key/công tắc AI', () => {
  const { loadBackendEnv } = require('../../src/load-env-file');
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-envload-'));
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, [
    '# cấu hình thử',
    'COOKIE_SECURE=off',
    'K33_REF_SECRET="chuoi-thu"',
    'CORS_ORIGIN=https://thu.example',
    'PORT=9999',
    'OPENAI_API_KEY=sk-thu-khong-dung',
    'AI_ENABLED=on',
    'GEMINI_MODEL=thu',
  ].join('\n'));
  const env = { PORT: '3001' };
  const loaded = loadBackendEnv(file, env);
  assert.equal(env.COOKIE_SECURE, 'off');
  assert.equal(env.K33_REF_SECRET, 'chuoi-thu', 'bỏ ngoặc kép');
  assert.equal(env.CORS_ORIGIN, 'https://thu.example');
  assert.equal(env.PORT, '3001', 'biến pm2 đặt sẵn không bị file ghi đè');
  for (const k of ['OPENAI_API_KEY', 'AI_ENABLED', 'GEMINI_MODEL']) assert.equal(env[k], undefined, `${k} do phần AI tự đọc file`);
  assert.deepEqual(loaded.sort(), ['COOKIE_SECURE', 'CORS_ORIGIN', 'K33_REF_SECRET']);
  assert.deepEqual(loadBackendEnv(path.join(dir, 'khong-co.env'), {}), [], 'thiếu file thì bỏ qua, không làm sập máy chủ');
  fs.rmSync(dir, { recursive: true, force: true });

  // F174: file soạn trên Windows (BOM đầu file, xuống dòng CRLF) vẫn nạp đúng biến đầu tiên
  const winDir = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-envbom-'));
  const winFile = path.join(winDir, '.env');
  fs.writeFileSync(winFile, '\uFEFFCOOKIE_SECURE=off\r\nCORS_ORIGIN=https://thu.example\r\n');
  const winEnv = {};
  assert.deepEqual(loadBackendEnv(winFile, winEnv).sort(), ['COOKIE_SECURE', 'CORS_ORIGIN']);
  assert.equal(winEnv.COOKIE_SECURE, 'off');
  fs.rmSync(winDir, { recursive: true, force: true });

  // Phải nạp trước app.module: sales-view đọc K33_REF_SECRET ngay lúc nạp module
  const imports = [...fs.readFileSync(path.join(root, 'src/main.ts'), 'utf8').matchAll(/^import .*?['"](.+?)['"];?$/gm)].map((m) => m[1]);
  assert.equal(imports[0], './load-env-file', 'main.ts nạp load-env-file đầu tiên');
});

test('F175: không lộ "X-Powered-By: Express"; vẫn có các header bảo vệ', async () => {
  const express = require('express');
  const { securityHeaders } = require('../../src/common/http/security.middleware');
  const app = express();
  app.use(securityHeaders);
  app.get('/x', (_req, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/x`);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
  } finally {
    server.close();
  }
});
test('R112: câu báo lỗi tiếng Anh của framework (JSON hỏng, đường dẫn không có) đổi sang tiếng Việt; câu của ứng dụng giữ nguyên', () => {
  const run = (e) => { const res = fakeRes(); new AllExceptionsFilter().catch(e, hostOf(res)); return res; };
  for (const msg of ['Unexpected end of JSON input', 'Expected property name or \'}\' in JSON at position 1 (line 1 column 2)', 'Unexpected token } in JSON at position 7']) {
    const res = run(new BadRequestException(msg));
    assert.equal(res.code, 400);
    assert.equal(res.body.message, 'Dữ liệu gửi lên sai định dạng (JSON không hợp lệ).');
  }
  for (const msg of ['Cannot GET /api/v1/khong-co', 'Cannot POST /x']) {
    const res = run(new NotFoundException(msg));
    assert.equal(res.code, 404);
    assert.equal(res.body.message, 'Không có đường dẫn này.');
  }
  assert.equal(run(new BadRequestException('Thiếu dịch vụ hoặc tuyến cần tính giá.')).body.message, 'Thiếu dịch vụ hoặc tuyến cần tính giá.');
  assert.equal(run(new NotFoundException('Không tìm thấy đợt giá')).body.message, 'Không tìm thấy đợt giá');
});
