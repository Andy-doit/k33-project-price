// Bảng giá hẹn ngày (SCHEDULED) tự lên dùng khi tới ngày hiệu lực theo giờ Việt Nam,
// thay đúng các bảng người duyệt đã chọn thay lúc hẹn. Chạy trên bản build (dist), SQLite tạm.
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
const { NotificationService } = dist('modules/notification/notification.service');
const { vnToday } = dist('domain/vn-date');
const { QuoteService } = dist('modules/quote/quote.service');

let temp, prisma, service;

const receipt = (id, partnerId) => prisma.sourceReceipt.create({ data: {
  id, receiptCode: id, partnerId, partnerName: `Đại lý ${partnerId}`, channel: 'UPLOAD', receivedAt: '2026-12-01',
  sourceFilename: `${id}.xlsx`, fileSha256: id, fileSizeBytes: 1, intakeStatus: 'DONE',
} });
const batch = (id, receiptId, data) => prisma.candidateBatch.create({ data: {
  id, receiptId, batchCode: id, parserVersion: 'test', reviewedBy: 'Người duyệt', ...data,
} });
const rule = (id, receiptId, partnerId, ruleStatus) => prisma.surchargeRule.create({ data: {
  id, receiptId, partnerId, ruleCategory: 'MANDATORY_FEE', targetRegion: 'ALL', surchargeAmount: 1000,
  surchargeUnit: 'PER_SHIPMENT', ruleStatus,
} });
const statusOf = async (id) => (await prisma.candidateBatch.findUnique({ where: { id } })).batchStatus;

before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-sched-'));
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

test('"hôm nay" theo giờ Việt Nam: 0h–7h sáng giờ VN vẫn là hôm qua theo UTC', () => {
  assert.equal(vnToday(new Date('2027-01-09T16:59:59Z')), '2027-01-09');
  assert.equal(vnToday(new Date('2027-01-09T17:00:00Z')), '2027-01-10');
});

test('bảng hẹn ngày lên dùng đúng 0h giờ VN và thay bảng cũ đã chọn thay, kèm quy tắc phụ phí', async () => {
  await receipt('R-OLD', 'P1');
  await receipt('R-NEW', 'P1');
  await batch('B-OLD', 'R-OLD', { batchStatus: 'ACTIVE', effectiveFrom: '2026-12-01' });
  await batch('B-NEW', 'R-NEW', { batchStatus: 'APPROVED', effectiveFrom: '2027-01-10' });
  await rule('RULE-OLD', 'R-OLD', 'P1', 'ACTIVE');
  await rule('RULE-NEW', 'R-NEW', 'P1', 'APPROVED');

  // Kích hoạt bằng tay khi ngày hiệu lực còn ở tương lai: xếp lịch, bảng cũ hết hạn ngày trước đó
  const res = await service.activateBatch('B-NEW', 'Ops', 'REPLACE_ALL');
  assert.equal(res.status, 'SCHEDULED');
  assert.doesNotMatch(res.handoff_message, /\b(ACTIVE|APPROVED|SUPERSEDED|SCHEDULED|P0)\b/);
  assert.equal((await prisma.candidateBatch.findUnique({ where: { id: 'B-OLD' } })).effectiveTo, '2027-01-09');

  // 23h59 ngày 09/01 giờ VN: chưa tới ngày
  assert.deepEqual(await service.activateDueScheduled(new Date('2027-01-09T16:59:00Z')), []);
  assert.equal(await statusOf('B-NEW'), 'SCHEDULED');

  // 0h01 ngày 10/01 giờ VN (vẫn là 09/01 theo UTC): lên dùng
  const done = await service.activateDueScheduled(new Date('2027-01-09T17:01:00Z'));
  assert.equal(done.length, 1);
  assert.equal(done[0].batch_id, 'B-NEW');
  assert.equal(done[0].superseded_batches_count, 1);
  assert.equal(await statusOf('B-NEW'), 'ACTIVE');
  const old = await prisma.candidateBatch.findUnique({ where: { id: 'B-OLD' } });
  assert.equal(old.batchStatus, 'SUPERSEDED');
  assert.equal(old.supersededByBatchId, 'B-NEW');
  assert.equal((await prisma.surchargeRule.findUnique({ where: { id: 'RULE-OLD' } })).ruleStatus, 'SUPERSEDED');
  const fresh = await prisma.surchargeRule.findUnique({ where: { id: 'RULE-NEW' } });
  assert.equal(fresh.ruleStatus, 'ACTIVE');
  assert.match(fresh.activatedBy, /Tự áp dụng khi tới ngày/);

  // Chạy lại không làm gì thêm
  assert.deepEqual(await service.activateDueScheduled(new Date('2027-01-09T18:00:00Z')), []);
});

