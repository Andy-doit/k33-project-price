// Đi hết đường: HTTP tải skill -> bật -> upload file giá -> AI (giả) nhận đúng skill -> bảng ghi lại đã tham khảo.
// Chạy trên bản build (dist), SQLite tạm, không gọi mạng ngoài.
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
const { Module, ValidationPipe } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { PrismaService } = dist('infrastructure/prisma/prisma.service');
const { GuidanceService } = dist('modules/guidance/guidance.service');
const { GuidanceController } = dist('modules/guidance/guidance.controller');
const { SkillService } = dist('modules/skill/skill.service');
const { ParserDispatcher } = dist('modules/parser/parser.dispatcher');
const { AiVisionParserStrategy } = dist('modules/parser/strategies/ai-vision.strategy');

let temp, prisma, app, base, guidance;
const received = [];
const gateway = {
  isConfigured: () => true,
  trackRun: async (_model, work) => ({ result: await work(), usage: { calls: 0 } }),
  summarizeGuidance: async () => null,
  analyzeExcelSheets: async (digests, text) => {
    received.push(text);
    return {
      status: 'SUCCESS',
      insights: digests.map((d) => ({
        sheet_name: d.sheetName, sheet_role: 'RATE_TABLE', carrier_detected: 'UNKNOWN', direction: 'UNKNOWN',
        fuel_status: 'UNKNOWN', fuel_quote: null, vat_status: 'UNKNOWN', vat_percent: null, vat_quote: null,
        dim_divisor_hint: null, effective_date_hint: null, missed_table_alert: null, extracted_rules: [], ai_notes: '',
      })),
    };
  },
  mapUnknownRateTableStructure: async () => null,
  generateCrossSheetAuditQuestions: async (params) => (received.push(params.guidance), []),
  interpretClarificationAnswer: async () => ({ action: 'UNRESOLVED', summary_vi: '' }),
};

before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-flow-'));
  process.env.K33_STORAGE_DIR = path.join(temp, 'raw');
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').replace(/\\/g, '/')}` } } });
  await prisma.$connect();
  guidance = new GuidanceService(prisma, gateway);

  class TestModule {}
  Module({ controllers: [GuidanceController], providers: [{ provide: GuidanceService, useValue: guidance }] })(TestModule);
  app = await NestFactory.create(TestModule, { logger: false });
  app.use(require('express').json({ limit: '50mb' })); // như main.ts
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1/guidance`;
});
after(async () => {
  if (app) await app.close();
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

test('HTTP: đầu vào sai bị từ chối, danh sách nhà cung cấp không bị hiểu là mã tài liệu', async () => {
  assert.equal((await call('POST', '', { title: 'x', scope: 'NOPE', content: 'a' })).status, 400);
  assert.equal((await call('POST', '', { title: 'x', scope: 'GLOBAL', content: 'a'.repeat(200001) })).status, 400);
  const partners = await call('GET', '/partners');
  assert.equal(partners.status, 200);
  assert(partners.body.some((p) => p.id === 'KANGO'));
});

test('skill tải qua HTTP được gửi đúng cho file của nhà cung cấp đó và được ghi lại', needsRealFiles, async () => {
  const made = await call('POST', '', { title: 'KANGO', scope: 'PARTNER', partner_name: 'KANGO LOGISTICS', content: 'DẤU-HIỆU-KANGO' });
  assert.equal(made.status, 201);
  const other = await call('POST', '', { title: 'MK', scope: 'PARTNER', partner_name: 'MKLOG', content: 'DẤU-HIỆU-MKLOG' });
  for (const id of [made.body.id, other.body.id]) {
    assert.equal((await call('PATCH', `/${id}`, { status: 'ACTIVE' })).status, 200);
  }

  const { IntakeService } = dist('modules/intake/intake.service');
  const intake = new IntakeService(
    prisma,
    new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway),
    new SkillService(prisma, gateway),
    guidance,
  );
  const tn = path.resolve(root, '../tn');
  const file = fs.readdirSync(tn).find((n) => n.startsWith('KANGO') && n.endsWith('.xlsx'));
  const result = await intake.processUpload(
    fs.readFileSync(path.join(tn, file)), file,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );

  assert(received.length >= 2);
  assert(received.every((t) => t.includes('DẤU-HIỆU-KANGO') && !t.includes('DẤU-HIỆU-MKLOG')));
  const summary = await intake.getBatchSummary(result.batchId);
  assert.deepEqual(summary.guidance_used.map((g) => g.title), ['KANGO']);
});
