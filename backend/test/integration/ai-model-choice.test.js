// Chọn model khi nạp file: đo token/chi phí, chạy thử không ghi đè, model lạ bị từ chối.
// Chạy trên bản build (dist), SQLite tạm; mọi lời gọi OpenAI đều bị chặn và trả lời giả.
const { test, before, after } = require('node:test');
const { needsRealFiles, HAS_REAL_FILES, SKIP_REASON } = require('../support/real-files');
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
const { AiGatewayService } = dist('infrastructure/ai-gateway/ai-gateway.service');
const { estimateCostUsd } = dist('infrastructure/ai-gateway/ai-run');
const { GuidanceService } = dist('modules/guidance/guidance.service');
const { SkillService } = dist('modules/skill/skill.service');
const { IntakeService } = dist('modules/intake/intake.service');
const { ParserDispatcher } = dist('modules/parser/parser.dispatcher');
const { AiVisionParserStrategy } = dist('modules/parser/strategies/ai-vision.strategy');

let temp, prisma, intake, gateway, file, bytes;
const sent = [];
const realFetch = global.fetch;
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-model-'));
  process.env.K33_STORAGE_DIR = path.join(temp, 'raw');
  process.env.K33_AI_RUN_LOG = path.join(temp, 'ai-runs.jsonl');
  // Key giả đặt trong biến môi trường để không bao giờ đọc key thật trong .env
  Object.assign(process.env, { OPENAI_API_KEY: 'test-key', GEMINI_API_KEY: 'test-key', GROQ_API_KEY: 'test-key', AI_PROVIDER: 'gemini' });
  global.fetch = async (url, init) => {
    assert(String(url).startsWith('https://api.openai.com/'), `không được gọi ${url}`);
    sent.push(JSON.parse(init.body).model);
    return new Response(JSON.stringify({ choices: [{ message: { content: '[]' } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } }));
  };
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  assert(!schema.includes('k33_pricing.db'), 'phải trỏ sang database tạm trước khi db push');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').split(path.sep).join('/')}` } } });
  await prisma.$connect();
  gateway = new AiGatewayService();
  intake = new IntakeService(prisma, new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway), new SkillService(prisma, gateway), new GuidanceService(prisma, gateway));
  if (HAS_REAL_FILES) {
    const tn = path.resolve(root, '../tn');
    file = fs.readdirSync(tn).find((n) => n.startsWith('KANGO') && n.endsWith('.xlsx'));
    bytes = fs.readFileSync(path.join(tn, file));
  }
});
after(async () => {
  global.fetch = realFetch;
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

test('chi phí tính theo giá model; không có số token hay bảng giá thì để trống, không phải 0 đồng', () => {
  const usage = { calls: 1, failedCalls: 0, inputTokens: 100000, outputTokens: 10000 };
  assert.equal(estimateCostUsd({ ...usage, model: 'gpt-6.2-sol' }), 0.3);
  assert.equal(estimateCostUsd({ ...usage, model: 'gpt-6-luna' }), 0.015);
  assert.equal(estimateCostUsd({ ...usage, model: 'model-la' }), null);
  assert.equal(estimateCostUsd({ ...usage, inputTokens: 0, outputTokens: 0, model: 'gpt-6-luna' }), null);
});

test('model ngoài danh sách bị từ chối, không gọi AI, không lưu bảng giá', needsRealFiles, async () => {
  await assert.rejects(intake.processUpload(bytes, file, mime, undefined, 'gpt-bia'), /không nằm trong danh sách/);
  assert.equal(sent.length, 0);
  assert.equal(await prisma.candidateBatch.count(), 0);
});

test('nạp bằng model được chọn: đúng model, có token và chi phí; AI mặc định không đổi', needsRealFiles, async () => {
  const result = await intake.processUpload(bytes, file, mime, undefined, 'gpt-6.1-terra');
  assert(sent.length > 0 && sent.every((m) => m === 'gpt-6.1-terra'));
  assert.equal(result.aiRun.applied, true);
  assert.equal(result.aiRun.calls, sent.length);
  assert.equal(result.aiRun.inputTokens, sent.length * 1000);
  assert.equal(result.aiRun.costUsd, (sent.length * (1000 * 1 + 100 * 5)) / 1e6);
  assert.equal(gateway.getStatus().provider, 'gemini');
});

test('nạp lại cùng file bằng model khác chỉ chạy thử: bảng giá và dòng đã sửa giữ nguyên', needsRealFiles, async () => {
  const batch = await prisma.candidateBatch.findFirst();
  const item = await prisma.candidateItem.findFirst({ where: { batchId: batch.id } });
  await prisma.candidateItem.update({ where: { id: item.id }, data: { baseRate: 12345 } });
  sent.length = 0;

  const result = await intake.processUpload(bytes, file, mime, undefined, 'gpt-6-luna');

  assert(sent.length > 0 && sent.every((m) => m === 'gpt-6-luna'));
  assert.equal(result.aiRun.applied, false);
  assert.deepEqual(result.aiRuns.map((r) => r.model), ['gpt-6-luna', 'gpt-6.1-terra']);
  assert.equal(await prisma.candidateBatch.count(), 1);
  assert.equal((await prisma.candidateItem.findUnique({ where: { id: item.id } })).baseRate, 12345);
  assert.deepEqual(await prisma.candidateBatch.findFirst(), batch);
});

test('nạp lại cùng file bằng đúng model đã đọc: trả kết quả có sẵn, không gọi AI lần nữa', needsRealFiles, async () => {
  const batch = await prisma.candidateBatch.findFirst();
  sent.length = 0;

  const result = await intake.processUpload(bytes, file, mime, undefined, 'gpt-6.1-terra');

  assert.equal(sent.length, 0);
  assert.equal(result.isDuplicate, true);
  assert.equal(result.batchId, batch.id);
  assert.equal(await prisma.candidateBatch.count(), 1);
});

test('F75: nạp lại cùng file mà chọn nhà cung cấp khác: vẫn dùng phiếu cũ và báo rõ đã giữ nhà cung cấp cũ', needsRealFiles, async () => {
  const batch = await prisma.candidateBatch.findFirst();
  const receipt = await prisma.sourceReceipt.findUnique({ where: { id: batch.receiptId } });
  sent.length = 0;

  const other = await intake.processUpload(bytes, file, mime, 'Nhà cung cấp TEST khác', 'gpt-6.1-terra');
  assert.equal(other.isDuplicate, true);
  assert.equal(other.batchId, batch.id);
  assert.deepEqual(other.partnerIgnored, { requested: 'Nhà cung cấp TEST khác', kept: receipt.partnerName });
  assert.equal(await prisma.sourceReceipt.count(), 1);

  const same = await intake.processUpload(bytes, file, mime, receipt.partnerId, 'gpt-6.1-terra');
  assert.equal(same.partnerIgnored, null);
  const auto = await intake.processUpload(bytes, file, mime, 'AUTO', 'gpt-6.1-terra');
  assert.equal(auto.partnerIgnored, null);
  assert.equal(sent.length, 0);
});

test('F44: nạp lại file mà bảng cũ đã được thay bằng bản chỉnh sửa: mở bản mới nhất của đúng file đó', needsRealFiles, async () => {
  const batch = await prisma.candidateBatch.findFirst();
  const receipt = await prisma.sourceReceipt.findUnique({ where: { id: batch.receiptId } });
  const { id: _r, receiptCode: _c, ...receiptRest } = receipt;
  const { id: _b, batchCode: _bc, receiptId: _ri, ...batchRest } = batch;
  await prisma.sourceReceipt.create({ data: { ...receiptRest, id: 'rcp-v2', receiptCode: 'RCP-V2', fileSha256: 'clone-v2' } });
  await prisma.candidateBatch.create({ data: { ...batchRest, id: 'bat-v2', batchCode: 'BAT-V2', receiptId: 'rcp-v2', versionNumber: (batch.versionNumber ?? 1) + 1, batchStatus: 'ACTIVE' } });
  await prisma.candidateBatch.update({ where: { id: batch.id }, data: { batchStatus: 'SUPERSEDED' } });
  sent.length = 0;

  const result = await intake.processUpload(bytes, file, mime, undefined, 'gpt-6.1-terra');

  assert.equal(result.isDuplicate, true);
  assert.equal(result.batchId, 'bat-v2');
  assert.equal(result.batchStatus, 'ACTIVE');
  assert.equal(sent.length, 0);
});