test('lúc hẹn chọn giữ bảng cũ thì tới ngày bảng cũ vẫn được dùng', async () => {
  await receipt('R-KEEP-OLD', 'P2');
  await receipt('R-KEEP-NEW', 'P2');
  await batch('K-OLD', 'R-KEEP-OLD', { batchStatus: 'ACTIVE', effectiveFrom: '2026-12-01' });
  await batch('K-NEW', 'R-KEEP-NEW', { batchStatus: 'APPROVED', effectiveFrom: '2027-02-01' });
  assert.equal((await service.activateBatch('K-NEW', 'Ops', 'KEEP_OLD')).status, 'SCHEDULED');

  const done = await service.activateDueScheduled(new Date('2027-02-01T03:00:00Z'));
  assert.deepEqual(done.map((d) => [d.batch_id, d.superseded_batches_count]), [['K-NEW', 0]]);
  assert.equal(await statusOf('K-OLD'), 'ACTIVE');
  assert.equal(await statusOf('K-NEW'), 'ACTIVE');
});

test('bảng hết hạn trước khi tới lượt thì không lên dùng, Ops nhận cảnh báo đỏ', async () => {
  await receipt('R-LATE', 'P3');
  await batch('L-1', 'R-LATE', { batchStatus: 'SCHEDULED', effectiveFrom: '2027-03-01', effectiveTo: '2027-03-05' });
  assert.deepEqual(await service.activateDueScheduled(new Date('2027-03-10T03:00:00Z')), []);
  assert.equal(await statusOf('L-1'), 'SCHEDULED');

  const notifications = new NotificationService(prisma, { openCount: async () => 0 });
  const ops = { id: 'u1', username: 'ops', displayName: 'Ops', role: 'OPS', canSeeCost: true };
  const list = await notifications.forUser(ops, '2027-03-10');
  const overdue = list.find((n) => n.batch_id === 'L-1');
  assert.equal(overdue?.level, 'danger');
  assert.match(overdue.detail, /đã hết hạn ngày 05\/03\/2027/);

  // Sales không làm bảng giá thì không nhận việc này
  const sales = { id: 'u2', username: 'sale', displayName: 'Sale', role: 'SALES', canSeeCost: false };
  assert.equal((await notifications.forUser(sales, '2027-03-10')).some((n) => n.batch_id === 'L-1'), false);
});

test('bảng vừa bị người khác đổi trạng thái giữa lúc kiểm và lúc lưu thì báo 409, không ghi đè', async () => {
  await receipt('R-RACE', 'P9');
  await batch('B-RACE', 'R-RACE', { batchStatus: 'APPROVED', effectiveFrom: '2026-12-01' });
  // Giả lập người khác áp dụng xong ngay sau khi lần này đọc trạng thái
  const real = prisma.$transaction.bind(prisma);
  prisma.$transaction = (fn, opts) => real(async (tx) => {
    const findUnique = tx.candidateBatch.findUnique.bind(tx.candidateBatch);
    const read = async (args) => {
      const row = await findUnique(args);
      await tx.candidateBatch.update({ where: { id: 'B-RACE' }, data: { batchStatus: 'REJECTED' } });
      return row;
    };
    return fn(new Proxy(tx, { get: (t, k) => (k === 'candidateBatch' ? new Proxy(t.candidateBatch, { get: (c, m) => (m === 'findUnique' ? read : c[m]) }) : t[k]) }));
  }, opts);
  try {
    await assert.rejects(service.activateBatch('B-RACE', 'Ops', 'KEEP_OLD'), (e) => e.getStatus() === 409);
  } finally {
    prisma.$transaction = real;
  }
  assert.equal(await statusOf('B-RACE'), 'APPROVED', 'giao dịch hỏng thì trả lại như cũ');
});

