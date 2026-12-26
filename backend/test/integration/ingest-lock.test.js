// be-persist: lưu một file có danh sách mã ZIP rất dài (file thật: 115.166 dòng phụ phí) không được giữ khoá ghi SQLite
// suốt lúc ghi, vì trong lúc đó mọi lệnh ghi khác (đăng nhập, trả lời câu hỏi) phải chờ rồi nhận "đang bận".
// Dữ liệu TEST tổng hợp, DB tạm; không dùng file thật.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const root = path.resolve(__dirname, '../..');
require('ts-node').register({ project: path.join(root, 'tsconfig.json'), transpileOnly: true });
require('tsconfig-paths').register({ baseUrl: root, paths: {
  '@domain/*': ['src/domain/*'], '@modules/*': ['src/modules/*'],
  '@infrastructure/*': ['src/infrastructure/*'],
} });
const { PrismaService } = require('../../src/infrastructure/prisma/prisma.service');
const { SkillService } = require('../../src/modules/skill/skill.service');
const { ParserDispatcher } = require('../../src/modules/parser/parser.dispatcher');
const { AiVisionParserStrategy } = require('../../src/modules/parser/strategies/ai-vision.strategy');
const { GuidanceService } = require('../../src/modules/guidance/guidance.service');

let temp, dbFile, prisma, IntakeService;
before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-ingest-lock-'));
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace(/url\s*=\s*"[^"]*"/, 'url = "file:./test.db"');
  fs.writeFileSync(path.join(temp, 'schema.prisma'), schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', path.join(temp, 'schema.prisma')], { stdio: 'pipe' });
  dbFile = path.join(temp, 'test.db');
  prisma = new PrismaService({ datasources: { db: { url: `file:${dbFile.replace(/\\/g, '/')}?socket_timeout=10` } } });
  await prisma.onModuleInit();
  process.env.K33_STORAGE_DIR = path.join(temp, 'raw');
  ({ IntakeService } = require('../../src/modules/intake/intake.service'));
});
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

const zipRule = (i, amount = 120000) => ({
  ruleCategory: 'REMOTE_ZIPCODE', chargeScope: 'SHIPMENT', targetRegion: 'TEST', commodityCode: 'REMOTE',
  surchargeAmount: amount, surchargeUnit: 'PER_SHIPMENT', currency: 'VND', zoneType: 'DAS',
  zipcodePattern: String(10000 + i), sourceSheetName: 'TEST ZIP', sourceRowIndex: i + 2,
});

/** Bộ đọc thật cho phần giá (CSV TEST), thêm `extra()` dòng phụ phí mã ZIP như file thật có danh sách vùng xa */
function intakeWith(extra) {
  const gateway = { isConfigured: () => false, trackRun: async (_model, work) => ({ result: await work(), usage: { calls: 0 } }) };
  const dispatcher = new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway);
  const parse = dispatcher.parseFileWithMetadata.bind(dispatcher);
  dispatcher.parseFileWithMetadata = async (...args) => {
    const out = await parse(...args);
    return { ...out, surcharges: [...out.surcharges, ...extra()] };
  };
  return new IntakeService(prisma, dispatcher, new SkillService(prisma, {}), new GuidanceService(prisma, gateway));
}

/** Thử lấy khoá ghi (không chờ) mỗi ~15 ms từ một kết nối khác; trả về các khoảng liền bị giữ (ms) */
function lockProbe() {
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA busy_timeout = 0');
  const spans = [];
  let heldSince = null;
  const timer = setInterval(() => {
    const now = Date.now();
    try {
      db.exec('BEGIN IMMEDIATE');
      db.exec('ROLLBACK');
      if (heldSince !== null) spans.push(now - heldSince);
      heldSince = null;
    } catch (e) {
      if (!/locked|busy/i.test(e.message)) throw e;
      if (heldSince === null) heldSince = now;
    }
  }, 15);
  return () => {
    clearInterval(timer);
    if (heldSince !== null) spans.push(Date.now() - heldSince);
    db.close();
    return spans;
  };
}

const CSV = (tag) => Buffer.from(`weight,rate\n1,150000\n2,170000\n5,${200000 + tag}\n`);

