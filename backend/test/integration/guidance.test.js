// Tài liệu hướng dẫn tải lên: đúng phạm vi, chỉ bản đã bật, không bao giờ là nguồn giá.
// Dùng SQLite tạm; AI được thay bằng bản giả, không gọi mạng.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
require('ts-node').register({ project: path.join(root, 'tsconfig.json'), transpileOnly: true });
require('tsconfig-paths').register({ baseUrl: root, paths: {
  '@domain/*': ['src/domain/*'], '@modules/*': ['src/modules/*'],
  '@infrastructure/*': ['src/infrastructure/*'],
} });
const { PrismaService } = require('../../src/infrastructure/prisma/prisma.service');
const { GuidanceService } = require('../../src/modules/guidance/guidance.service');
const { guidanceBlock, AiGatewayService } = require('../../src/infrastructure/ai-gateway/ai-gateway.service');
const { dropAmountsFromGuidance } = require('../../src/modules/parser/guidance-guard');

let temp, prisma, guidance;
const noAi = { summarizeGuidance: async () => null };
before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-guidance-'));
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').replace(/\\/g, '/')}` } } });
  await prisma.$connect();
  guidance = new GuidanceService(prisma, noAi);
});
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

const make = (title, content, partner) =>
  guidance.create({ title, content, scope: partner ? 'PARTNER' : 'GLOBAL', partner_name: partner });

test('bản nháp không được dùng; bật rồi mới dùng', async () => {
  const doc = await make('Chung', 'Đọc kỹ chân bảng.');
  assert.equal(doc.status, 'DRAFT');
  assert.equal((await guidance.resolveForPartner('MKLOG')).text, '');
  await guidance.update(doc.id, { status: 'ACTIVE' });
  const resolved = await guidance.resolveForPartner('MKLOG');
  assert.match(resolved.text, /Đọc kỹ chân bảng/);
  assert.deepEqual(resolved.used.map((u) => [u.title, u.version]), [['Chung', 1]]);
});

test('bản riêng chỉ đi với đúng nhà cung cấp, đứng sau bản chung', async () => {
  const own = await make('Cách đọc', 'THCN nghĩa là quá khổ.', 'MKLOG');
  await guidance.update(own.id, { status: 'ACTIVE' });
  const mine = await guidance.resolveForPartner('MKLOG');
  assert(mine.text.indexOf('Đọc kỹ chân bảng') < mine.text.indexOf('THCN'));
  assert.doesNotMatch((await guidance.resolveForPartner('KANGO')).text, /THCN/);
});

test('bản mới thay bản cũ khi bật; bản đang dùng không xóa được', async () => {
  const v2 = await make('Chung', 'Đọc kỹ chân bảng, bản hai.');
  assert.equal(v2.version, 2);
  await guidance.update(v2.id, { status: 'ACTIVE' });
  const rows = (await guidance.list()).filter((r) => r.title === 'Chung');
  assert.deepEqual(rows.map((r) => [r.version, r.status]), [[2, 'ACTIVE'], [1, 'ARCHIVED']]);
  await assert.rejects(() => guidance.remove(v2.id), /Hãy tắt/);
});

test('tải tài liệu dài không gửi gì ra ngoài; chỉ gửi khi bấm tóm tắt, và không tự lưu', async () => {
  const sent = [];
  const spy = new GuidanceService(prisma, { summarizeGuidance: async (text) => (sent.push(text.length), 'Gợi ý.') });
  const doc = await spy.create({ title: 'Dài', content: 'x'.repeat(70000), scope: 'GLOBAL' });
  assert.deepEqual(sent, []);
  assert.equal(doc.brief, '');
  await assert.rejects(() => spy.update(doc.id, { status: 'ACTIVE' }), /tóm tắt/);
  const suggestion = await spy.suggestBrief(doc.id);
  assert.deepEqual([sent, suggestion.brief, suggestion.skipped_chars], [[60000], 'Gợi ý.', 10000]);
  assert.equal((await spy.get(doc.id)).brief, '');
  await assert.rejects(() => guidance.suggestBrief(doc.id), /chưa tóm tắt được/);
});

