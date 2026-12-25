// Hai người cùng sửa một dòng cước / cùng trả lời một câu hỏi: người lưu sau không được ghi đè lặng lẽ.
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
const { SkillService } = dist('modules/skill/skill.service');
const { EditItemDto, BulkEditItemsDto } = dist('modules/candidate/candidate.controller');
const { AnswerClarificationDto } = dist('modules/skill/skill.controller');
const { ValidationPipe } = require('@nestjs/common');

let temp, prisma, service;
before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-conflict-'));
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

async function seed() {
  const id = `b-${Math.random().toString(36).slice(2)}`;
  const now = '2026-01-01 00:00:00';
  await prisma.sourceReceipt.create({ data: {
    id: `r-${id}`, receiptCode: `R-${id}`, partnerId: 'P', partnerName: 'P', channel: 'TEST', receivedAt: now,
    sourceFilename: 'a.xlsx', fileSha256: id, fileSizeBytes: 1, intakeStatus: 'RECEIVED',
  } });
  await prisma.candidateBatch.create({ data: {
    id, receiptId: `r-${id}`, batchCode: id, versionNumber: 1, batchStatus: 'PENDING_REVIEW', parserVersion: '{}', createdAt: now,
  } });
  const item = async (n) => (await prisma.candidateItem.create({ data: {
    id: `${id}-i${n}`, batchId: id, rowSequence: n, partnerId: 'P', carrierCode: 'X', serviceCode: 'S', serviceName: 'S',
    serviceType: 'FLAT', regionCode: 'USA', destZone: 'USA', weightFrom: 0.5, weightTo: 30, baseRate: 45000,
    fuelStatus: 'UNKNOWN', vatStatus: 'UNKNOWN', vatRatePercent: null,
    sourceSheetIndex: 0, sourceSheetName: 'GIA', sourceCellAddress: `B${n + 1}`, sourceRowIndex: n + 1, sourceColIndex: 2,
  } })).id;
  return { id, item };
}
const baseRateOf = async (id) => (await prisma.candidateItem.findUnique({ where: { id } })).baseRate;

test('sửa một ô: người sau đang thấy giá cũ thì bị chặn, biết ai vừa sửa và giá mới', async () => {
  const b = await seed();
  const id = await b.item(1);
  // An mở ô thấy 45.000, Bình cũng thấy 45.000
  await service.updateItem(id, { base_rate: 48000, editor_name: 'An', expected: { base_rate: 45000 } });
  await assert.rejects(
    service.updateItem(id, { base_rate: 50000, editor_name: 'Bình', expected: { base_rate: 45000 } }),
    (err) => err.status === 409 && /An sửa lúc/.test(err.message) && /48\.000 đ/.test(err.message) && /Tải lại/.test(err.message),
  );
  assert.equal(await baseRateOf(id), 48000, 'giá của An giữ nguyên');
  // Tải lại thấy 48.000 thì sửa được
  await service.updateItem(id, { base_rate: 50000, editor_name: 'Bình', expected: { base_rate: 48000 } });
  assert.equal(await baseRateOf(id), 50000);
});

test('sửa một ô: không gửi giá trị đang thấy thì vẫn lưu như cũ (công cụ khác gọi)', async () => {
  const b = await seed();
  const id = await b.item(1);
  await service.updateItem(id, { base_rate: 48000 });
  await service.updateItem(id, { base_rate: 49000 });
  assert.equal(await baseRateOf(id), 49000);
});

test('sửa một ô: VAT đổi bởi người khác cũng bị chặn; trống và "chưa rõ" coi như nhau', async () => {
  const b = await seed();
  const id = await b.item(1);
  await prisma.candidateItem.update({ where: { id }, data: { vatStatus: null } });
  // màn hình nhận VAT trống (null) và gửi lại đúng như vậy: không được báo nhầm là bị sửa
  await service.updateItem(id, { vat_status: 'EXCL', vat_rate_percent: 8, editor_name: 'An', expected: { vat_status: null, vat_rate_percent: null } });
  await assert.rejects(
    service.updateItem(id, { vat_status: 'INCLUDED', editor_name: 'Bình', expected: { vat_status: 'UNKNOWN' } }),
    (err) => err.status === 409 && /VAT/.test(err.message) && /chưa gồm/.test(err.message),
  );
  assert.equal((await prisma.candidateItem.findUnique({ where: { id } })).vatStatus, 'EXCL');
});

