// Sales chưa được xem giá vốn: máy chủ chỉ trả giá bán, không có giá mua, giá vốn, tên nhà cung cấp hay ô Excel.
// Mức lời theo chính sách: Sales không hạ được dưới mức Quản trị đặt.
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
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-sales-'));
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

/** Không được lộ: tên/mã nhà cung cấp, giá mua, ô Excel, tên sheet của file */
function assertNoCost(text, costValues) {
  for (const word of ['ZETA', 'Zeta', 'zeta', 'C27', 'ZETA AIR', 'level1', 'level2', 'level3_final_allin', 'partner_name', 'base_rate', 'cell_address', 'sheet_name', 'breakdown']) {
    assert.equal(text.includes(word), false, `lộ "${word}"`);
  }
  for (const v of costValues) {
    assert.equal(text.includes(String(v)), false, `lộ giá vốn ${v}`);
    assert.equal(text.includes(Number(v).toLocaleString('vi-VN')), false, `lộ giá vốn ${v} (định dạng)`);
  }
}

let costAllin;

test('chưa có chính sách: Sales để 0% thì bị chặn (0% là lộ giá vốn), nhập % > 0 thì được', async () => {
  const ops = await call('ops1', 'POST', '/api/v1/quotes/compare', ASK);
  assert.equal(ops.status, 201);
  const opt = ops.body.options[0];
  assert.equal(opt.partner_name.includes('ZETA'), true, 'Ops vẫn thấy nhà cung cấp');
  costAllin = opt.level3_final_allin;
  assert.ok(costAllin >= BASE_RATE);

  const blocked = await call('sale1', 'POST', '/api/v1/quotes/compare', { ...ASK, markup_percent: 0 });
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.message, /mức lời/i);

  const manual = await call('sale1', 'POST', '/api/v1/quotes/compare', { ...ASK, markup_percent: 10 });
  assert.equal(manual.status, 201);
  assert.equal(manual.body.options[0].sell_price, Math.round(costAllin * 1.1));
  assertNoCost(manual.text, [BASE_RATE, costAllin]);
});

test('có chính sách: Sales thấy giá bán theo chính sách, hạ % thấp hơn cũng không được', async () => {
  assert.equal((await call('sale1', 'PUT', '/api/v1/pricing-policies', { markup_percent: 20 })).status, 403);
  assert.equal((await call('ops1', 'PUT', '/api/v1/pricing-policies', { markup_percent: 20 })).status, 403);
  assert.equal((await call('quantri', 'PUT', '/api/v1/pricing-policies', { markup_percent: 20 })).status, 200);
  assert.equal((await call('quantri', 'PUT', '/api/v1/pricing-policies', { region: 'USA', markup_percent: 25 })).status, 200);
  const ghost = await call('quantri', 'PUT', '/api/v1/pricing-policies', { region: 'TUYEN_TEST_KHONG_CO', markup_percent: 30 });
  assert.equal(ghost.status, 400, 'R120: tuyến không có trong bảng giá nào thì không đặt được mức lời');
  assert.match(ghost.body.message, /Không có tuyến này/);
  assert.equal((await call('quantri', 'PUT', '/api/v1/pricing-policies', { markup_percent: 500 })).status, 400);
  const tiers = await call('sale1', 'GET', '/api/v1/pricing-policies');
  assert.deepEqual(tiers.body.map((t) => [t.region, t.markup_percent]).sort(), [[null, 20], ['USA', 25]]);

  const low = await call('sale1', 'POST', '/api/v1/quotes/compare', { ...ASK, markup_percent: 5 });
  assert.equal(low.status, 201);
  const opt = low.body.options[0];
  assert.equal(opt.markup_percent, 25, 'tuyến USA có tầng riêng 25%');
  assert.equal(opt.sell_price, Math.round(costAllin * 1.25));
  assert.match(opt.service_name, /Chuyển phát quốc tế/);
  assert.ok(opt.option_ref);
  assertNoCost(low.text, [BASE_RATE, costAllin]);

  const higher = await call('sale1', 'POST', '/api/v1/quotes/compare', { ...ASK, markup_percent: 40 });
  assert.equal(higher.body.options[0].sell_price, Math.round(costAllin * 1.4), 'cao hơn chính sách thì được');

  // Người xem được giá vốn không nhập % thì dùng chính sách
  const ops = await call('ops1', 'POST', '/api/v1/quotes/compare', ASK);
  assert.equal(ops.body.options[0].markup_percent, 25);
});