test('lưu file có 20.000 dòng phụ phí mã ZIP: khoá ghi được nhả giữa các đợt, không giữ một mạch', async () => {
  const N = 20000;
  const stop = lockProbe();
  const t0 = Date.now();
  const saving = intakeWith(() => Array.from({ length: N }, (_, i) => zipRule(i))).processUpload(CSV(1), 'TEST-zip-dai.csv', 'text/csv', 'NCC TEST ZIP DAI');
  // Giữa lúc đang ghi phụ phí, một lệnh ghi khác (như đăng nhập ghi phiên) phải chen vào được, không chờ tới hết
  const probe = new DatabaseSync(dbFile);
  probe.exec('PRAGMA busy_timeout = 0');
  const isHeld = () => { try { probe.exec('BEGIN IMMEDIATE'); probe.exec('ROLLBACK'); return false; } catch { return true; } };
  while (!isHeld() && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 5));
  probe.close();
  await new Promise((r) => setTimeout(r, 200));
  const w0 = Date.now();
  await prisma.appSetting.create({ data: { key: 'TEST-chen-vao', value: '1' } });
  const waited = Date.now() - w0;
  const res = await saving;
  const elapsed = Date.now() - t0;
  const spans = stop();
  assert.equal(res.status, 'SUCCESS');
  assert.equal(res.batchStatus, 'PENDING_REVIEW');
  const saved = await prisma.surchargeRule.count({ where: { receiptId: res.receiptId, ruleCategory: 'REMOTE_ZIPCODE' } });
  assert.equal(saved, N, 'đủ mọi dòng phụ phí, không thiếu không thừa');

  const held = spans.reduce((a, b) => a + b, 0);
  const longest = Math.max(0, ...spans);
  // Ghi một mạch trong một giao dịch thì khoảng giữ dài nhất gần bằng tổng thời gian giữ; chia đợt thì mỗi khoảng chỉ là một đợt.
  // So tỷ lệ, không so số giây, để máy chậm hay nhanh đều cùng kết quả.
  assert.ok(held > 0, `phải đo được lúc ghi giữ khoá (nạp mất ${elapsed} ms)`);
  assert.ok(longest < held * 0.5, `khoảng giữ khoá dài nhất ${longest} ms trên tổng ${held} ms (${spans.length} khoảng, nạp ${elapsed} ms)`);
  assert.ok(waited < elapsed * 0.5, `lệnh ghi chen vào phải chờ ${waited} ms trên ${elapsed} ms lưu file`);
});

test('đứt giữa lúc ghi phụ phí: bảng ở "Nạp dở"; nạp lại cùng file ghi lại đủ, không nhân đôi', async () => {
  const N = 1800;
  let broken = true;
  // Dòng thứ 1.201 hỏng (số tiền không phải số) → đợt chứa nó lỗi sau khi 2 đợt đầu đã ghi
  const rules = () => Array.from({ length: N }, (_, i) => zipRule(i, broken && i === 1200 ? 'TEST-không-phải-số' : 120000));
  const intake = intakeWith(rules);
  await assert.rejects(() => intake.processUpload(CSV(2), 'TEST-zip-dut.csv', 'text/csv', 'NCC TEST ZIP DUT'));
  const batch = await prisma.candidateBatch.findFirst({ where: { receipt: { sourceFilename: 'TEST-zip-dut.csv' } } });
  assert.ok(batch, 'bảng đã tạo, giữ ở trạng thái nạp dở');
  assert.equal(batch.batchStatus, 'INGESTING', 'chưa mở cho duyệt khi phụ phí chưa ghi đủ');

  broken = false;
  const again = await intake.processUpload(CSV(2), 'TEST-zip-dut.csv', 'text/csv', 'NCC TEST ZIP DUT');
  assert.equal(again.batchId, batch.id, 'đọc lại đúng bảng nạp dở, không tạo bảng mới');
  assert.equal(again.batchStatus, 'PENDING_REVIEW');
  const saved = await prisma.surchargeRule.count({ where: { receiptId: batch.receiptId, ruleCategory: 'REMOTE_ZIPCODE' } });
  assert.equal(saved, N, 'ghi lại đủ, phần dở lần trước đã được xoá');
  assert.equal(await prisma.candidateBatch.count({ where: { receiptId: batch.receiptId } }), 1);
});