test('sửa nhiều ô: một dòng đã bị đổi thì không lưu dòng nào, báo đúng dòng', async () => {
  const b = await seed();
  const a1 = await b.item(1);
  const a2 = await b.item(2);
  await service.updateItem(a2, { fuel_status: 'INCLUDED', editor_name: 'An' });
  await assert.rejects(
    service.bulkUpdateItems(b.id, [a1, a2], 'EXCL', 'Bình', undefined, undefined, 20, undefined, undefined, {
      [a1]: { fuel_status: 'UNKNOWN' }, [a2]: { fuel_status: 'UNKNOWN' },
    }),
    (err) => err.status === 409 && /dòng 3, sheet GIA/.test(err.message) && /An sửa lúc/.test(err.message),
  );
  const fuel = async (id) => (await prisma.candidateItem.findUnique({ where: { id } })).fuelStatus;
  assert.equal(await fuel(a1), 'UNKNOWN', 'dòng chưa bị đổi cũng không lưu nửa vời');
  assert.equal(await fuel(a2), 'INCLUDED');
  // Đúng giá trị đang thấy thì lưu cả hai
  await service.bulkUpdateItems(b.id, [a1, a2], 'EXCL', 'Bình', undefined, undefined, 20, undefined, undefined, {
    [a1]: { fuel_status: 'UNKNOWN' }, [a2]: { fuel_status: 'INCLUDED' },
  });
  assert.equal(await fuel(a1), 'EXCL');
  assert.equal(await fuel(a2), 'EXCL');
});

test('trả lời câu hỏi: người sau đang thấy "chưa ai trả lời" thì bị chặn, biết câu trả lời đã có', async () => {
  const skill = new SkillService(prisma, { isConfigured: () => false });
  const b = await seed();
  await b.item(1);
  const question = (await skill.syncAndListClarifications(b.id)).questions.find((q) => q.category === 'EFFECTIVE_DATE');
  assert(question, 'có câu hỏi ngày hiệu lực');
  await skill.answerClarification(b.id, question.id, { payload: { effective_from: '2026-09-28' }, editor_name: 'An', expected_answered_at: null });
  await assert.rejects(
    skill.answerClarification(b.id, question.id, { payload: { effective_from: '2026-10-01' }, editor_name: 'Bình', expected_answered_at: null }),
    (err) => err.status === 409 && /An trả lời lúc \d\d:\d\d \d\d\/\d\d:/.test(err.message) && /Tải lại/.test(err.message),
  );
  assert.equal((await prisma.candidateBatch.findUnique({ where: { id: b.id } })).effectiveFrom, '2026-09-28');
  // Tải lại rồi sửa câu trả lời thì được
  const answeredAt = (await prisma.clarificationQuestion.findUnique({ where: { id: question.id } })).answeredAt;
  await skill.answerClarification(b.id, question.id, { payload: { effective_from: '2026-10-01' }, editor_name: 'Bình', expected_answered_at: answeredAt });
  assert.equal((await prisma.candidateBatch.findUnique({ where: { id: b.id } })).effectiveFrom, '2026-10-01');
});

test('qua lớp kiểm tra đầu vào: giá trị đang thấy không bị cắt mất, null vẫn là null', async () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: false });
  const one = await pipe.transform({ base_rate: 5, expected: { base_rate: 4, vat_status: 'UNKNOWN' } }, { type: 'body', metatype: EditItemDto });
  assert.deepEqual(one.expected, { base_rate: 4, vat_status: 'UNKNOWN' });
  const bulk = await pipe.transform({ fuel_status: 'EXCL', item_ids: ['x'], expected_items: { x: { fuel_status: 'UNKNOWN' } } }, { type: 'body', metatype: BulkEditItemsDto });
  assert.deepEqual(bulk.expected_items, { x: { fuel_status: 'UNKNOWN' } });
  const answer = await pipe.transform({ free_text_answer: 'a', expected_answered_at: null }, { type: 'body', metatype: AnswerClarificationDto });
  assert.ok('expected_answered_at' in answer && answer.expected_answered_at === null);
  const noKey = await pipe.transform({ free_text_answer: 'a' }, { type: 'body', metatype: AnswerClarificationDto });
  assert.equal(noKey.expected_answered_at, undefined);
});