test('F87: đã hẹn bảng mới, sau đó áp dụng bảng sửa cho hiện tại: tới ngày hẹn bảng mới vẫn thay bảng sửa, không thành hai bảng cùng dùng', async () => {
  await receipt('R-F87-NEW', 'P87');
  await receipt('R-F87-FIX', 'P87');
  await batch('F87-NEW', 'R-F87-NEW', { batchStatus: 'APPROVED', effectiveFrom: '2099-03-01' });
  await batch('F87-FIX', 'R-F87-FIX', { batchStatus: 'APPROVED', effectiveFrom: '2026-12-01' });
  assert.equal((await service.activateBatch('F87-NEW', 'Ops', 'REPLACE_ALL')).status, 'SCHEDULED');
  const fix = await service.activateBatch('F87-FIX', 'Ops', 'REPLACE_ALL');
  assert.equal(fix.status, 'ACTIVE');
  assert.equal((await prisma.candidateBatch.findUnique({ where: { id: 'F87-FIX' } })).effectiveTo, '2099-02-28');
  assert.match(fix.handoff_message, /28\/02\/2099/);

  const done = await service.activateDueScheduled(new Date('2099-03-01T03:00:00Z'));
  assert.deepEqual(done.map((d) => [d.batch_id, d.superseded_batches_count]), [['F87-NEW', 1]]);
  assert.equal(await statusOf('F87-FIX'), 'SUPERSEDED');
});

test('F87: hai bảng hẹn ngày nối nhau: tới ngày bảng sau thì bảng trước được thay', async () => {
  await receipt('R-F87-A', 'P88');
  await receipt('R-F87-B', 'P88');
  await batch('F87-A', 'R-F87-A', { batchStatus: 'APPROVED', effectiveFrom: '2099-04-01' });
  await batch('F87-B', 'R-F87-B', { batchStatus: 'APPROVED', effectiveFrom: '2099-05-01' });
  assert.equal((await service.activateBatch('F87-A', 'Ops', 'REPLACE_ALL')).status, 'SCHEDULED');
  assert.equal((await service.activateBatch('F87-B', 'Ops', 'REPLACE_ALL')).status, 'SCHEDULED');
  assert.equal((await prisma.candidateBatch.findUnique({ where: { id: 'F87-A' } })).effectiveTo, '2099-04-30');

  await service.activateDueScheduled(new Date('2099-04-01T03:00:00Z'));
  assert.equal(await statusOf('F87-A'), 'ACTIVE');
  const done = await service.activateDueScheduled(new Date('2099-05-01T03:00:00Z'));
  assert.deepEqual(done.map((d) => [d.batch_id, d.superseded_batches_count]), [['F87-B', 1]]);
  assert.equal(await statusOf('F87-A'), 'SUPERSEDED');
});

test('F87: lúc áp dụng chọn giữ bảng cũ thì không đụng tới bảng đã hẹn', async () => {
  await receipt('R-F87-KN', 'P89');
  await receipt('R-F87-KF', 'P89');
  await batch('F87-KN', 'R-F87-KN', { batchStatus: 'APPROVED', effectiveFrom: '2099-06-01' });
  await batch('F87-KF', 'R-F87-KF', { batchStatus: 'APPROVED', effectiveFrom: '2026-12-01' });
  assert.equal((await service.activateBatch('F87-KN', 'Ops', 'REPLACE_ALL')).status, 'SCHEDULED');
  assert.equal((await service.activateBatch('F87-KF', 'Ops', 'KEEP_OLD')).status, 'ACTIVE');
  assert.equal((await prisma.candidateBatch.findUnique({ where: { id: 'F87-KF' } })).effectiveTo, null);
});

test('F110: hai bảng cùng dịch vụ hẹn CÙNG một ngày: bảng hẹn sau thay bảng hẹn trước, tới ngày chỉ một bảng dùng', async () => {
  await receipt('R-F110-A', 'P110');
  await receipt('R-F110-B', 'P110');
  await batch('F110-A', 'R-F110-A', { batchStatus: 'APPROVED', effectiveFrom: '2099-07-01' });
  await batch('F110-B', 'R-F110-B', { batchStatus: 'APPROVED', effectiveFrom: '2099-07-01' });
  assert.equal((await service.activateBatch('F110-A', 'Ops', 'REPLACE_ALL')).status, 'SCHEDULED');
  const b = await service.activateBatch('F110-B', 'Ops', 'REPLACE_ALL');
  assert.equal(b.status, 'SCHEDULED');
  assert.match(b.handoff_message, /cùng ngày/);
  const a = await prisma.candidateBatch.findUnique({ where: { id: 'F110-A' } });
  assert.equal(a.batchStatus, 'SUPERSEDED');
  assert.equal(a.supersededByBatchId, 'F110-B');
  const done = await service.activateDueScheduled(new Date('2099-07-01T03:00:00Z'));
  assert.deepEqual(done.map((d) => d.batch_id).filter((id) => id.startsWith('F110')), ['F110-B']);
  assert.equal(await statusOf('F110-A'), 'SUPERSEDED');
});

