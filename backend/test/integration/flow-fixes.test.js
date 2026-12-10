// Ngày hiệu lực chỉ tự nhận từ sheet cước; duyệt hàng loạt không duyệt lặng lẽ khoản thiếu dữ liệu.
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
const { CandidateService } = dist('modules/candidate/candidate.service');
const { ExcelParserStrategy } = dist('modules/parser/strategies/excel-parser.strategy');

let temp, prisma, service;
before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-bulk-'));
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  assert(!schema.includes('k33_pricing.db'), 'phải trỏ sang database tạm trước khi db push');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').split(path.sep).join('/')}` } } });
  await prisma.$connect();
  service = new CandidateService(prisma);
});
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

const parse = (prefix) => {
  const tn = path.resolve(root, '../tn');
  const file = fs.readdirSync(tn).find((n) => n.startsWith(prefix) && n.endsWith('.xlsx'));
  return new ExcelParserStrategy().parseWorkbook(fs.readFileSync(path.join(tn, file)), prefix, prefix);
};

test('ngày ở sheet vùng xa không được tự nhận làm ngày hiệu lực bảng giá', () => {
  const result = parse('PARCEL');
  assert.notEqual(result.effectiveFromHint, '2025-06-01');
  assert.equal(result.effectiveFromHint, undefined);
  assert.match(result.effectiveNote, /June 1, 2025/);
});

test('các sheet cước ghi khác ngày nhau thì không tự chọn, nêu đủ để người nhập quyết', () => {
  const result = parse('SPT');
  assert.equal(result.effectiveFromHint, undefined);
  for (const date of ['12/10', '19/10', '07/09/2026']) assert(result.effectiveNote.includes(date), date);
});

test('một ngày duy nhất ghi trên sheet cước vẫn được tự nhận', () => {
  const AdmZip = require('adm-zip');
  const z = new AdmZip();
  const text = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
  z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="AIR US" r:id="rId1"/></sheets></workbook>'));
  z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>
    <row r="1">${text('A1', 'GIÁ ÁP DỤNG TỪ NGÀY 05/03/2026')}</row>
    <row r="2">${text('A2', 'Weight')}${text('B2', 'USA')}</row>
    <row r="3"><c r="A3"><v>1</v></c><c r="B3"><v>200000</v></c></row>
    <row r="4"><c r="A4"><v>2</v></c><c r="B4"><v>300000</v></c></row></sheetData></worksheet>`));
  const result = new ExcelParserStrategy().parseWorkbook(z.toBuffer(), 'P', 'P');
  assert(result.items.length > 0);
  assert.equal(result.effectiveFromHint, '2026-03-05');
});

async function seed(status = 'PENDING_REVIEW') {
  const id = `b-${Math.random().toString(36).slice(2)}`;
  const now = '2026-01-01 00:00:00';
  await prisma.sourceReceipt.create({ data: {
    id: `r-${id}`, receiptCode: `R-${id}`, partnerId: 'P', partnerName: 'P', channel: 'TEST', receivedAt: now,
    sourceFilename: 'a.xlsx', fileSha256: id, fileSizeBytes: 1, intakeStatus: 'RECEIVED',
  } });
  await prisma.candidateBatch.create({ data: {
    id, receiptId: `r-${id}`, batchCode: id, versionNumber: 1, batchStatus: status, parserVersion: '{}', createdAt: now,
  } });
  const rule = async (key, extra) => (await prisma.surchargeRule.create({ data: {
    id: `${id}-${key}`, receiptId: `r-${id}`, partnerId: 'P', ruleCategory: 'COMMODITY', targetRegion: 'ALL',
    commodityNameVi: key, surchargeAmount: 100, surchargeUnit: 'PER_KG', currency: 'VND', ruleStatus: 'NEED_REVIEW',
    effectiveFrom: '2026-01-01', ...extra,
  } })).id;
  return { id, rule };
}
const statusOf = async (id) => (await prisma.surchargeRule.findUnique({ where: { id } })).ruleStatus;

test('duyệt hàng loạt bỏ qua khoản chưa có công thức hoặc không có số tiền, và nói rõ', async () => {
  const batch = await seed();
  const good = await batch.rule('good');
  const empty = await batch.rule('empty', { surchargeAmount: 0 });
  const unsupported = await batch.rule('unsupported', { ruleCategory: 'UNSUPPORTED_RULE' });
  const result = await service.bulkReviewSurchargeRules(batch.id, [good, empty, unsupported], 'APPROVED', 'T');
  assert.equal(result.updated, 1);
  assert.deepEqual(result.skipped.map((s) => s.name).sort(), ['empty', 'unsupported']);
  assert.equal(await statusOf(good), 'APPROVED');
  assert.equal(await statusOf(empty), 'NEED_REVIEW');
  assert.equal(await statusOf(unsupported), 'NEED_REVIEW');
  assert.equal((await service.bulkReviewSurchargeRules(batch.id, [empty, unsupported], 'HOLD', 'T')).updated, 2);
});

test('khoản của bảng khác hoặc bảng đã chốt thì từ chối cả lô, không ghi gì', async () => {
  const mine = await seed();
  const other = await seed();
  const a = await mine.rule('a');
  const b = await other.rule('b');
  await assert.rejects(service.bulkReviewSurchargeRules(mine.id, [a, b], 'APPROVED'), /không thuộc/);
  assert.equal(await statusOf(a), 'NEED_REVIEW');
  const locked = await seed('APPROVED');
  const c = await locked.rule('c');
  await assert.rejects(service.bulkReviewSurchargeRules(locked.id, [c], 'HOLD'), /đã khóa/);
  assert.equal(await statusOf(c), 'NEED_REVIEW');
});

test('chọn ngày hiệu lực: ngày thật được ghi, ngày không tồn tại bị từ chối', async () => {
  const { SkillService } = dist('modules/skill/skill.service');
  const skill = new SkillService(prisma, { isConfigured: () => false });
  const batch = await seed();
  const question = (await skill.syncAndListClarifications(batch.id)).questions.find((q) => q.category === 'EFFECTIVE_DATE');
  const send = (effective_from) => skill.answerClarification(batch.id, question.id, { payload: { effective_from } });
  const saved = async () => (await prisma.candidateBatch.findUnique({ where: { id: batch.id } })).effectiveFrom;
  await assert.rejects(send('2026-02-30'), /hợp lệ/);
  await assert.rejects(send('28/09/2026'), /hợp lệ/);
  assert.equal(await saved(), null);
  await send('2026-09-28');
  assert.equal(await saved(), '2026-09-28');
});