test('N19: giá sửa tay lệch từ ×10 trở lên so với giá đang có thì máy chủ hỏi lại; xác nhận rồi mới lưu', async () => {
  const b = await seed();
  const id = await b.item(1);
  // Gõ thừa một số 0: 45.000 → 450.000
  await assert.rejects(
    service.updateItem(id, { base_rate: 450000, editor_name: 'An' }),
    (err) => err.status === 400 && /bất thường/.test(err.message) && /450\.000/.test(err.message) && /45\.000/.test(err.message),
  );
  assert.equal(await baseRateOf(id), 45000, 'chưa xác nhận thì không đổi gì');
  // Thiếu một số 0: 45.000 → 4.500
  await assert.rejects(service.updateItem(id, { base_rate: 4500 }), (err) => err.status === 400 && /bất thường/.test(err.message));
  assert.equal(await baseRateOf(id), 45000);
  // Lệch dưới ×10 thì lưu như thường
  await service.updateItem(id, { base_rate: 400000 });
  assert.equal(await baseRateOf(id), 400000);
  await service.updateItem(id, { base_rate: 45000 });
  // Xác nhận thì lưu, có lịch sử
  await service.updateItem(id, { base_rate: 450000, editor_name: 'An', confirm_unusual: true });
  assert.equal(await baseRateOf(id), 450000);
  const logs = await prisma.candidateEditLog.findMany({ where: { itemId: id, fieldName: 'base_rate' } });
  assert.ok(logs.some((l) => l.newValue === '450000'));
  // Qua lớp kiểm tra đầu vào: cờ xác nhận không bị cắt
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: false });
  const dto = await pipe.transform({ base_rate: 5, confirm_unusual: true }, { type: 'body', metatype: EditItemDto });
  assert.equal(dto.confirm_unusual, true);
});

test('giờ báo trong lời nhắn là giờ Việt Nam, đọc được cả hai kiểu lưu giờ', () => {
  const { vnShortTime } = dist('modules/candidate/expected-values');
  assert.equal(vnShortTime('2026-12-16 04:05:00'), '11:05 16/12');
  assert.equal(vnShortTime('2026-12-16T04:55:53.323Z'), '11:55 16/12');
  assert.equal(vnShortTime('2026-12-16T20:00:00.000Z'), '03:00 17/12');
});
test('F143: bảng được duyệt trong lúc đang lưu câu trả lời (vd. chờ AI hiểu câu gõ tay) thì không sửa bảng đã duyệt', async () => {
  const skill = new SkillService(prisma, { isConfigured: () => false });
  const b = await seed();
  await b.item(1);
  const question = (await skill.syncAndListClarifications(b.id)).questions.find((q) => q.category === 'EFFECTIVE_DATE');
  await skill.answerClarification(b.id, question.id, { payload: { effective_from: '2026-09-28' }, editor_name: 'An', expected_answered_at: null });
  const answered = await prisma.clarificationQuestion.findUnique({ where: { id: question.id } });
  // Người khác bấm Duyệt đúng sau lúc kiểm trạng thái, trước lúc ghi câu trả lời
  const original = prisma.$transaction;
  let approve = () => prisma.candidateBatch.update({ where: { id: b.id }, data: { batchStatus: 'APPROVED' } });
  prisma.$transaction = async (...args) => {
    if (approve) { const run = approve; approve = null; await run(); }
    return original.apply(prisma, args);
  };
  try {
    await assert.rejects(
      skill.answerClarification(b.id, question.id, { payload: { effective_from: '2026-10-05' }, editor_name: 'Bình', expected_answered_at: answered.answeredAt }),
      (err) => err.status === 409 && /Tải lại/.test(err.message),
    );
  } finally {
    prisma.$transaction = original;
  }
  assert.equal((await prisma.candidateBatch.findUnique({ where: { id: b.id } })).effectiveFrom, '2026-09-28', 'bảng đã duyệt giữ nguyên ngày');
  assert.equal((await prisma.clarificationQuestion.findUnique({ where: { id: question.id } })).answeredBy, 'An');
});
