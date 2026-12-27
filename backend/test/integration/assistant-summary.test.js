// Trợ lý bảng giá: "còn mấy việc" phải trùng đúng với điều kiện duyệt; đếm giá đổi; bảng sắp hết hạn.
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
const { summarizeDiff } = dist('modules/candidate/price-change');

let temp, prisma, service;
before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-assistant-'));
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

let seq = 0;
async function seed({ partner = `P${++seq}`, status = 'PENDING_REVIEW', version = 1, effectiveTo = null, effectiveFrom = null, rows = [] } = {}) {
  const id = `b-${++seq}`;
  const now = '2026-12-01 00:00:00';
  await prisma.sourceReceipt.create({ data: {
    id: `r-${id}`, receiptCode: `R-${id}`, partnerId: partner, partnerName: `Đại lý ${partner}`, channel: 'TEST', receivedAt: now,
    sourceFilename: `${id}.xlsx`, fileSha256: id, fileSizeBytes: 1, intakeStatus: 'RECEIVED',
  } });
  await prisma.candidateBatch.create({ data: {
    id, receiptId: `r-${id}`, batchCode: id, versionNumber: version, batchStatus: status, parserVersion: '{}', createdAt: now,
    totalRowsExtracted: rows.length, effectiveTo, effectiveFrom,
  } });
  for (const [n, r] of rows.entries()) {
    await prisma.candidateItem.create({ data: {
      id: `${id}-i${n}`, batchId: id, rowSequence: n + 1, partnerId: partner, carrierCode: 'X', serviceCode: 'S', serviceName: 'S',
      serviceType: 'FLAT', regionCode: 'USA', destZone: r.zone ?? 'Z1', weightFrom: r.from ?? 0, weightTo: r.to ?? 1, baseRate: r.rate,
      fuelStatus: r.fuel ?? 'INCLUDED', vatStatus: r.vat ?? 'INCLUDED', vatRatePercent: null,
      sourceSheetIndex: 0, sourceSheetName: 'GIA', sourceCellAddress: `B${n + 2}`, sourceRowIndex: n + 2, sourceColIndex: 2,
    } });
  }
  return { id, partner };
}

test('"còn mấy việc" trùng với điều kiện duyệt: báo đúng việc, duyệt bị chặn cùng lời; xong việc thì duyệt được', async () => {
  const b = await seed({ rows: [{ rate: 100000, vat: 'UNKNOWN' }, { rate: 120000, from: 1, to: 2 }] });
  const before = await service.getAssistantSummary(b.id);
  assert.equal(before.ready_to_approve, false);
  assert.deepEqual(before.blockers.map((x) => x.code), ['UNVERIFIED_TAX']);
  assert.equal(before.blockers[0].count, 1);
  assert.equal(before.diff, null, 'đại lý lần đầu: không có bản để so');
  await assert.rejects(service.approveBatch(b.id, 'An'), (err) => err.message === before.blockers[0].message);

  await prisma.candidateItem.updateMany({ where: { batchId: b.id }, data: { vatStatus: 'INCLUDED' } });
  const after = await service.getAssistantSummary(b.id);
  assert.deepEqual(after.blockers, []);
  assert.equal(after.ready_to_approve, true);
  const approved = await service.approveBatch(b.id, 'An');
  assert.equal(approved.status, 'APPROVED');
  assert.equal((await service.getAssistantSummary(b.id)).ready_to_approve, false, 'đã duyệt thì không còn "sẵn sàng duyệt"');
});