test('lưu phiếu từ lựa chọn so sánh: giá bán đúng chính sách, phiếu và lịch sử không lộ giá vốn', async () => {
  const cmp = await call('sale1', 'POST', '/api/v1/quotes/compare', ASK);
  const ref = cmp.body.options[0].option_ref;
  assert.equal((await call('sale1', 'POST', '/api/v1/quotes/simulate', { service_code: 'ZETA_AIR_US', region: 'USA', weight_kg: 5 })).status, 400, 'Sales không tự gõ mã dịch vụ');
  assert.equal((await call('sale1', 'POST', '/api/v1/quotes/simulate', { option_ref: ref.slice(0, -4) + 'AAAA', weight_kg: 5 })).status, 400, 'mã bị sửa');

  const saved = await call('sale1', 'POST', '/api/v1/quotes/simulate', { option_ref: ref, weight_kg: 5, markup_percent: 0 });
  assert.equal(saved.status, 201);
  assert.equal(saved.body.sell_price, Math.round(costAllin * 1.25));
  assertNoCost(saved.text, [BASE_RATE, costAllin]);
  const code = saved.body.snapshot_code;

  const detail = await call('sale1', 'GET', `/api/v1/quotes/snapshots/${code}`);
  assert.equal(detail.body.level3_final, Math.round(costAllin * 1.25));
  assert.equal(detail.body.request_payload.createdBy, 'sale1');
  assertNoCost(detail.text, [BASE_RATE, costAllin]);
  const list = await call('sale1', 'GET', '/api/v1/quotes/snapshots');
  assert.ok(list.body.some((s) => s.snapshot_code === code));
  assertNoCost(list.text, [BASE_RATE, costAllin]);

  // Ops xem cùng phiếu vẫn thấy giá mua và nhà cung cấp
  const opsView = await call('ops1', 'GET', `/api/v1/quotes/snapshots/${code}`);
  assert.equal(opsView.body.partner_id, PARTNER);
  assert.equal(opsView.body.level1_raw_rate, BASE_RATE);
});

test('màn có giá vốn bị chặn với Sales chưa được cấp quyền; Sales được cấp quyền thì vào được', async () => {
  for (const [method, url, body] of [
    ['GET', '/api/v1/rates?region=ALL'],
    ['GET', '/api/v1/rates/page?region=ALL'],
    ['GET', '/api/v1/rates/export?region=ALL'],
    ['GET', '/api/v1/rates/mandatory-fees'],
    ['GET', '/api/v1/intake/batches'],
    ['GET', '/api/v1/intake/active-tables/expiring?days=7'],
    ['GET', '/api/v1/catalog/excel-notes'],
    ['GET', '/api/v1/catalog/zones'],
    ['POST', '/api/v1/quotes/smart-query', { query: 'usa 5kg' }],
  ]) {
    const res = await call('sale1', method, url, body);
    assert.equal(res.status, 403, `${method} ${url}`);
    assert.match(res.body.message, /giá vốn/);
    assert.notEqual((await call('sale2', method, url, body)).status, 403, `sale2 ${method} ${url}`);
  }
  assert.deepEqual((await call('sale1', 'GET', '/api/v1/quotes/regions')).body, ['USA']);

  const commodities = await call('sale1', 'GET', '/api/v1/catalog/surcharges/commodities');
  assert.equal(commodities.status, 200);
  assertNoCost(commodities.text, [BASE_RATE]);

  const full = await call('sale2', 'POST', '/api/v1/quotes/compare', ASK);
  assert.equal(full.body.options[0].level3_final_allin, costAllin);
  assert.ok(full.body.options[0].partner_name.includes('ZETA'));
});