test('F110: hẹn cùng ngày nhưng chọn giữ bảng cũ thì không đụng bảng đã hẹn', async () => {
  await receipt('R-F110-KA', 'P111');
  await receipt('R-F110-KB', 'P111');
  await batch('F110-KA', 'R-F110-KA', { batchStatus: 'APPROVED', effectiveFrom: '2099-08-01' });
  await batch('F110-KB', 'R-F110-KB', { batchStatus: 'APPROVED', effectiveFrom: '2099-08-01' });
  await service.activateBatch('F110-KA', 'Ops', 'REPLACE_ALL');
  await service.activateBatch('F110-KB', 'Ops', 'KEEP_OLD');
  assert.equal(await statusOf('F110-KA'), 'SCHEDULED');
});

test('F112: quá 50 file chờ duyệt thì chuông nói còn bao nhiêu file khác, không im lặng bỏ', async () => {
  for (let i = 0; i < 52; i++) {
    await receipt(`R-F112-${i}`, 'P112');
    await batch(`F112-${i}`, `R-F112-${i}`, { batchStatus: 'PENDING_REVIEW', createdAt: `2026-12-01 00:00:${String(i).padStart(2, '0')}` });
  }
  const waiting = await prisma.candidateBatch.count({ where: { batchStatus: { in: ['PENDING_REVIEW', 'AI_UNAVAILABLE'] } } });
  const notifications = new NotificationService(prisma, { openCount: async () => 0 });
  const ops = { id: 'u1', username: 'ops', displayName: 'Ops', role: 'OPS', canSeeCost: true };
  const list = await notifications.forUser(ops, '2026-12-02');
  assert.equal(list.filter((n) => n.id.startsWith('pending:') || n.id.startsWith('unread:')).length, 50);
  const more = list.find((n) => n.id.startsWith('pending-more:'));
  assert(more, 'phải có dòng báo còn file chờ khác');
  assert.match(more.title, new RegExp(`Còn ${waiting - 50} file chờ duyệt khác`));
});

test('F232: ngày gửi rơi vào bảng đã duyệt "Chờ hiệu lực": Tính giá nói rõ bảng đó chưa được dùng, không chỉ báo "không có bảng"', async () => {
  const quote = new QuoteService(prisma, {});
  const from = '2099-03-01';
  await receipt('R-F232', 'PF232');
  await batch('B-F232', 'R-F232', { batchStatus: 'SCHEDULED', effectiveFrom: from });
  await prisma.candidateItem.create({ data: {
    id: 'B-F232-i0', batchId: 'B-F232', rowSequence: 1, partnerId: 'PF232', carrierCode: 'X', serviceCode: 'S-F232', serviceName: 'S',
    serviceType: 'FLAT', regionCode: 'USA', destZone: 'Z1', weightFrom: 0.5, weightTo: 30, weightStep: 0.5, rateUnit: 'PER_KG',
    baseRate: 100000, dimDivisor: 5000, fuelStatus: 'INCLUDED', vatStatus: 'INCLUDED', vatRatePercent: 0, currency: 'VND',
    sourceSheetIndex: 0, sourceSheetName: 'AIR X', sourceCellAddress: 'B2', sourceRowIndex: 2, sourceColIndex: 2,
  } });
  const ask = (shipDate) => quote.simulateQuote({ serviceCode: 'S-F232', destZone: 'Z1', actualWeightKg: 1, shipDate });

  // Sau ngày hiệu lực: nhắc bảng chờ, kèm ngày dạng dd/mm/yyyy
  await assert.rejects(ask('2099-03-05'), (e) => {
    assert.match(e.message, /Không có bảng cước đang áp dụng ngày 05\/03\/2099/);
    assert.match(e.message, /hiệu lực từ 01\/03\/2099, nhưng tới ngày đó mới được dùng để báo giá/);
    return true;
  });
  // Trước ngày hiệu lực của bảng chờ: không nhắc
  await assert.rejects(ask('2099-02-20'), (e) => {
    assert.doesNotMatch(e.message, /hiệu lực từ/);
    return true;
  });
  // Chọn đúng bảng chưa duyệt để tính thử thì không có lời nhắc này
  assert.deepEqual(await quote.scheduledTablesFor('2099-03-05', 'B-F232'), []);
  // Danh sách cho "Tìm nhanh": tên đại lý + ngày hiệu lực
  assert.deepEqual(await quote.scheduledTablesFor('2099-03-05'), [{ partner_id: 'PF232', partner_name: 'Đại lý PF232', effective_from: from }]);
  // Ngày gửi hôm nay: không nhắc (bảng chờ luôn ở tương lai)
  assert.deepEqual(await quote.scheduledTablesFor(vnToday()), []);
});