test('câu quy tắc tính giá của sheet (làm tròn cân) còn mở thì chặn duyệt và được đếm như câu bắt buộc', async () => {
  const b = await seed({ rows: [{ rate: 100000 }] });
  const q = (key, severity, targetSheet) => prisma.clarificationQuestion.create({ data: {
    id: `${b.id}-${key}`, batchId: b.id, questionKey: key, category: 'PRICING_RULE', severity, targetSheet, questionVi: '?',
    suggestedOptionsJson: '[]', status: 'OPEN', createdAt: '2026-12-01 00:00:00',
  } });
  await q('RULE_WEIGHT_STEP:GIA', 'RECOMMENDED', 'GIA');
  await q('AI_AUDIT:GIA_NOTE', 'RECOMMENDED', 'GIA');
  const s = await service.getAssistantSummary(b.id);
  assert.deepEqual(s.blockers.map((x) => [x.code, x.count]), [['OPEN_QUESTIONS', 1]], 'câu quy tắc tính là 1 câu bắt buộc; điểm AI nên xem thì không');
  assert.equal(s.reading.ai_questions, 1);
  assert.equal(s.reading.ai_required_questions, 0);
  await assert.rejects(service.approveBatch(b.id, 'An'), (err) => err.message === s.blockers[0].message);

  await prisma.clarificationQuestion.update({ where: { id: `${b.id}-RULE_WEIGHT_STEP:GIA` }, data: { status: 'ANSWERED' } });
  assert.equal((await service.getAssistantSummary(b.id)).ready_to_approve, true, 'trả lời câu quy tắc xong thì duyệt được; điểm nên xem không chặn');
});

test('dòng thiếu thuế nói đúng thứ còn thiếu: chỉ PPXD thì không nhắc VAT', async () => {
  const b = await seed({ rows: [{ rate: 1, fuel: 'UNKNOWN' }, { rate: 2, from: 1, to: 2, fuel: 'UNKNOWN' }] });
  const tax = (await service.getAssistantSummary(b.id)).blockers.find((x) => x.code === 'UNVERIFIED_TAX');
  assert.deepEqual(tax.tax, { fuel_rows: 2, vat_rows: 0 });
  assert.match(tax.message, /chưa xác minh PPXD\./);
  assert.doesNotMatch(tax.message, /VAT/);
});

test('bảng không có dòng giá: báo chặn và duyệt từ chối cùng lời', async () => {
  const b = await seed({ rows: [] });
  const s = await service.getAssistantSummary(b.id);
  assert.deepEqual(s.blockers.map((x) => x.code), ['NO_ROWS']);
  await assert.rejects(service.approveBatch(b.id, 'An'), (err) => err.message === s.blockers[0].message);
});

test('đếm giá đổi so với bản đang dùng; giá đổi vẫn phải xác nhận dù không tăng mạnh', async () => {
  const partner = 'DIFF';
  await seed({ partner, status: 'ACTIVE', rows: [
    { rate: 100, zone: 'A' }, { rate: 100, zone: 'B' }, { rate: 100, zone: 'C' }, { rate: 100, zone: 'D' }, { rate: 100, zone: 'MAT' },
  ] });
  const b = await seed({ partner, version: 2, rows: [
    { rate: 100, zone: 'A' }, { rate: 110, zone: 'B' }, { rate: 125, zone: 'C' }, { rate: 90, zone: 'D' }, { rate: 70, zone: 'MOI' },
  ] });
  const s = await service.getAssistantSummary(b.id);
  assert.equal(s.diff.baseline_version, 1);
  assert.deepEqual(
    { same: s.diff.same, up: s.diff.up, up_strong: s.diff.up_strong, down: s.diff.down, added: s.diff.added, removed: s.diff.removed },
    { same: 1, up: 2, up_strong: 1, down: 1, added: 1, removed: 1 },
  );
  assert.equal(s.diff.strong_threshold_percent, 20);
  assert(s.blockers.some((x) => x.code === 'UNCONFIRMED_FINDINGS'), 'giá đổi chưa ai xác nhận thì chưa duyệt được');
});

test('đổi loại tiền thì đếm riêng, không so hơn kém', () => {
  const row = (rate, currency) => ({ sourceSheetName: 'S', serviceCode: 'X', regionCode: 'R', destZone: 'Z', weightFrom: 0, weightTo: 1, rateUnit: null, baseRate: rate, currency, sourceCellAddress: 'A1' });
  const c = summarizeDiff([row(10, 'USD')], [row(200000, 'VND')]);
  assert.equal(c.currency_changed, 1);
  assert.equal(c.down + c.up + c.same, 0);
  assert.equal(summarizeDiff([row(10, null)], [row(10, 'VND')]).same, 1, 'trống coi là VND');
});