test('danh sách loại hàng cho Sales không xem giá vốn: nói loại nào phải nhập số món / chai / cái, không kèm số tiền, đơn vị hay bậc', () => {
  const { makeNameScrubber, salesCommodities } = dist('modules/quote/sales-view');
  const out = salesCommodities([
    { partner_id: 'A', commodity_code: 'PIN', commodity_name_vi: 'Hàng pin', surcharge_amount: 50000, surcharge_unit: 'PER_KG', tiers_json: null },
    { partner_id: 'A', commodity_code: 'MY_PHAM', commodity_name_vi: 'Mỹ phẩm', surcharge_amount: 30000, surcharge_unit: 'PER_KG', tiers_json: null },
    { partner_id: 'A', commodity_code: 'RUOU', commodity_name_vi: 'Rượu', surcharge_amount: 20000, surcharge_unit: 'PER_ITEM', tiers_json: null },
    { partner_id: 'A', commodity_code: 'NUOC_HOA', commodity_name_vi: 'Nước hoa', surcharge_amount: 0, surcharge_unit: 'PER_SHIPMENT', tiers_json: JSON.stringify({ requiresItemCount: true }) },
    // Cùng mã ở đại lý khác tính theo món: So sánh giá áp mã cho mọi đại lý nên vẫn phải hỏi số lượng
    { partner_id: 'B', commodity_code: 'PIN', commodity_name_vi: 'Hàng pin', surcharge_amount: 3000, surcharge_unit: 'PER_ITEM', tiers_json: null },
  ], makeNameScrubber(['A', 'B']));
  assert.deepEqual(out.map((c) => [c.commodity_code, c.needs_item_count, c.surcharge_amount, c.surcharge_unit, c.partner_id]), [
    ['PIN', true, 0, '', ''],
    ['MY_PHAM', false, 0, '', ''],
    ['RUOU', true, 0, '', ''],
    ['NUOC_HOA', true, 0, '', ''],
  ]);
  assert(out.every((c) => !('tiers_json' in c)));
});

test('N68: danh sách loại hàng cho Sales tách hai đại lý trùng mã mà khác tên; trùng cả tên thì một dòng', () => {
  const { makeNameScrubber, salesCommodities } = dist('modules/quote/sales-view');
  const out = salesCommodities([
    { partner_id: 'A', commodity_code: 'FEE_12', commodity_name_vi: 'Hàng pin', surcharge_amount: 50000, surcharge_unit: 'PER_KG', tiers_json: null },
    { partner_id: 'B', commodity_code: 'FEE_12', commodity_name_vi: 'Hàng thực phẩm', surcharge_amount: 20000, surcharge_unit: 'PER_KG', tiers_json: null },
    { partner_id: 'C', commodity_code: 'FEE_12', commodity_name_vi: 'Hàng  PIN (chưa duyệt)', surcharge_amount: 0, surcharge_unit: 'PER_KG', tiers_json: null },
  ], makeNameScrubber(['A', 'B', 'C']));
  assert.deepEqual(out.map((c) => [c.commodity_code, c.commodity_name_vi]), [['FEE_12', 'Hàng pin'], ['FEE_12', 'Hàng thực phẩm']]);
  assert.notEqual(out[0].goods_key, out[1].goods_key);
  assert.match(out[0].goods_key, /^FEE_12~[0-9a-f]{8}$/);
});

test('bộ xóa tên nhà cung cấp thay mã, tên đầy đủ, tên bỏ đuôi LOGISTICS mà không đụng địa danh', () => {
  const { makeNameScrubber } = dist('modules/quote/sales-view');
  const scrub = makeNameScrubber([PARTNER, PARTNER_NAME]);
  assert.equal(scrub('Hãng ZETA_CARGO (sheet X) không phục vụ'), 'Hãng nhà cung cấp (sheet X) không phục vụ');
  assert.equal(scrub('Giá của Zeta Cargo Logistics'), 'Giá của nhà cung cấp');
  assert.equal(scrub('ZETABYTE vẫn giữ'), 'ZETABYTE vẫn giữ');
  // Mã ghép trong danh mục (NAM_DE, HONG_PHONG, VIET_AN) không được ăn vào địa danh
  const places = 'Vân Nam, Hải Nam: 5% cước; HONG KONG, Hồng Kông, VIET NAM, Việt Nam';
  assert.equal(scrub(places), places);
  assert.equal(scrub('Giá NAM ĐẾ và KANGO'), 'Giá nhà cung cấp và nhà cung cấp');
});

