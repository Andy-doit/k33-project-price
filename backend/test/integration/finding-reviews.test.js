// Đánh dấu "đã kiểm": chỉ bản đang mở, chỉ cảnh báo có thật, hoàn tác được, bản chỉnh sửa mang theo.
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
const { findingKey } = dist('domain/finding-key');
const { encodeParserMeta } = dist('modules/intake/intake.service');

const finding = { code: 'PRICE_DROP', severity: 'WARNING', sheetName: 'AIR', cellAddress: 'F36', titleVi: 't', detailVi: 'd' };
const key = findingKey(finding);
let temp, prisma, service;

before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-review-'));
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  assert(!schema.includes('k33_pricing.db'), 'phải trỏ sang database tạm trước khi db push');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').split(path.sep).join('/')}` } } });
  await prisma.$connect();
  service = new CandidateService(prisma);
  await prisma.sourceReceipt.create({ data: { id: 'r1', receiptCode: 'R1', partnerId: 'p', partnerName: 'P', channel: 'UPLOAD', receivedAt: 'x', sourceFilename: 'a.xlsx', fileSha256: 's', fileSizeBytes: 1, intakeStatus: 'RECEIVED' } });
  await prisma.candidateBatch.create({ data: { id: 'b1', receiptId: 'r1', batchCode: 'B1', parserVersion: encodeParserMeta({ ingestionMode: 'RULE_ONLY_NO_AI', aiUsed: false, aiStatus: 'MISSING_KEY', validatorFindings: [finding] }) } });
});
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

const count = (batchId) => prisma.findingReview.count({ where: { batchId } });

test('đánh dấu hai lần chỉ lưu một, hoàn tác thì hết', async () => {
  await service.setFindingReviews('b1', [key, key], true);
  await service.setFindingReviews('b1', [key], true);
  assert.equal(await count('b1'), 1);
  await service.setFindingReviews('b1', [key], false);
  assert.equal(await count('b1'), 0);
});

test('cảnh báo lạ bị từ chối, không lưu gì', async () => {
  await assert.rejects(service.setFindingReviews('b1', [key, 'bịa'], true), /không thuộc bảng giá/);
  assert.equal(await count('b1'), 0);
});

test('bản chỉnh sửa mang theo đánh dấu; bản đã khóa không sửa được', async () => {
  await service.setFindingReviews('b1', [key], true);
  await service.cloneRevision('b1');
  const clone = await prisma.candidateBatch.findFirst({ where: { id: { not: 'b1' } } });
  assert.equal(await count(clone.id), 1);
  await prisma.candidateBatch.update({ where: { id: 'b1' }, data: { batchStatus: 'ACTIVE' } });
  await assert.rejects(service.setFindingReviews('b1', [key], false), /đã khóa/);
  assert.equal(await count('b1'), 1);
});

test('giá bất thường chưa xác nhận thì không chốt duyệt được; xác nhận rồi thì được', async () => {
  await prisma.candidateBatch.create({ data: { id: 'b3', receiptId: 'r1', batchCode: 'B3', totalRowsExtracted: 1, parserVersion: encodeParserMeta({ ingestionMode: 'RULE_ONLY_NO_AI', aiUsed: false, aiStatus: 'MISSING_KEY', validatorFindings: [finding] }) } });
  await assert.rejects(service.approveBatch('b3'), /chưa xác nhận/);
  assert.equal((await prisma.candidateBatch.findUnique({ where: { id: 'b3' } })).batchStatus, 'PENDING_REVIEW');
  await service.setFindingReviews('b3', [key], true);
  assert.equal((await service.approveBatch('b3')).status, 'APPROVED');
});