test('F267: lời nhắc bảng chờ hiệu lực chỉ nêu bảng có đúng dịch vụ, tuyến đang hỏi, mỗi đại lý một lần', async () => {
  const quote = new QuoteService(prisma, {});
  const from = '2099-03-01';
  const item = (id, batchId, serviceCode, regionCode) => prisma.candidateItem.create({ data: {
    id, batchId, rowSequence: 1, partnerId: 'PF267', carrierCode: 'X', serviceCode, serviceName: 'S',
    serviceType: 'FLAT', regionCode, destZone: 'Z1', weightFrom: 0.5, weightTo: 30, weightStep: 0.5, rateUnit: 'PER_KG',
    baseRate: 100000, dimDivisor: 5000, fuelStatus: 'INCLUDED', vatStatus: 'INCLUDED', vatRatePercent: 0, currency: 'VND',
    sourceSheetIndex: 0, sourceSheetName: 'AIR X', sourceCellAddress: 'B2', sourceRowIndex: 2, sourceColIndex: 2,
  } });
  await receipt('R-F267', 'PF267');
  // Bảng cũ (đã thay) có dịch vụ tuyến Mỹ; bảng chờ hiệu lực của cùng đại lý chỉ có tuyến Úc, tách hai file
  await batch('B-F267-old', 'R-F267', { batchStatus: 'SUPERSEDED' });
  await item('B-F267-old-i0', 'B-F267-old', 'S-F267-US', 'USA');
  await batch('B-F267-au1', 'R-F267', { batchStatus: 'SCHEDULED', effectiveFrom: from });
  await item('B-F267-au1-i0', 'B-F267-au1', 'S-F267-AU', 'AUSTRALIA');
  await batch('B-F267-au2', 'R-F267', { batchStatus: 'SCHEDULED', effectiveFrom: from });
  await item('B-F267-au2-i0', 'B-F267-au2', 'S-F267-AU2', 'AUSTRALIA');

  // Tính giá dịch vụ Mỹ: bảng chờ không có dịch vụ này nên không bảo "đợi tới ngày hiệu lực"
  await assert.rejects(quote.simulateQuote({ serviceCode: 'S-F267-US', destZone: 'Z1', actualWeightKg: 1, shipDate: '2099-03-05' }), (e) => {
    assert.match(e.message, /Không có bảng cước đang áp dụng ngày 05\/03\/2099/);
    assert.doesNotMatch(e.message, /hiệu lực từ/);
    return true;
  });
  // Tìm nhanh hỏi tuyến Mỹ: không nêu bảng chờ tuyến Úc; hỏi tuyến Úc: nêu đại lý một lần dù có hai bảng chờ
  const named = async (where) => (await quote.scheduledTablesFor('2099-03-05', null, where)).filter((t) => t.partner_id === 'PF267');
  assert.deepEqual(await named({ regionCode: { in: ['USA'] } }), []);
  assert.deepEqual(await named({ regionCode: { in: ['AUSTRALIA'] } }), [{ partner_id: 'PF267', partner_name: 'Đại lý PF267', effective_from: from }]);
});