test('bộ xóa thay tên sheet khi câu nói về sheet, không đụng chữ chung', () => {
  const { makeNameScrubber } = dist('modules/quote/sales-view');
  const scrub = makeNameScrubber([PARTNER], ['Giá ZETA 2026', 'UPS', 'Ảnh · CHINA']);
  assert.equal(scrub('Chưa đủ dữ liệu ở bảng cước "Ảnh · CHINA"'), 'Chưa đủ dữ liệu ở bảng giá');
  assert.equal(scrub('Sheet "Giá ZETA 2026" thiếu phụ phí'), 'bảng giá thiếu phụ phí');
  assert.equal(scrub('Sheet UPS chưa có vùng'), 'bảng giá chưa có vùng');
  assert.equal(scrub('Dịch vụ UPS đi Mỹ'), 'Dịch vụ UPS đi Mỹ');
  assert.equal(scrub('Sheet UPSX giữ nguyên'), 'Sheet UPSX giữ nguyên');
  assert.equal(scrub(null), null);
});

test('dòng đa vùng báo giá được cũng có mã lưu phiếu; dòng không báo giá được thì không', () => {
  const { salesCompareOption, openOptionRef, makeNameScrubber } = dist('modules/quote/sales-view');
  const scrub = makeNameScrubber([PARTNER]);
  const base = { service_code: `${PARTNER}_MZ_X_T`, service_name: 'x', dest_zone: 'Zone 3', region: 'MULTI_ZONE', currency: 'VND', chargeable_weight_kg: 5, fuel_status: 'OK', unquotable_reason: null, export_block_reason: null };
  const ok = salesCompareOption({ ...base, is_quotable: true }, scrub);
  assert.deepEqual(openOptionRef(ok.option_ref), { serviceCode: base.service_code, region: 'MULTI_ZONE' });
  assert.equal(salesCompareOption({ ...base, is_quotable: false }, scrub).option_ref, null);
});

test('F83 Sales không nhận tên sheet nhưng vẫn biết dòng nào là đường biển', () => {
  const { salesCompareOption, makeNameScrubber } = dist('modules/quote/sales-view');
  const scrub = makeNameScrubber([PARTNER]);
  const base = { service_code: `${PARTNER}_AU_SEA_AU_B`, service_name: 'x', dest_zone: 'ZONE 1', region: 'AU', currency: 'VND', chargeable_weight_kg: 30, fuel_status: 'INCLUDED', is_quotable: true, unquotable_reason: null, export_block_reason: null };
  const sea = salesCompareOption({ ...base, sheet_name: 'SEA AU' }, scrub);
  assert.equal(sea.transport_mode, 'SEA');
  assert.equal('sheet_name' in sea, false);
  assert.equal(salesCompareOption({ ...base, sheet_name: 'TRUCKING AU' }, scrub).transport_mode, 'ROAD');
  assert.equal(salesCompareOption({ ...base, sheet_name: 'AIR AU' }, scrub).transport_mode, 'AIR');
});

test('so sánh/tính giá: cân, kích thước, tên vùng quá lớn bị từ chối thay vì ra "1e+308kg" hay "Infinity"', async () => {
  for (const [field, value] of [['weight_kg', 1e308], ['length_cm', 1e300], ['country', 'A'.repeat(5000)], ['destination_zip', 'Z'.repeat(200)]]) {
    const compare = await call('ops1', 'POST', '/api/v1/quotes/compare', { ...ASK, [field]: value });
    assert.equal(compare.status, 400, `compare ${field}`);
    const simulate = await call('ops1', 'POST', '/api/v1/quotes/simulate', { region: 'USA', [field]: value, weight_kg: field === 'weight_kg' ? value : 2 });
    assert.equal(simulate.status, 400, `simulate ${field}`);
  }
  // Mức thật lớn nhất vẫn nhận
  assert.notEqual((await call('ops1', 'POST', '/api/v1/quotes/compare', { ...ASK, weight_kg: 100000 })).status, 400);
});