test('câu tự trả lời theo ghi nhớ của đại lý được đếm', async () => {
  const b = await seed({ rows: [{ rate: 1 }] });
  const q = (id, answeredBy) => prisma.clarificationQuestion.create({ data: {
    id, batchId: b.id, questionKey: id, category: 'VAT', severity: 'BLOCKER', questionVi: 'VAT?', suggestedOptionsJson: '[]',
    status: 'ANSWERED', answerRaw: 'Đã gồm', answeredBy, answeredAt: '2026-12-01T00:00:00.000Z', createdAt: '2026-12-01 00:00:00',
  } });
  await q(`${b.id}-q1`, 'An · theo SKILL-P-V1');
  await q(`${b.id}-q2`, 'An');
  assert.equal((await service.getAssistantSummary(b.id)).autofilled_answers, 1);
});

test('bảng sắp hết hạn trong 7 ngày và đã hết hạn được liệt kê; còn xa hoặc không hạn thì không', async () => {
  await prisma.candidateBatch.updateMany({ where: { batchStatus: 'ACTIVE' }, data: { batchStatus: 'SUPERSEDED' } });
  await seed({ partner: 'SAP', status: 'ACTIVE', effectiveTo: '2026-12-19', rows: [{ rate: 1 }] });
  await seed({ partner: 'HET', status: 'ACTIVE', effectiveTo: '2026-12-10', rows: [{ rate: 1 }] });
  await seed({ partner: 'XA', status: 'ACTIVE', effectiveTo: '2027-02-01', rows: [{ rate: 1 }] });
  await seed({ partner: 'KHONGHAN', status: 'ACTIVE', rows: [{ rate: 1 }] });
  await seed({ partner: 'NHAP', status: 'PENDING_REVIEW', effectiveTo: '2026-12-18', rows: [{ rate: 1 }] });
  const list = await service.listExpiringTables(7, '2026-12-16');
  assert.deepEqual(list.map((r) => [r.partner_name, r.expired, r.days_left]), [
    ['Đại lý HET', true, -6],
    ['Đại lý SAP', false, 3],
  ]);
});

test('F254: bảng sắp hết hạn có bảng hẹn ngày cùng đại lý áp dụng ngay hôm sau thì kèm successor; lệch ngày hay khác đại lý thì không', async () => {
  await prisma.candidateBatch.updateMany({ where: { batchStatus: { in: ['ACTIVE', 'SCHEDULED'] } }, data: { batchStatus: 'SUPERSEDED' } });
  await seed({ partner: 'NOI', status: 'ACTIVE', effectiveTo: '2026-12-31', rows: [{ rate: 1 }] });
  const next = await seed({ partner: 'NOI', status: 'SCHEDULED', effectiveFrom: '2027-01-01', rows: [{ rate: 1 }] });
  await seed({ partner: 'LECH', status: 'ACTIVE', effectiveTo: '2026-12-31', rows: [{ rate: 1 }] });
  await seed({ partner: 'LECH', status: 'SCHEDULED', effectiveFrom: '2027-01-05', rows: [{ rate: 1 }] });
  await seed({ partner: 'KHAC', status: 'ACTIVE', effectiveTo: '2026-12-31', rows: [{ rate: 1 }] });
  const list = await service.listExpiringTables(7, '2026-12-27');
  const by = Object.fromEntries(list.map((r) => [r.partner_name, r.successor]));
  assert.deepEqual(by['Đại lý NOI'], { batch_id: next.id, batch_code: next.id, effective_from: '2027-01-01', source_filename: `${next.id}.xlsx` });
  assert.equal(by['Đại lý LECH'], null);
  assert.equal(by['Đại lý KHAC'], null);
});

test('F268: bảng hẹn ngày nối tiếp nhưng khác dịch vụ (khác sheet giá) không được tính là bảng thay', async () => {
  await prisma.candidateBatch.updateMany({ where: { batchStatus: { in: ['ACTIVE', 'SCHEDULED'] } }, data: { batchStatus: 'SUPERSEDED' } });
  const old = await seed({ partner: 'HAIDV', status: 'ACTIVE', effectiveTo: '2026-12-31', rows: [{ rate: 1 }] });
  const next = await seed({ partner: 'HAIDV', status: 'SCHEDULED', effectiveFrom: '2027-01-01', rows: [{ rate: 1 }] });
  await prisma.candidateItem.updateMany({ where: { batchId: next.id }, data: { sourceSheetName: 'DICH VU KHAC' } });
  const list = await service.listExpiringTables(7, '2026-12-27');
  assert.equal(list.find((r) => r.batch_id === old.id).successor, null);
});
