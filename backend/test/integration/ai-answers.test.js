// Câu AI tự hỏi (đọc chéo cả file): chọn lựa chọn nào thì bảng giá phải đổi đúng như vậy, không chỉ ghi nhận.
// Chạy trên bản build (dist), SQLite tạm, không gọi mạng ngoài. Số tiền và tên sheet là số giả.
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
const { SkillService } = dist('modules/skill/skill.service');
const { QuoteService } = dist('modules/quote/quote.service');
const { quoteCoverage } = dist('domain/quote-coverage');
const { parseAuditEffect } = dist('infrastructure/ai-gateway/ai-gateway.service');
const { auditOption, optionFromText } = dist('modules/skill/lib/ai-audit-options');
const { parseFxText } = dist('modules/skill/lib/fx-text');
const { buildQaLog } = dist('modules/skill/lib/qa-log');

let temp, prisma, skill, quote;
before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-ai-answers-'));
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace('file:../../data/k33_pricing.db', 'file:./test.db');
  assert(!schema.includes('k33_pricing.db'), 'phải trỏ sang database tạm trước khi db push');
  const schemaPath = path.join(temp, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath], { stdio: 'pipe' });
  prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'test.db').split(path.sep).join('/')}` } } });
  await prisma.$connect();
  // Không có AI: câu gõ tay chỉ được hiểu bằng code
  skill = new SkillService(prisma, { isConfigured: () => false, interpretClarificationAnswer: async () => ({ action: 'UNRESOLVED', interpreted_by: 'RULE_FALLBACK', summary_vi: 'không rõ' }) });
  quote = new QuoteService(prisma, {});
});
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

const AUDIT = [
  {
    audit_key: 'DIM_AIR', focus: 'DIM_DIVISOR', severity: 'RECOMMENDED', target_sheet: 'air x', source_quote: 'DIM 6000?',
    question_vi: 'Sheet AIR X tính cân quy đổi theo hệ số nào?', context_vi: 'File ghi hai hệ số.',
    quick_options: [
      { label: 'Hệ số 6000', value: 'D6000', note: '', effect: { kind: 'SET_DIM', dim_divisor: 6000 } },
      { label: 'Hệ số 5000', value: 'D5000', note: '', effect: { kind: 'SET_DIM', dim_divisor: 5000 } },
      { label: 'Hệ số 7777', value: 'D7777', note: '', effect: { kind: 'SET_DIM', dim_divisor: 7777 } },
    ],
  },
  {
    audit_key: 'VAT_AIR', focus: 'VAT_EXCEPTION', severity: 'RECOMMENDED', target_sheet: 'AIR X', source_quote: '',
    question_vi: 'Sheet AIR X đã gồm VAT hay chưa gồm?', context_vi: '',
    quick_options: [
      { label: 'Chưa gồm VAT 8%', value: 'V8', note: '', effect: { kind: 'SET_VAT', status: 'EXCL', percent: 8 } },
      { label: 'Đã gồm VAT', value: 'VIN', note: '', effect: { kind: 'SET_VAT', status: 'INCLUDED', percent: 0 } },
    ],
  },
  {
    audit_key: 'ROUND_AIR', focus: 'ROUNDING_WEIGHT', severity: 'RECOMMENDED', target_sheet: 'AIR X', source_quote: '',
    question_vi: 'Sheet AIR X làm tròn cân theo bước nào?', context_vi: '',
    quick_options: [{ label: 'Làm tròn lên 1 kg', value: 'R1', note: '', effect: { kind: 'SET_WEIGHT_STEP', step: 1 } }],
  },
  {
    audit_key: 'RANGE_ALL', focus: 'SURCHARGE_RANGE', severity: 'RECOMMENDED', target_sheet: 'CHÍNH SÁCH', source_quote: '500.000 - 1.000.000',
    question_vi: 'Phụ thu hàng pin lấy mức nào khi báo giá tự động?', context_vi: '',
    quick_options: [{ label: 'Đúng như file, không đổi', value: 'OK', note: '', effect: { kind: 'KEEP' } }],
  },
];

let seq = 0;
async function seed(status = 'PENDING_REVIEW') {
  const id = `b-${++seq}`;
  const now = '2026-12-01 00:00:00';
  await prisma.sourceReceipt.create({ data: {
    id: `r-${id}`, receiptCode: `R-${id}`, partnerId: `P${seq}`, partnerName: 'Đại lý thử', channel: 'TEST', receivedAt: now,
    sourceFilename: `${id}.xlsx`, fileSha256: id, fileSizeBytes: 1, intakeStatus: 'RECEIVED',
  } });
  await prisma.candidateBatch.create({ data: {
    id, receiptId: `r-${id}`, batchCode: id, versionNumber: 1, batchStatus: 'PENDING_REVIEW', createdAt: now, effectiveFrom: '2026-12-01',
    parserVersion: JSON.stringify({ aiUsed: true, aiAuditQuestions: AUDIT }),
  } });
  const rows = [
    { from: 0.5, to: 20, unit: 'PER_SHIPMENT', dim: 5000 },
    { from: 21, to: 45, unit: 'PER_KG', dim: 5000 },
    { from: 46, to: 100, unit: 'PER_KG', dim: 6000 },
  ];
  for (const [n, r] of rows.entries()) {
    await prisma.candidateItem.create({ data: {
      id: `${id}-i${n}`, batchId: id, rowSequence: n + 1, partnerId: `P${seq}`, carrierCode: 'X', serviceCode: 'S', serviceName: 'S',
      serviceType: 'FLAT', regionCode: 'USA', destZone: 'Z1', weightFrom: r.from, weightTo: r.to, weightStep: 0.5, rateUnit: r.unit,
      baseRate: 100000, dimDivisor: r.dim, fuelStatus: 'INCLUDED', vatStatus: 'INCLUDED', vatRatePercent: 0, currency: 'VND',
      sourceSheetIndex: 0, sourceSheetName: 'AIR X', sourceCellAddress: `B${n + 2}`, sourceRowIndex: n + 2, sourceColIndex: 2,
    } });
  }
  const { questions } = await skill.syncAndListClarifications(id);
  if (status !== 'PENDING_REVIEW') await prisma.candidateBatch.update({ where: { id }, data: { batchStatus: status } });
  const byKey = (key) => questions.find((q) => q.question_key === `AI_AUDIT:${key}`);
  return { id, byKey };
}
const items = (batchId) => prisma.candidateItem.findMany({ where: { batchId }, orderBy: { rowSequence: 'asc' } });
// Sheet mới còn câu quy tắc tính giá mở thì bị khóa trước (đã có test riêng); ở đây chỉ xét khóa theo câu AI
const coverage = async (batchId) => ({ ...(await quote.loadCoverage([batchId])).get(batchId), ruleLockedSheets: [] });

test('AI trả về effect: đọc đúng kiểu, thiếu số hay sai kiểu thì bỏ (lựa chọn chỉ còn ghi nhận)', () => {
  assert.deepEqual(parseAuditEffect({ effect: 'SET_DIM', effect_value: 6000 }), { kind: 'SET_DIM', dim_divisor: 6000 });
  assert.deepEqual(parseAuditEffect({ effect: 'SET_VAT', effect_status: 'EXCL', effect_value: 8 }), { kind: 'SET_VAT', status: 'EXCL', percent: 8 });
  assert.deepEqual(parseAuditEffect({ effect: 'SET_FUEL', effect_status: 'INCLUDED', effect_value: 30 }), { kind: 'SET_FUEL', status: 'INCLUDED', percent: 0 });
  assert.equal(parseAuditEffect({ effect: 'SET_DIM' }), undefined);
  assert.equal(parseAuditEffect({ effect: 'DELETE_ALL' }), undefined);
  assert.deepEqual(parseAuditEffect({ effect: 'HOLD_QUOTE' }), { kind: 'HOLD_QUOTE' });
});

test('lựa chọn đổi số mà không có sheet thật, hoặc số ngoài mức cho phép: chỉ ghi nhận, không đổi gì', () => {
  const aq = { focus: 'DIM_DIVISOR', quick_options: [] };
  const opt = (effect) => ({ label: 'x', value: 'x', note: '', effect });
  assert.equal(auditOption(aq, opt({ kind: 'SET_DIM', dim_divisor: 6000 }), null).action, 'ACK_ALERT');
  assert.equal(auditOption(aq, opt({ kind: 'SET_DIM', dim_divisor: 7777 }), 'AIR X').action, 'ACK_ALERT');
  assert.equal(auditOption(aq, opt({ kind: 'SET_VAT', status: 'EXCL', percent: 150 }), 'AIR X').action, 'ACK_ALERT');
  assert.equal(auditOption(aq, opt({ kind: 'SET_WEIGHT_STEP', step: 2 }), 'AIR X').action, 'ACK_ALERT');
  assert.equal(auditOption(aq, opt({ kind: 'HOLD_QUOTE' }), null).action, 'HOLD_QUOTE');
  // Kết quả AI cũ chưa có effect: câu VAT vẫn hiểu như trước
  const legacy = auditOption({ focus: 'VAT_EXCEPTION', quick_options: [] }, { label: 'Sửa thành chưa VAT 10%', value: 'L', note: '' }, 'AIR X');
  assert.deepEqual([legacy.action, legacy.payload.vat_rate_percent], ['SET_VAT', 10]);
});

test('câu AI có lựa chọn "khóa báo giá" luôn có; sheet AI viết khác hoa thường vẫn khớp sheet thật', async () => {
  const b = await seed();
  const dim = b.byKey('DIM_AIR');
  assert.equal(dim.target_sheet, 'AIR X');
  assert.deepEqual(dim.suggested_options.map((o) => o.action), ['SET_SHEET_DIM', 'SET_SHEET_DIM', 'ACK_ALERT', 'HOLD_QUOTE']);
  assert.match(dim.suggested_options.at(-1).label, /khóa báo giá sheet "AIR X"/);
  // "CHÍNH SÁCH" không phải sheet giá: câu áp cho cả bảng
  const range = b.byKey('RANGE_ALL');
  assert.equal(range.target_sheet, null);
  assert.match(range.suggested_options.at(-1).label, /cả bảng/);
});

test('chọn DIM 6000: mọi dòng của sheet đổi sang 6000, có lịch sử; báo giá coi như đã xác nhận DIM', async () => {
  const b = await seed();
  await skill.answerClarification(b.id, b.byKey('DIM_AIR').id, { selected_option_value: 'D6000', editor_name: 'An' });
  assert.deepEqual((await items(b.id)).map((i) => i.dimDivisor), [6000, 6000, 6000]);
  const logs = await prisma.candidateEditLog.findMany({ where: { batchId: b.id, fieldName: 'dim_divisor' } });
  assert.equal(logs.length, 2, 'chỉ ghi các dòng thực sự đổi');
  // Đổi ý chọn 5000: đổi lại đủ cả sheet
  await skill.answerClarification(b.id, b.byKey('DIM_AIR').id, { selected_option_value: 'D5000', editor_name: 'An' });
  assert.deepEqual((await items(b.id)).map((i) => i.dimDivisor), [5000, 5000, 5000]);
});

test('chọn VAT 8% và làm tròn 1 kg: ghi thật vào dòng giá của sheet', async () => {
  const b = await seed();
  await skill.answerClarification(b.id, b.byKey('VAT_AIR').id, { selected_option_value: 'V8', editor_name: 'An' });
  await skill.answerClarification(b.id, b.byKey('ROUND_AIR').id, { selected_option_value: 'R1', editor_name: 'An' });
  const rows = await items(b.id);
  assert.deepEqual(rows.map((i) => [i.vatStatus, i.vatRatePercent]), [['EXCL', 8], ['EXCL', 8], ['EXCL', 8]]);
  assert.deepEqual(rows.map((i) => i.weightStep), [0.5, 1, 1], 'chỉ dòng giá theo kg đổi bước làm tròn');
});

test('chọn "khóa báo giá": báo giá sheet đó bị chặn và nói rõ vì câu nào; trả lời lại thì mở', async () => {
  const b = await seed();
  const q = b.byKey('DIM_AIR');
  await skill.answerClarification(b.id, q.id, { selected_option_value: 'AI_HOLD', editor_name: 'An' });
  const ctx = await coverage(b.id);
  const blocked = quoteCoverage(ctx, 'AIR X', { weightKg: 10 }, 5000);
  assert.match(blocked.blockReason, /đang khóa báo giá/);
  assert.match(blocked.blockReason, /hệ số nào/);
  assert.equal(quoteCoverage(ctx, 'SEA Y', { weightKg: 10 }, 5000).blockReason, null, 'sheet khác vẫn báo giá được');
  await skill.answerClarification(b.id, q.id, { selected_option_value: 'D6000', editor_name: 'An' });
  assert.equal(quoteCoverage(await coverage(b.id), 'AIR X', { weightKg: 10 }, 6000).blockReason, null);
});

test('câu không gắn sheet chọn khóa: khóa cả bảng', async () => {
  const b = await seed();
  await skill.answerClarification(b.id, b.byKey('RANGE_ALL').id, { selected_option_value: 'AI_HOLD', editor_name: 'An' });
  assert.match(quoteCoverage(await coverage(b.id), 'AIR X', { weightKg: 10 }, 5000).blockReason, /^Bảng giá này đang khóa/);
});

test('trả lời bằng chữ: hiểu ra một lựa chọn thì xem trước rồi áp; không hiểu thì báo rõ, không ghi gì', async () => {
  const b = await seed();
  const q = b.byKey('DIM_AIR');
  const view = await skill.answerClarification(b.id, q.id, { free_text_answer: 'dùng 6000 nhé', preview: true });
  assert.equal(view.summary_vi, 'Hệ số 6000');
  await skill.answerClarification(b.id, q.id, { free_text_answer: 'dùng 6000 nhé', preview_token: view.preview_token, editor_name: 'An' });
  assert.deepEqual((await items(b.id)).map((i) => i.dimDivisor), [6000, 6000, 6000]);

  const vat = b.byKey('VAT_AIR');
  await assert.rejects(
    skill.answerClarification(b.id, vat.id, { free_text_answer: 'để em hỏi lại sếp', editor_name: 'An' }),
    (err) => err.status === 400 && /chưa áp gì vào bảng giá/.test(err.message),
  );
  const still = await prisma.clarificationQuestion.findUnique({ where: { id: vat.id } });
  assert.equal(still.status, 'OPEN', 'câu vẫn mở, không âm thầm đóng');
  assert.deepEqual(optionFromText('8', vat.suggested_options)?.value, 'V8');
});

test('bảng đã áp dụng: vẫn sửa được câu AI hỏi, số mới vào bảng ngay; câu máy hỏi thì không', async () => {
  const b = await seed('ACTIVE');
  await skill.answerClarification(b.id, b.byKey('VAT_AIR').id, { selected_option_value: 'V8', editor_name: 'An' });
  assert.ok((await items(b.id)).every((i) => i.vatStatus === 'EXCL' && i.vatRatePercent === 8));
  await skill.answerClarification(b.id, b.byKey('VAT_AIR').id, { selected_option_value: 'VIN', editor_name: 'Bình' });
  assert.ok((await items(b.id)).every((i) => i.vatStatus === 'INCLUDED'));
  const machine = (await prisma.clarificationQuestion.findMany({ where: { batchId: b.id, NOT: { questionKey: { startsWith: 'AI_' } }, category: { not: 'PRICING_RULE' } } }))[0];
  assert.ok(machine, 'phải có câu máy hỏi để thử');
  // Thông báo nói bằng lời người dùng, không lộ mã trạng thái
  await assert.rejects(skill.answerClarification(b.id, machine.id, { free_text_answer: 'x' }),
    (e) => /"Chờ duyệt"/.test(e.message) && /"Đang áp dụng"/.test(e.message) && !/PENDING_REVIEW|ACTIVE/.test(e.message));
});

test('biên bản ghi đúng việc đã làm: khóa báo giá, đổi DIM; không ghi chung "chỉ ghi nhận"', async () => {
  const b = await seed();
  await skill.answerClarification(b.id, b.byKey('DIM_AIR').id, { selected_option_value: 'D6000', editor_name: 'An' });
  await skill.answerClarification(b.id, b.byKey('RANGE_ALL').id, { selected_option_value: 'AI_HOLD', editor_name: 'An' });
  const log = await buildQaLog(prisma, b.id);
  const applied = (key) => log.questions.find((q) => q.question.includes(key))?.applied?.action;
  assert.match(applied('hệ số nào'), /DIM/);
  assert.match(applied('pin'), /Khóa báo giá/);
});

test('tỷ giá gõ tay: đọc đúng số kiểu Việt Nam, chỉ nhận ngoại tệ đang hỏi', () => {
  assert.deepEqual(parseFxText('USD 25.400', 'USD'), { USD: 25400 });
  assert.deepEqual(parseFxText('1 USD = 25.400 VND, EUR: 27.100,5', 'USD, EUR'), { USD: 25400, EUR: 27100.5 });
  assert.deepEqual(parseFxText('25400', 'USD'), { USD: 25400 });
  assert.equal(parseFxText('25400', 'USD, EUR'), null, 'thiếu hai ngoại tệ mà chỉ có một số: không đoán');
  assert.equal(parseFxText('JPY 170', 'USD'), null);
  assert.deepEqual(parseFxText('25.400 cho USD nhé', 'USD'), { USD: 25400 });
  assert.deepEqual(parseFxText('lấy 25.400 cho nhanh', 'USD'), { USD: 25400 }, 'chữ "CHO" không phải ngoại tệ');
  assert.equal(parseFxText('USD 25.400 hoặc USD 25.500', 'USD'), null, 'hai số khác nhau: không đoán');
});

test('đổi ý ở câu AI hỏi: chọn "đúng như file" thì số đã đổi trả về như cũ; dòng người khác sửa sau thì giữ', async () => {
  const b = await seed();
  const vat = b.byKey('VAT_AIR');
  assert.equal(vat.suggested_options.at(-1).value, 'AI_KEEP', 'luôn có lựa chọn "đúng như file"');
  await skill.answerClarification(b.id, b.byKey('DIM_AIR').id, { selected_option_value: 'D6000', editor_name: 'An' });
  await skill.answerClarification(b.id, vat.id, { selected_option_value: 'V8', editor_name: 'An' });
  await skill.answerClarification(b.id, b.byKey('ROUND_AIR').id, { selected_option_value: 'R1', editor_name: 'An' });
  // Người duyệt tự sửa tay một dòng sau đó: không được ghi đè khi hoàn tác
  await prisma.candidateItem.update({ where: { id: `${b.id}-i0` }, data: { dimDivisor: 4000 } });

  await skill.answerClarification(b.id, b.byKey('DIM_AIR').id, { selected_option_value: 'D7777', editor_name: 'Bình' });
  await skill.answerClarification(b.id, vat.id, { selected_option_value: 'AI_KEEP', editor_name: 'Bình' });
  await skill.answerClarification(b.id, b.byKey('ROUND_AIR').id, { selected_option_value: 'AI_HOLD', editor_name: 'Bình' });
  const rows = await items(b.id);
  assert.deepEqual(rows.map((i) => i.dimDivisor), [4000, 5000, 6000]);
  assert.deepEqual(rows.map((i) => [i.vatStatus, i.vatRatePercent]), [['INCLUDED', 0], ['INCLUDED', 0], ['INCLUDED', 0]]);
  assert.deepEqual(rows.map((i) => i.weightStep), [0.5, 0.5, 0.5]);
  const undo = await prisma.candidateEditLog.findMany({ where: { batchId: b.id, reason: { startsWith: 'Hoàn tác' } } });
  assert.equal(undo.length, 1 + 3 + 2, 'mỗi dòng trả lại đều có lịch sử');
  assert(undo.every((l) => l.editedBy === 'Bình'));
  // Chọn lại 6000 rồi lại 5000: lần trước không bị tính lặp
  await skill.answerClarification(b.id, b.byKey('DIM_AIR').id, { selected_option_value: 'D6000', editor_name: 'An' });
  await skill.answerClarification(b.id, b.byKey('DIM_AIR').id, { selected_option_value: 'D6000', editor_name: 'An' });
  await skill.answerClarification(b.id, b.byKey('DIM_AIR').id, { selected_option_value: 'D7777', editor_name: 'An' });
  assert.deepEqual((await items(b.id)).map((i) => i.dimDivisor), [4000, 5000, 6000]);
});

test('làm tròn tiền: ngoại tệ giữ 2 số lẻ (0,3 USD không thành 0), VND làm tròn đồng', () => {
  const { roundMoney } = dist('modules/parser/parser.dispatcher');
  assert.equal(roundMoney(0.3, 'USD'), 0.3);
  assert.equal(roundMoney(1.235, 'EUR'), 1.24);
  assert.equal(roundMoney(12345.6, 'VND'), 12346);
});

test('câu AI hỏi không nhận dữ liệu tự gửi (payload), chỉ nhận lựa chọn có sẵn hoặc câu trả lời bằng lời', async () => {
  const b = await seed();
  await assert.rejects(
    skill.answerClarification(b.id, b.byKey('VAT_AIR').id, { payload: { hold_quote: true, vat_status: 'EXCL', vat_rate_percent: 99 } }),
    /đáp án có sẵn/,
  );
  assert.ok((await items(b.id)).every((i) => i.vatStatus === 'INCLUDED'));
});

test('ô chưa đọc: đã đối chiếu là không cần thì báo giá không nhắc lại; chọn "có cần dùng" thì vẫn nhắc', async () => {
  const b = await seed();
  const unreadCells = [
    { sheetName: 'AIR X', count: 2, sample: [{ cellAddress: 'P53', value: 1 }, { cellAddress: 'P54', value: 1 }] },
    { kind: 'TEXT', sheetName: 'AIR X', count: 1, sample: [{ cellAddress: 'A90', value: 'phí 50.000' }] },
  ];
  await prisma.candidateBatch.update({ where: { id: b.id }, data: { parserVersion: JSON.stringify({ aiUsed: true, aiAuditQuestions: AUDIT, unreadCells }) } });
  const { questions } = await skill.syncAndListClarifications(b.id);
  const q = (key) => questions.find((x) => x.question_key === key);
  const warned = async () => (await coverage(b.id)).unread.map((u) => u.kind ?? 'CELLS').sort();
  assert.deepEqual(await warned(), ['CELLS', 'TEXT']);
  await skill.answerClarification(b.id, q('UNREAD_CELLS:AIR X').id, { selected_option_value: 'ACK_UNREAD_OK', editor_name: 'An' });
  await skill.answerClarification(b.id, q('UNREAD_TEXT:AIR X').id, { selected_option_value: 'UNREAD_NEEDED', editor_name: 'An' });
  assert.deepEqual(await warned(), ['TEXT']);
});

test('đọc lại file: câu AI trùng khít được trả lời lại và áp lại lên dữ liệu mới; câu đổi nội dung thì để người dùng trả lời', async () => {
  const b = await seed();
  await skill.answerClarification(b.id, b.byKey('DIM_AIR').id, { selected_option_value: 'D6000', editor_name: 'An' });
  await skill.answerClarification(b.id, b.byKey('VAT_AIR').id, { selected_option_value: 'V8', editor_name: 'An' });
  const previous = await skill.previousAnswers(b.id);
  assert.equal(previous.filter((p) => p.questionKey.startsWith('AI_AUDIT:')).length, 2);

  // Như "Đọc lại file": dòng giá dựng lại từ file, câu hỏi tạo lại từ đầu; AI lần này hỏi câu VAT khác đi
  await prisma.clarificationQuestion.deleteMany({ where: { batchId: b.id } });
  await prisma.candidateEditLog.deleteMany({ where: { batchId: b.id } });
  await prisma.candidateItem.updateMany({ where: { batchId: b.id }, data: { dimDivisor: 5000, vatStatus: 'INCLUDED', vatRatePercent: 0 } });
  const audit = AUDIT.map((a) => (a.audit_key === 'VAT_AIR' ? { ...a, question_vi: 'Sheet AIR X có ngoại lệ VAT nào không?' } : a));
  await prisma.candidateBatch.update({ where: { id: b.id }, data: { parserVersion: JSON.stringify({ aiUsed: true, aiAuditQuestions: audit }) } });
  await skill.syncAndListClarifications(b.id);

  assert.equal(await skill.replayPreviousAnswers(b.id, previous), previous.length - 1);
  assert.deepEqual((await items(b.id)).map((i) => i.dimDivisor), [6000, 6000, 6000]);
  assert.deepEqual((await items(b.id)).map((i) => i.vatStatus), ['INCLUDED', 'INCLUDED', 'INCLUDED']);
  const qs = await prisma.clarificationQuestion.findMany({ where: { batchId: b.id, questionKey: { startsWith: 'AI_AUDIT:' } } });
  const dim = qs.find((q) => q.questionKey === 'AI_AUDIT:DIM_AIR');
  assert.notEqual(dim.status, 'OPEN');
  assert.match(dim.answeredBy, /^An · giữ từ lần đọc trước/);
  assert.equal(qs.find((q) => q.questionKey === 'AI_AUDIT:VAT_AIR').status, 'OPEN');
});

test('đọc lại file: câu thường cũng giữ: PPXD gõ số tay áp lại đúng số; câu trả lời bằng lời đã diễn giải thì để mở', async () => {
  const b = await seed();
  await prisma.candidateItem.updateMany({ where: { batchId: b.id }, data: { fuelStatus: 'UNKNOWN' } });
  const { questions } = await skill.syncAndListClarifications(b.id);
  const fuelQ = questions.find((q) => q.question_key === 'SHEET_FUEL:AIR X');
  assert.ok(fuelQ, 'phải có câu PPXD');
  await skill.answerClarification(b.id, fuelQ.id, { payload: { fuel_status: 'EXCL', fuel_rate_percent: 20 }, editor_name: 'Bình' });
  assert.deepEqual((await items(b.id)).map((i) => [i.fuelStatus, i.fuelRatePercent]), [['EXCL', 20], ['EXCL', 20], ['EXCL', 20]]);
  const previous = await skill.previousAnswers(b.id);
  assert.deepEqual(previous.find((p) => p.questionKey === 'SHEET_FUEL:AIR X').payload, { fuel_status: 'EXCL', fuel_rate_percent: 20 });

  await prisma.clarificationQuestion.deleteMany({ where: { batchId: b.id } });
  await prisma.candidateItem.updateMany({ where: { batchId: b.id }, data: { fuelStatus: 'UNKNOWN', fuelRatePercent: null } });
  await skill.syncAndListClarifications(b.id);
  await skill.replayPreviousAnswers(b.id, previous);
  assert.deepEqual((await items(b.id)).map((i) => [i.fuelStatus, i.fuelRatePercent]), [['EXCL', 20], ['EXCL', 20], ['EXCL', 20]]);
  const again = await prisma.clarificationQuestion.findFirst({ where: { batchId: b.id, questionKey: 'SHEET_FUEL:AIR X' } });
  assert.notEqual(again.status, 'OPEN');
  assert.match(again.answeredBy, /^Bình · giữ từ lần đọc trước/);
});

test('đọc lại file: giá sửa tay và phụ phí đã duyệt được giữ khi file đọc ra đúng số cũ; số khác thì báo, không đoán', async () => {
  const { CandidateService } = dist('modules/candidate/candidate.service');
  const { captureManualEdits, replayManualEdits, carryMessage } = dist('modules/intake/manual-edits-carry');
  const candidate = new CandidateService(prisma);
  const b = await seed();
  const receiptId = `r-${b.id}`;
  const rule = (id, name, amount, row) => ({
    id, receiptId, partnerId: 'P', ruleCategory: 'COMMODITY', targetRegion: 'ALL', commodityNameVi: name,
    surchargeAmount: amount, surchargeUnit: 'PER_SHIPMENT', currency: 'VND', ruleStatus: 'PENDING_REVIEW',
    sourceSheetName: 'AIR X', sourceRowIndex: row,
  });
  await prisma.surchargeRule.createMany({ data: [rule(`${b.id}-pin`, 'Pin', 100, 10), rule(`${b.id}-loa`, 'Loa', 500, 11)] });

  await candidate.updateItem(`${b.id}-i0`, { base_rate: 120000, editor_name: 'Chi' });
  await candidate.updateItem(`${b.id}-i1`, { base_rate: 130000, editor_name: 'Chi' });
  await candidate.reviewSurchargeRule(`${b.id}-pin`, { rule_status: 'APPROVED', surcharge_amount: 300000, reviewer_name: 'Chi' });
  await candidate.reviewSurchargeRule(`${b.id}-loa`, { rule_status: 'APPROVED', reviewer_name: 'Chi' });
  const snap = await captureManualEdits(prisma, b.id, receiptId);

  // Như "Đọc lại file": mọi dòng tạo lại với id mới; dòng 2 lần này đọc ra 110.000, phụ phí Loa đọc ra 600
  const old = await items(b.id);
  await prisma.candidateEditLog.deleteMany({ where: { batchId: b.id } });
  await prisma.candidateItem.deleteMany({ where: { batchId: b.id } });
  await prisma.surchargeRule.deleteMany({ where: { receiptId } });
  for (const [n, i] of old.entries()) {
    const { id, createdAt, ...rest } = i;
    await prisma.candidateItem.create({ data: { ...rest, id: `${b.id}-new${n}`, baseRate: n === 1 ? 110000 : 100000, ruleCheckStatus: 'VALID', ruleViolationReasons: '[]' } });
  }
  await prisma.surchargeRule.createMany({ data: [rule(`${b.id}-pin2`, 'Pin', 100, 10), rule(`${b.id}-loa2`, 'Loa', 600, 11)] });

  const res = await replayManualEdits(prisma, b.id, receiptId, snap);
  assert.equal(res.kept, 2);
  assert.equal(res.skipped.length, 2);
  assert.deepEqual((await items(b.id)).map((i) => i.baseRate), [120000, 110000, 100000]);
  const log = await prisma.candidateEditLog.findFirst({ where: { itemId: `${b.id}-new0` } });
  assert.equal(log.editedBy, 'Chi · giữ từ lần đọc trước');
  assert.equal(log.oldValue, '100000');
  const pin = await prisma.surchargeRule.findUnique({ where: { id: `${b.id}-pin2` } });
  assert.equal(pin.surchargeAmount, 300000);
  assert.equal(pin.ruleStatus, 'APPROVED');
  assert.equal(pin.verifiedBy, 'Chi · giữ từ lần đọc trước');
  const loa = await prisma.surchargeRule.findUnique({ where: { id: `${b.id}-loa2` } });
  assert.equal(loa.ruleStatus, 'PENDING_REVIEW');
  assert.equal(loa.verifiedBy, null);
  const msg = carryMessage(res);
  assert.match(msg, /Đã giữ 2 chỗ/);
  assert.match(msg, /giá dòng 3 sheet AIR X: file đọc ra số khác/);
  assert.match(msg, /phụ phí "Loa".*số khác lúc duyệt/);

  // Đọc lại lần nữa mà không sửa gì thêm: vẫn giữ, không nhân đôi hậu tố
  const snap2 = await captureManualEdits(prisma, b.id, receiptId);
  assert.equal(snap2.items.length, 1);
  const res2 = await replayManualEdits(prisma, b.id, receiptId, snap2);
  assert.equal(res2.skipped.length, 0);
  const { withCarrySuffix } = dist('domain/carry-label');
  assert.equal(withCarrySuffix(withCarrySuffix('Chi')), 'Chi · giữ từ lần đọc trước');
  assert.equal((await prisma.surchargeRule.findUnique({ where: { id: `${b.id}-pin2` } })).verifiedBy, 'Chi · giữ từ lần đọc trước');
});

test('đọc lại file: ngày hiệu lực người dùng đã chọn vẫn ghi đúng người chọn, không thành "từ file gốc"', async () => {
  const b = await seed();
  await prisma.candidateBatch.update({ where: { id: b.id }, data: { effectiveFrom: null } });
  const { questions } = await skill.syncAndListClarifications(b.id);
  const q = questions.find((x) => x.question_key === 'BATCH_EFFECTIVE_FROM');
  await skill.answerClarification(b.id, q.id, { payload: { effective_from: '2026-12-20' }, editor_name: 'Dung' });
  const previous = await skill.previousAnswers(b.id);

  // Đọc lại: ngày của bản giữ nguyên nên câu tự đóng bằng máy
  await prisma.clarificationQuestion.deleteMany({ where: { batchId: b.id } });
  await skill.syncAndListClarifications(b.id);
  const auto = await prisma.clarificationQuestion.findFirst({ where: { batchId: b.id, questionKey: 'BATCH_EFFECTIVE_FROM' } });
  assert.equal(auto.answeredBy, 'SYSTEM_EXTRACTOR');
  await skill.replayPreviousAnswers(b.id, previous);
  await skill.syncAndListClarifications(b.id);
  const again = await prisma.clarificationQuestion.findFirst({ where: { batchId: b.id, questionKey: 'BATCH_EFFECTIVE_FROM' } });
  assert.equal(again.answeredBy, 'Dung · giữ từ lần đọc trước');
  assert.match(again.answerRaw, /2026-12-20/);
});

test('F56: đọc lại không giữ ngày máy tự nhận ở lần trước; giữ ngày người chọn và ngày của bản chỉnh sửa', () => {
  const { keptEffectiveFrom } = dist('modules/intake/intake.service');
  const sys = [{ questionKey: 'BATCH_EFFECTIVE_FROM', answeredBy: 'SYSTEM_EXTRACTOR' }];
  const person = [{ questionKey: 'BATCH_EFFECTIVE_FROM', answeredBy: 'Dung · giữ từ lần đọc trước' }];
  assert.equal(keptEffectiveFrom({ effectiveFrom: '2025-07-14', versionNumber: 1 }, sys), null);
  assert.equal(keptEffectiveFrom({ effectiveFrom: '2025-07-14', versionNumber: 1 }, []), null);
  assert.equal(keptEffectiveFrom({ effectiveFrom: '2026-12-20', versionNumber: 1 }, person), '2026-12-20');
  assert.equal(keptEffectiveFrom({ effectiveFrom: '2026-12-20', versionNumber: 2 }, sys), '2026-12-20');
});

test('đọc lại file: chỉ đổi % PPXD hàng loạt (không đổi trạng thái) cũng có lịch sử và được giữ', async () => {
  const { CandidateService } = dist('modules/candidate/candidate.service');
  const { captureManualEdits, replayManualEdits } = dist('modules/intake/manual-edits-carry');
  const candidate = new CandidateService(prisma);
  const b = await seed();
  const id = `${b.id}-i2`;
  await candidate.updateItem(id, { fuel_status: 'EXCL', fuel_rate_percent: 10, editor_name: 'Em' });
  await candidate.bulkUpdateItems(b.id, [id], 'EXCL', 'Em', undefined, undefined, 15);
  const logs = await prisma.candidateEditLog.findMany({ where: { itemId: id, fieldName: 'fuel_rate_percent' }, orderBy: { editedAt: 'asc' } });
  assert.deepEqual(logs.map((l) => l.newValue).sort(), ['10', '15']);
  const snap = await captureManualEdits(prisma, b.id, `r-${b.id}`);

  await prisma.candidateEditLog.deleteMany({ where: { batchId: b.id } });
  await prisma.candidateItem.update({ where: { id }, data: { fuelStatus: 'INCLUDED', fuelRatePercent: null, baselineAllinRate: 100000 } });
  const res = await replayManualEdits(prisma, b.id, `r-${b.id}`, snap);
  assert.equal(res.skipped.length, 0);
  const item = await prisma.candidateItem.findUnique({ where: { id } });
  assert.deepEqual([item.fuelStatus, item.fuelRatePercent, item.baselineAllinRate], ['EXCL', 15, 115000]);
});

test('đọc lại file: đổi % VAT cả sheet mà vẫn Chưa gồm VAT (8% -> 10%) cũng có lịch sử và được giữ', async () => {
  const { CandidateService } = dist('modules/candidate/candidate.service');
  const { captureManualEdits, replayManualEdits } = dist('modules/intake/manual-edits-carry');
  const candidate = new CandidateService(prisma);
  const b = await seed();
  await prisma.candidateItem.updateMany({ where: { batchId: b.id }, data: { vatStatus: 'EXCL', vatRatePercent: 8 } });
  const res1 = await candidate.bulkUpdateItems(b.id, [], undefined, 'Em', undefined, 'AIR X', undefined, 'EXCL', 10);
  assert.equal(res1.updatedCount, 3);
  const logs = await prisma.candidateEditLog.findMany({ where: { batchId: b.id, fieldName: 'vat_rate_percent' } });
  assert.deepEqual(logs.map((l) => [l.oldValue, l.newValue, l.editedBy]), [['8', '10', 'Em'], ['8', '10', 'Em'], ['8', '10', 'Em']]);
  // bấm lại cùng mức: không thêm lịch sử
  await candidate.bulkUpdateItems(b.id, [], undefined, 'Em', undefined, 'AIR X', undefined, 'EXCL', 10);
  assert.equal(await prisma.candidateEditLog.count({ where: { batchId: b.id, fieldName: 'vat_rate_percent' } }), 3);
  const snap = await captureManualEdits(prisma, b.id, `r-${b.id}`);

  // đọc lại: file vẫn ghi 8%
  await prisma.candidateEditLog.deleteMany({ where: { batchId: b.id } });
  await prisma.candidateItem.updateMany({ where: { batchId: b.id }, data: { vatStatus: 'EXCL', vatRatePercent: 8 } });
  const res = await replayManualEdits(prisma, b.id, `r-${b.id}`, snap);
  assert.equal(res.skipped.length, 0);
  assert.deepEqual((await items(b.id)).map((i) => [i.vatStatus, i.vatRatePercent]), [['EXCL', 10], ['EXCL', 10], ['EXCL', 10]]);
});

test('F109: Ops sửa PPXD (từng dòng, hàng loạt) trên bảng USD giữ 2 số lẻ; cộng % không thiếu 1 đ', async () => {
  const { CandidateService } = dist('modules/candidate/candidate.service');
  const { addPercent } = dist('domain/percent');
  const candidate = new CandidateService(prisma);
  const b = await seed();
  const usd = `${b.id}-i1`;
  const vnd = `${b.id}-i2`;
  await prisma.candidateItem.update({ where: { id: usd }, data: { currency: 'USD', baseRate: 5.5 } });
  await prisma.candidateItem.update({ where: { id: vnd }, data: { baseRate: 1666650 } });
  await candidate.updateItem(usd, { fuel_status: 'EXCL', fuel_rate_percent: 10, editor_name: 'Em' });
  assert.equal((await prisma.candidateItem.findUnique({ where: { id: usd } })).baselineAllinRate, 6.05, 'sửa từng dòng: 5,5 USD + 10% = 6,05');
  await candidate.bulkUpdateItems(b.id, [usd, vnd], 'EXCL', 'Em', undefined, undefined, 15);
  assert.equal((await prisma.candidateItem.findUnique({ where: { id: usd } })).baselineAllinRate, 6.33, 'hàng loạt: 5,5 USD + 15% = 6,325 → 6,33');
  assert.equal((await prisma.candidateItem.findUnique({ where: { id: vnd } })).baselineAllinRate, 1916648, '1.666.650 + 15% = 1.916.647,5 → 1.916.648');
  assert.equal(addPercent(1666650, 15), 1916648);
  assert.equal(addPercent(5.5, 15, 2), 6.33);
});