test('D3/D10: danh sách bảng trả số câu bắt buộc còn mở, cùng cách đếm với cổng chặn duyệt', async () => {
  const question = (id, extra) => ({
    id, batchId: 'b1', questionKey: id, category: 'OTHER', severity: 'BLOCKER', targetSheet: 'ZETA AIR', questionVi: 'Câu TEST?',
    suggestedOptionsJson: '[]', status: 'OPEN', createdAt: '2026-12-26 00:00:00', ...extra,
  });
  await prisma.clarificationQuestion.createMany({ data: [
    question('Q_BLOCKER_OPEN'),
    question('Q_BLOCKER_NO_SHEET', { targetSheet: null }),
    question('RULE_ROUNDING:ZETA AIR', { severity: 'RECOMMENDED' }),
    question('RULE_ROUNDING:', { severity: 'RECOMMENDED', targetSheet: '' }),
    question('Q_RECOMMENDED', { severity: 'RECOMMENDED' }),
    question('Q_BLOCKER_ANSWERED', { status: 'ANSWERED' }),
  ] });
  const res = await call('ops1', 'GET', '/api/v1/intake/batches');
  assert.equal(res.status, 200);
  assert.equal(res.body.find((b) => b.id === 'b1').open_question_count, 3);
  await prisma.clarificationQuestion.deleteMany({ where: { batchId: 'b1' } });
  assert.equal((await call('ops1', 'GET', '/api/v1/intake/batches')).body.find((b) => b.id === 'b1').open_question_count, 0);
});

test('F237: Tính giá không ra được giá thì câu lỗi gửi Sales không lộ mã dịch vụ / tên đại lý; Ops vẫn thấy đủ', async () => {
  const cmp = await call('sale1', 'POST', '/api/v1/quotes/compare', ASK);
  const ref = cmp.body.options[0].option_ref;
  // Bảng hết hạn trước ngày gửi hỏi: không có bảng nào áp dụng
  await prisma.candidateBatch.update({ where: { id: 'b1' }, data: { effectiveTo: '2001-01-01' } });
  try {
    const sales = await call('sale1', 'POST', '/api/v1/quotes/simulate', { option_ref: ref, weight_kg: 5, markup_percent: 30, ship_date: '2002-01-01' });
    assert.equal(sales.status, 404);
    assert.match(sales.body.message, /Không có bảng cước đang áp dụng ngày 01\/01\/2002 cho dịch vụ này\./);
    assert.doesNotMatch(sales.body.message, /chọn đúng bảng/);
    assertNoCost(sales.text, []);
    const ops = await call('ops1', 'POST', '/api/v1/quotes/simulate', { service_code: 'ZETA_AIR_US', region: 'USA', weight_kg: 5, ship_date: '2002-01-01' });
    assert.equal(ops.status, 404);
    assert.match(ops.body.message, /ZETA_AIR_US/);
  } finally {
    await prisma.candidateBatch.update({ where: { id: 'b1' }, data: { effectiveTo: null } });
  }
});

test('F237: lỗi đã che vẫn giữ dạng { statusCode, message } (bộ lọc lỗi chung gửi nguyên getResponse())', () => {
  const { salesSimulateError } = dist('modules/quote/sales-view');
  const { NotFoundException } = require('@nestjs/common');
  const out = salesSimulateError(new NotFoundException('Không có bảng cước đang áp dụng ngày 01/01/2002 cho dịch vụ ZETA_AIR_US. Muốn tính thử trên bảng chưa duyệt, hãy chọn đúng bảng đó.'), 'ZETA_AIR_US', (t) => t);
  assert.equal(out.getStatus(), 404);
  assert.deepEqual(out.getResponse(), { statusCode: 404, message: 'Không có bảng cước đang áp dụng ngày 01/01/2002 cho dịch vụ này.' });
});

test('F271: tầng mức lời đã có vẫn sửa được dù tuyến không còn dòng giá nào; tạo tầng mới cho tuyến đó thì vẫn bị chặn', async () => {
  await prisma.pricingPolicy.create({ data: { id: 'pp-f271', customerId: null, region: 'TUYEN_CU_TEST', markupPercent: 25, updatedBy: 'TEST' } });
  try {
    const edit = await call('quantri', 'PUT', '/api/v1/pricing-policies', { region: 'TUYEN_CU_TEST', markup_percent: 30 });
    assert.equal(edit.status, 200, JSON.stringify(edit.body));
    assert.equal((await prisma.pricingPolicy.findUnique({ where: { id: 'pp-f271' } })).markupPercent, 30);
    const fresh = await call('quantri', 'PUT', '/api/v1/pricing-policies', { region: 'TUYEN_MOI_TEST', markup_percent: 30 });
    assert.equal(fresh.status, 400);
  } finally {
    await prisma.pricingPolicy.deleteMany({ where: { id: 'pp-f271' } });
  }
});