test('đang lưu file vừa nạp (bảng hiện "nạp dở"): bấm đọc lại bị từ chối, không ghi chồng nhân đôi phụ phí', async () => {
  const N = 12000;
  const intake = intakeWith(() => Array.from({ length: N }, (_, i) => zipRule(i)));
  const saving = intake.processUpload(CSV(3), 'TEST-zip-dang-luu.csv', 'text/csv', 'NCC TEST ZIP DANG LUU');
  let batch = null;
  const t0 = Date.now();
  while (!batch && Date.now() - t0 < 20000) {
    batch = await prisma.candidateBatch.findFirst({ where: { receipt: { sourceFilename: 'TEST-zip-dang-luu.csv' } } });
    if (!batch) await new Promise((r) => setTimeout(r, 10));
  }
  assert.ok(batch, 'bảng đã có trong lúc còn đang lưu phụ phí');
  assert.equal(batch.batchStatus, 'INGESTING');
  assert.equal(intake.isSaving(batch.id), true, 'danh sách bảng báo "đang lưu", không phải "bị đứt"');
  await assert.rejects(() => intake.reparseBatch(batch.id), /đang được lưu sau khi nạp file/);
  const res = await saving;
  assert.equal(res.batchStatus, 'PENDING_REVIEW');
  assert.equal(intake.isSaving(batch.id), false);
  assert.equal(await prisma.surchargeRule.count({ where: { receiptId: batch.receiptId, ruleCategory: 'REMOTE_ZIPCODE' } }), N, 'không nhân đôi');
  // Lưu xong thì đọc lại được như thường
  const again = await intake.reparseBatch(batch.id);
  assert.equal(again.batchStatus, 'PENDING_REVIEW');
  assert.equal(await prisma.surchargeRule.count({ where: { receiptId: batch.receiptId, ruleCategory: 'REMOTE_ZIPCODE' } }), N);
});