test('tên hiển thị quy về đúng mã dùng khi đọc file; tên gần giống bị hỏi lại', async () => {
  const doc = await make('Theo tên', 'EAS là vùng sâu.', 'KANGO LOGISTICS');
  assert.equal(doc.partner_id, 'KANGO');
  await guidance.update(doc.id, { status: 'ACTIVE' });
  assert.match((await guidance.resolveForPartner('KANGO')).text, /EAS/);
  await assert.rejects(() => make('Lạ', 'a', 'M K Log'), /gần giống/);
  assert((await guidance.partners()).some((p) => p.id === 'MKLOG'));
});

test('không bật được quá sức chứa, nên không bản nào bị bỏ lặng lẽ', async () => {
  const a = await make('To 1', 'a'.repeat(4000), 'SPT');
  const b = await make('To 2', 'b'.repeat(4000), 'SPT');
  await guidance.update(a.id, { status: 'ACTIVE' });
  await assert.rejects(() => guidance.update(b.id, { status: 'ACTIVE' }), /Vượt sức chứa/);
  const resolved = await guidance.resolveForPartner('SPT');
  const active = (await guidance.list()).filter(
    (r) => r.status === 'ACTIVE' && (r.scope === 'GLOBAL' || r.partner_id === 'SPT'),
  );
  assert.equal(resolved.used.length, active.length);
});

test('tải đồng thời không tạo hai bản cùng số phiên bản', async () => {
  const results = await Promise.allSettled([1, 2, 3].map(() => make('Đua', 'nội dung')));
  const rows = (await guidance.list()).filter((r) => r.title === 'Đua');
  assert.equal(new Set(rows.map((r) => r.version)).size, rows.length);
  assert(results.filter((r) => r.status === 'rejected').every((r) => /vừa được người khác/.test(r.reason.message)));
});

test('từ chối file rỗng, file nhị phân và bản riêng không chọn nhà cung cấp', async () => {
  await assert.rejects(() => make('A', '   '), /không có nội dung/);
  await assert.rejects(() => make('A', 'PK\u0000\u0003'), /văn bản/);
  await assert.rejects(() => guidance.create({ title: 'A', content: 'b', scope: 'PARTNER' }), /nhà cung cấp/);
});

test('số tiền chỉ có trong hướng dẫn bị bỏ, số có trong sheet được giữ', () => {
  const rules = [
    { name_vi: 'Quá khổ', amount: 800000, condition_summary: 'a' },
    { name_vi: 'Pin', amount: 300000, condition_summary: 'b' },
  ];
  dropAmountsFromGuidance(rules, 'Thường phí quá khổ là 800.000/kiện, pin 300k', 'A5: Hàng pin phụ thu 300,000/Bill');
  assert.deepEqual(rules.map((r) => r.amount), [null, 300000]);
  assert.match(rules[0].condition_summary, /chỉ có trong tài liệu hướng dẫn/);
});

test('hướng dẫn được gửi kèm lời dặn không lấy giá trị, và chỉ khi có nội dung', async () => {
  assert.equal(guidanceBlock(''), '');
  const gateway = Object.create(AiGatewayService.prototype);
  Object.assign(gateway, { apiKey: 'test-key', logger: { log() {}, warn() {}, error() {} } });
  const sent = [];
  const original = global.fetch;
  global.fetch = async (_url, init) => {
    sent.push(JSON.parse(init.body).contents[0].parts[0].text);
    // Response thật như fetch trả về: bộ gọi AI đọc thân trả lời trong giới hạn giờ (F210)
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '[]' }] } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    await gateway.analyzeExcelSheets(
      [{ sheetName: 'S', sampleRowsText: ['R1 | A1:Giá'], extractedItemsCount: 1, extractedRulesCount: 0, needsAiReview: true }],
      'THCN nghĩa là quá khổ.',
    );
  } finally {
    global.fetch = original;
  }
  assert(sent.length > 0);
  assert(sent.every((p) => p.includes('THCN nghĩa là quá khổ.') && p.includes('Không lấy số tiền')));
});