test('F282: sửa mức lời của tầng có sẵn mà không gửi ghi chú thì giữ ghi chú cũ; gửi chuỗi rỗng thì xoá', async () => {
  await prisma.pricingPolicy.create({ data: { id: 'pp-f282', customerId: null, region: 'TUYEN_GHI_CHU_TEST', markupPercent: 25, note: 'Ghi chú TEST', updatedBy: 'TEST' } });
  try {
    const keep = await call('quantri', 'PUT', '/api/v1/pricing-policies', { region: 'TUYEN_GHI_CHU_TEST', markup_percent: 18 });
    assert.equal(keep.status, 200, JSON.stringify(keep.body));
    const row = await prisma.pricingPolicy.findUnique({ where: { id: 'pp-f282' } });
    assert.deepEqual([row.markupPercent, row.note], [18, 'Ghi chú TEST']);
    await call('quantri', 'PUT', '/api/v1/pricing-policies', { region: 'TUYEN_GHI_CHU_TEST', markup_percent: 18, note: 'Mới TEST' });
    assert.equal((await prisma.pricingPolicy.findUnique({ where: { id: 'pp-f282' } })).note, 'Mới TEST');
    await call('quantri', 'PUT', '/api/v1/pricing-policies', { region: 'TUYEN_GHI_CHU_TEST', markup_percent: 18, note: '' });
    assert.equal((await prisma.pricingPolicy.findUnique({ where: { id: 'pp-f282' } })).note, null);
  } finally {
    await prisma.pricingPolicy.deleteMany({ where: { id: 'pp-f282' } });
  }
});

test('F283: xoá ghi chú theo mã tầng: giữ mức lời người khác vừa đổi, tầng đã xoá thì 404 chứ không tạo lại', async () => {
  await prisma.pricingPolicy.create({ data: { id: 'pp-f283', customerId: null, region: 'TUYEN_XOA_GHI_CHU_TEST', markupPercent: 25, note: 'Ghi chú TEST', updatedBy: 'TEST' } });
  try {
    // Người khác đổi 25% → 30% sau khi màn của mình đã tải
    await call('quantri', 'PUT', '/api/v1/pricing-policies', { region: 'TUYEN_XOA_GHI_CHU_TEST', markup_percent: 30 });
    assert.equal((await call('sale1', 'DELETE', '/api/v1/pricing-policies/pp-f283/note')).status, 403);
    await prisma.pricingPolicy.update({ where: { id: 'pp-f283' }, data: { updatedAt: new Date('2026-01-01T00:00:00Z') } });
    const cleared = await call('quantri', 'DELETE', '/api/v1/pricing-policies/pp-f283/note');
    assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
    assert.deepEqual([cleared.body.markup_percent, cleared.body.note], [30, null]);
    const row = await prisma.pricingPolicy.findUnique({ where: { id: 'pp-f283' } });
    assert.deepEqual([row.markupPercent, row.note, row.updatedBy], [30, null, 'quantri']);
    // Cột "Sửa lần cuối" phải đổi theo lần xoá ghi chú
    assert.ok(row.updatedAt > new Date('2026-06-01T00:00:00Z'), String(row.updatedAt));
    await prisma.pricingPolicy.delete({ where: { id: 'pp-f283' } });
    const gone = await call('quantri', 'DELETE', '/api/v1/pricing-policies/pp-f283/note');
    assert.equal(gone.status, 404);
    assert.match(gone.body.message, /có thể vừa bị xóa/);
    assert.equal(await prisma.pricingPolicy.count({ where: { region: 'TUYEN_XOA_GHI_CHU_TEST' } }), 0);
  } finally {
    await prisma.pricingPolicy.deleteMany({ where: { id: 'pp-f283' } });
  }
});