/** D32: "Tạo bản chỉnh sửa" chép mọi giá, phụ phí, dòng sheet; không được giữ khoá ghi một mạch suốt lúc chép */
async function batchWithLongLists(file, rules, sheetRows) {
  const res = await intakeWith(() => Array.from({ length: rules }, (_, i) => zipRule(i))).processUpload(CSV(9), file, 'text/csv', `NCC TEST ${file}`);
  assert.equal(res.batchStatus, 'PENDING_REVIEW');
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA busy_timeout = 10000');
  db.exec('BEGIN');
  const ins = db.prepare('INSERT INTO sheet_rows (receipt_id, sheet_name, row_index, cells_json, country, low_code, high_code) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (let i = 0; i < sheetRows; i++) ins.run(res.receiptId, 'TEST ZIP', i + 1, JSON.stringify(['TEST', String(10000 + i), i]), 'TEST', String(10000 + i), null);
  db.exec('COMMIT');
  db.close();
  return res;
}

test('tạo bản chỉnh sửa của bảng có 20.000 phụ phí + 60.000 dòng sheet: khoá ghi được nhả giữa các đợt, bản mới chỉ hiện khi đủ', async () => {
  const { CandidateService } = require('../../src/modules/candidate/candidate.service');
  const N = 20000, ROWS = 60000;
  const src = await batchWithLongLists('TEST-clone-dai.csv', N, ROWS);
  const srcItems = await prisma.candidateItem.count({ where: { batchId: src.batchId } });
  const srcQuestions = await prisma.clarificationQuestion.count({ where: { batchId: src.batchId } });
  const candidate = new CandidateService(prisma);

  const stop = lockProbe();
  const t0 = Date.now();
  let done = false;
  const cloning = candidate.cloneRevision(src.batchId).finally(() => { done = true; });
  // Bản mới không được lộ ra khi chưa chép đủ: lần đầu thấy bảng mới thì phụ phí, dòng sheet, giá đã đủ
  const seen = [];
  const watch = (async () => {
    const reader = new DatabaseSync(dbFile, { readOnly: true });
    while (!done) {
      const b = reader.prepare("SELECT b.id, b.receipt_id AS r FROM candidate_batches b JOIN source_receipts s ON s.id = b.receipt_id WHERE s.source_filename = 'TEST-clone-dai.csv' AND b.id <> ?").get(src.batchId);
      if (b) {
        seen.push({
          rules: reader.prepare('SELECT COUNT(*) AS n FROM surcharge_rules WHERE receipt_id = ?').get(b.r).n,
          rows: reader.prepare('SELECT COUNT(*) AS n FROM sheet_rows WHERE receipt_id = ?').get(b.r).n,
          items: reader.prepare('SELECT COUNT(*) AS n FROM candidate_items WHERE batch_id = ?').get(b.id).n,
        });
        break;
      }
      await new Promise((r) => setTimeout(r, 5));
    }
    reader.close();
  })();
  // Giữa lúc đang chép, một lệnh ghi khác (như đăng nhập ghi phiên) phải chen vào được
  await new Promise((r) => setTimeout(r, 300));
  const w0 = Date.now();
  await prisma.appSetting.create({ data: { key: 'TEST-chen-vao-clone', value: '1' } });
  const waited = Date.now() - w0;
  const clone = await cloning;
  await watch;
  const elapsed = Date.now() - t0;
  const spans = stop();

  const batch = await prisma.candidateBatch.findUnique({ where: { id: clone.id } });
  assert.equal(batch.batchStatus, 'PENDING_REVIEW');
  assert.equal(await prisma.surchargeRule.count({ where: { receiptId: batch.receiptId } }), await prisma.surchargeRule.count({ where: { receiptId: src.receiptId } }));
  assert.equal(await prisma.surchargeRule.count({ where: { receiptId: batch.receiptId, ruleCategory: 'REMOTE_ZIPCODE' } }), N);
  assert.equal(await prisma.sheetRow.count({ where: { receiptId: batch.receiptId } }), ROWS, 'đủ dòng sheet để xem ô gốc');
  assert.equal(await prisma.candidateItem.count({ where: { batchId: clone.id } }), srcItems);
  assert.equal(await prisma.clarificationQuestion.count({ where: { batchId: clone.id } }), srcQuestions);
  const linked = await prisma.clarificationQuestion.findMany({ where: { batchId: clone.id, relatedRuleId: { not: null } }, select: { relatedRuleId: true } });
  for (const q of linked) assert.ok(await prisma.surchargeRule.findFirst({ where: { id: q.relatedRuleId, receiptId: batch.receiptId } }), 'câu hỏi trỏ đúng phụ phí của bản mới');
  // Lần đầu thấy bảng mới (khi còn đang chép thì đã thấy được): mọi dòng đã có
  if (seen[0]) assert.deepEqual(seen[0], { rules: await prisma.surchargeRule.count({ where: { receiptId: src.receiptId } }), rows: ROWS, items: srcItems }, 'bản mới chỉ hiện ra khi đã chép đủ');

  const held = spans.reduce((a, b) => a + b, 0);
  const longest = Math.max(0, ...spans);
  assert.ok(held > 0, `phải đo được lúc chép giữ khoá (chép mất ${elapsed} ms)`);
  assert.ok(longest < held * 0.5, `khoảng giữ khoá dài nhất ${longest} ms trên tổng ${held} ms (${spans.length} khoảng, chép ${elapsed} ms)`);
  assert.ok(waited < elapsed * 0.5, `lệnh ghi chen vào phải chờ ${waited} ms trên ${elapsed} ms chép`);
});

test('tạo bản chỉnh sửa bị lỗi giữa chừng: không để lại bảng, phiếu nhận hay dòng chép dở', async () => {
  const { CandidateService } = require('../../src/modules/candidate/candidate.service');
  const src = await batchWithLongLists('TEST-clone-dut.csv', 8000, 30000);
  const before = {
    receipts: await prisma.sourceReceipt.count(),
    batches: await prisma.candidateBatch.count(),
    rules: await prisma.surchargeRule.count(),
    rows: await prisma.sheetRow.count(),
  };
  // Lỗi ở bước tạo bảng mới (sau khi đã chép phụ phí, dòng sheet): giao dịch nào gọi tạo bảng thì lỗi
  const original = prisma.$transaction;
  prisma.$transaction = (fn, opts) => original.call(prisma, (tx) => fn(new Proxy(tx, {
    get: (t, k) => (k === 'candidateBatch'
      ? new Proxy(t.candidateBatch, { get: (m, op) => (op === 'create' ? async () => { throw new Error('TEST lỗi tạo bảng'); } : m[op]) })
      : t[k]),
  })), opts);
  try {
    await assert.rejects(() => new CandidateService(prisma).cloneRevision(src.batchId), /TEST lỗi tạo bảng/);
  } finally {
    prisma.$transaction = original;
  }
  assert.deepEqual({
    receipts: await prisma.sourceReceipt.count(),
    batches: await prisma.candidateBatch.count(),
    rules: await prisma.surchargeRule.count(),
    rows: await prisma.sheetRow.count(),
  }, before, 'dọn hết phần chép dở');
});