test('F299: hẹn lại bảng đang chờ sang ngày muộn hơn: bảng cũ dùng tới hôm trước ngày mới, tới ngày mới thì bị thay', async () => {
  const effTo = async (id) => (await prisma.candidateBatch.findUnique({ where: { id } })).effectiveTo;
  await receipt('R-F299-OLD', 'P299');
  await receipt('R-F299-NEW', 'P299');
  await batch('F299-OLD', 'R-F299-OLD', { batchStatus: 'ACTIVE', effectiveFrom: '2026-12-01' });
  await batch('F299-NEW', 'R-F299-NEW', { batchStatus: 'APPROVED', effectiveFrom: '2099-09-01' });
  assert.equal((await service.activateBatch('F299-NEW', 'Ops', 'REPLACE_ALL')).status, 'SCHEDULED');
  assert.equal(await effTo('F299-OLD'), '2099-08-31');
  assert.equal((await service.activateBatch('F299-NEW', 'Ops', 'REPLACE_ALL', '2099-10-01')).status, 'SCHEDULED');
  assert.equal(await effTo('F299-OLD'), '2099-09-30', 'không để hở giá tháng 9');
  const done = await service.activateDueScheduled(new Date('2099-10-01T03:00:00Z'));
  assert.deepEqual(done.filter((d) => d.batch_id.startsWith('F299')).map((d) => [d.batch_id, d.superseded_batches_count]), [['F299-NEW', 1]]);
  assert.equal(await statusOf('F299-OLD'), 'SUPERSEDED');

  // Chuỗi hai bảng hẹn: bảng trước đã bị bảng sau cắt; hẹn lại bảng sau muộn hơn thì bảng trước dùng tới hôm trước ngày mới
  await receipt('R-F299-A', 'P299B');
  await receipt('R-F299-B', 'P299B');
  await batch('F299-A', 'R-F299-A', { batchStatus: 'APPROVED', effectiveFrom: '2099-11-01' });
  await batch('F299-B', 'R-F299-B', { batchStatus: 'APPROVED', effectiveFrom: '2099-12-01' });
  await service.activateBatch('F299-A', 'Ops', 'REPLACE_ALL');
  await service.activateBatch('F299-B', 'Ops', 'REPLACE_ALL');
  assert.equal(await effTo('F299-A'), '2099-11-30');
  await service.activateBatch('F299-B', 'Ops', 'REPLACE_ALL', '2099-12-15');
  assert.equal(await effTo('F299-A'), '2099-12-14');

  // Có bảng hẹn khác nằm giữa ngày cũ và ngày mới: dấu cắt của bảng đó giữ nguyên
  await receipt('R-F299-O', 'P299C');
  await receipt('R-F299-X', 'P299C');
  await receipt('R-F299-Y', 'P299C');
  await batch('F299-O', 'R-F299-O', { batchStatus: 'ACTIVE', effectiveFrom: '2026-12-01' });
  await batch('F299-X', 'R-F299-X', { batchStatus: 'APPROVED', effectiveFrom: '2098-03-01' });
  await batch('F299-Y', 'R-F299-Y', { batchStatus: 'APPROVED', effectiveFrom: '2098-04-01' });
  await service.activateBatch('F299-X', 'Ops', 'REPLACE_ALL');
  await service.activateBatch('F299-Y', 'Ops', 'REPLACE_ALL');
  await service.activateBatch('F299-X', 'Ops', 'REPLACE_ALL', '2098-05-01', '');
  assert.equal(await effTo('F299-O'), '2098-02-28');
});

test('F301: màn hình còn thấy "đã duyệt" mà người khác vừa hẹn ngày: áp dụng báo 409, không ghi đè ngày của họ', async () => {
  await receipt('R-F301', 'P301');
  await batch('F301', 'R-F301', { batchStatus: 'APPROVED', effectiveFrom: '2099-09-01' });
  assert.equal((await service.activateBatch('F301', 'Ops A', 'REPLACE_ALL', undefined, undefined, 'APPROVED')).status, 'SCHEDULED');
  await assert.rejects(service.activateBatch('F301', 'Ops B', 'KEEP_OLD', '2099-10-01', undefined, 'APPROVED'), (e) => e.getStatus() === 409);
  assert.equal((await prisma.candidateBatch.findUnique({ where: { id: 'F301' } })).effectiveFrom, '2099-09-01');
  // Người thấy đúng "chờ hiệu lực" thì vẫn hẹn lại được
  assert.equal((await service.activateBatch('F301', 'Ops B', 'REPLACE_ALL', '2099-10-01', undefined, 'SCHEDULED')).status, 'SCHEDULED');
  assert.equal((await prisma.candidateBatch.findUnique({ where: { id: 'F301' } })).effectiveFrom, '2099-10-01');
});
