// Đi cả luồng cho mọi file trong thư mục tn/: nạp → trả lời → chốt → áp dụng → so sánh → báo giá.
//   npm run flow:check                 (cần npm run build trước)
//   npm run flow:check -- <thư mục>    chạy bộ file khác; NCC không tự nhận ra thì lấy tên thư mục con
// Chạy trên database và kho file TẠM, không đụng dữ liệu thật, không gọi AI.
// Các đáp án và tỷ giá dưới đây là giả định để đi hết luồng, KHÔNG phải số thật.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const backend = path.resolve(__dirname, '..');
const sources = path.resolve(process.argv[2] || path.resolve(backend, '../tn'));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-flow-'));
process.env.K33_STORAGE_DIR = path.join(temp, 'raw');
const dist = (name) => require(path.join(backend, 'dist', name));
const FAKE_FX = { USD: 25000, EUR: 28000, GBP: 32000, AUD: 17000, NZD: 15000, CAD: 18000, $: 25000 };

const problems = [];
const report = (file, stage, text) => problems.push({ file, stage, text });

async function services() {
  const schema = fs.readFileSync(path.join(backend, 'prisma/schema.prisma'), 'utf8').replace(/url\s*=\s*"[^"]*"/, 'url = "file:./flow.db"');
  fs.writeFileSync(path.join(temp, 'schema.prisma'), schema);
  execFileSync(process.execPath, [path.join(backend, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', path.join(temp, 'schema.prisma')], { stdio: 'pipe' });
  const { PrismaService } = dist('infrastructure/prisma/prisma.service');
  const prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(temp, 'flow.db').replace(/\\/g, '/')}` } } });
  await prisma.$connect();
  const gateway = { isConfigured: () => false, trackRun: async (_model, work) => ({ result: await work(), usage: { calls: 0 } }) };
  const { SkillService } = dist('modules/skill/skill.service');
  const { IntakeService } = dist('modules/intake/intake.service');
  const { ParserDispatcher } = dist('modules/parser/parser.dispatcher');
  const { AiVisionParserStrategy } = dist('modules/parser/strategies/ai-vision.strategy');
  const { GuidanceService } = dist('modules/guidance/guidance.service');
  const skill = new SkillService(prisma, gateway);
  return {
    prisma,
    skill,
    intake: new IntakeService(prisma, new ParserDispatcher(new AiVisionParserStrategy(gateway), gateway), skill, new GuidanceService(prisma, gateway)),
    candidate: new (dist('modules/candidate/candidate.service').CandidateService)(prisma),
    quote: new (dist('modules/quote/quote.service').QuoteService)(prisma, gateway),
  };
}

/** Đáp án của một người duyệt "bình thường": đã gồm phí/thuế, duyệt số file ghi, bỏ qua ô chưa đọc. */
function chooseAnswer(question) {
  const options = question.suggested_options;
  const by = (test) => options.find(test);
  if (question.question_key === 'BATCH_FOREIGN_CURRENCY') {
    const currencies = String(question.target_cell_or_ref || '').split(/[,\s]+/).filter(Boolean);
    return { payload: { rates: Object.fromEntries(currencies.map((c) => [c, FAKE_FX[c] || 20000])) } };
  }
  // Quy tắc tính giá: chọn cách tính đầu tiên (gợi ý của đại lý nếu có), không chọn "hỏi đại lý" vì sheet mới sẽ bị khóa
  if (question.question_key.startsWith('RULE_')) {
    const rule = options.find((o) => o.value !== 'ASK_SUPPLIER');
    return rule ? { selected_option_value: rule.value } : null;
  }
  const picked =
    by((o) => o.payload.fuel_status === 'INCLUDED') ||
    by((o) => o.payload.vat_status === 'INCLUDED') ||
    by((o) => o.value === 'ACK_UNREAD_OK') ||
    by((o) => o.action === 'SET_SURCHARGE_AMOUNT' && o.payload.rule_status !== 'HOLD') ||
    by((o) => o.action !== 'DROP_PRICE_CELL') ||
    options[0];
  return picked ? { selected_option_value: picked.value } : null;
}

async function answerAll(app, file, batchId) {
  const failed = new Set();
  let answered = 0;
  for (let round = 0; round < 200; round += 1) {
    const { questions } = await app.skill.syncAndListClarifications(batchId);
    const open = questions.find((q) => q.status === 'OPEN' && (q.severity === 'BLOCKER' || q.question_key.startsWith('RULE_')) && !failed.has(q.question_key));
    if (!open) break;
    const answer = chooseAnswer(open);
    try {
      if (!answer) throw new Error('câu bắt buộc không có đáp án để chọn');
      await app.skill.answerClarification(batchId, open.id, answer);
      answered += 1;
      const after = (await app.skill.syncAndListClarifications(batchId)).questions.find((q) => q.id === open.id);
      if (after && after.status === 'OPEN') {
        failed.add(open.question_key);
        report(file, 'trả lời', `đã trả lời nhưng câu vẫn mở: ${open.question_key}`);
      }
    } catch (error) {
      failed.add(open.question_key);
      report(file, 'trả lời', `${open.question_key}: ${error.message}`);
    }
  }
  return answered;
}

async function reviewRules(app, file, batchId) {
  const { isOptionalRule, isUnreviewedRule } = dist('domain/rule-review');
  const batch = await app.prisma.candidateBatch.findUnique({ where: { id: batchId } });
  // Đúng những khoản màn hình duyệt cho chọn: chưa ai chốt, không tính bảng tra mã vùng
  const pending = (await app.prisma.surchargeRule.findMany({
    where: { receiptId: batch.receiptId, ruleCategory: { not: 'REMOTE_ZIPCODE' } },
  })).filter(isUnreviewedRule);
  const counts = {};
  for (const [name, rules] of [['bắt buộc', pending.filter((r) => !isOptionalRule(r))], ['duyệt khi cần', pending.filter(isOptionalRule)]]) {
    if (rules.length === 0) continue;
    const result = await app.candidate.bulkReviewSurchargeRules(batchId, rules.map((r) => r.id), 'APPROVED', 'flow-check');
    const skipped = result.skipped || [];
    counts[name] = { total: rules.length, skipped: skipped.length };
    if (skipped.length) {
      report(file, 'duyệt phụ phí', `"Chọn tất cả → Duyệt" nhóm ${name}: ${skipped.length}/${rules.length} khoản không duyệt được`);
      if (name === 'bắt buộc') await app.candidate.bulkReviewSurchargeRules(batchId, skipped.map((s) => s.id), 'HOLD', 'flow-check');
    }
  }
  return counts;
}

async function approve(app, file, batchId, afterAnswers) {
  const summary = await app.intake.getBatchSummary(batchId);
  const findings = summary.validator_findings.filter((f) => f.must_confirm && !f.reviewed);
  if (findings.length) {
    report(file, 'chốt', `bước 1 đã hết việc nhưng còn ${findings.length} chỗ phải xác nhận ở "Cần kiểm tra" mới chốt được`);
    await app.candidate.setFindingReviews(batchId, findings.map((f) => f.key), true, 'flow-check');
  }
  try {
    await app.candidate.approveBatch(batchId, 'flow-check');
    await app.candidate.activateBatch(batchId, 'flow-check');
    return true;
  } catch (error) {
    report(file, 'chốt', `không chốt được dù đã trả lời ${afterAnswers} câu: ${error.message}`);
    return false;
  }
}

function zipFor(region, zone) {
  // Lấy đầu số cuối danh sách: "9 , 8" → 80000, vì 90000 thuộc vùng "90,91,92,93"
  const list = /zip\s*code\s*((?:\d+\s*,?\s*)+)/i.exec(zone.normalize('NFC'));
  if (list) return list[1].split(/[\s,]+/).filter(Boolean).pop().padEnd(5, '0');
  if (region === 'USA') return /ngoài\s*cali|các\s*bang\s*còn\s*lại/i.test(zone.normalize('NFC')) ? '10001' : '90001';
  return { AU: '3000', UK: 'SW1A 1AA' }[region];
}

/** Mỗi dịch vụ thử một mức cân nằm trong bảng của chính nó: sheet nào không ra nổi một giá nào là đáng ngờ. */
async function quoteEveryService(app, file, batchId) {
  const { isLocalDelivery } = dist('modules/quote/customer-view');
  const items = (await app.prisma.candidateItem.findMany({ where: { batchId } })).filter((i) => !isLocalDelivery(i.destZone));
  let zipUnchecked = 0;
  const services = new Map();
  for (const item of items) services.set(item.serviceCode, [...(services.get(item.serviceCode) || []), item]);
  const sheets = new Map();
  for (const [serviceCode, rows] of services) {
    rows.sort((a, b) => a.weightFrom - b.weightFrom);
    const row = rows[Math.floor(rows.length / 2)];
    const sheet = sheets.get(row.sourceSheetName) || { ok: 0, total: 0, reasons: new Map() };
    sheets.set(row.sourceSheetName, sheet);
    sheet.total += 1;
    let reason;
    try {
      const request = {
        serviceCode, region: row.regionCode, weightKg: row.weightFrom || row.weightTo || 1,
        countryHint: { USA: 'USA', AU: 'AU', UK: 'UK', MULTI_ZONE: 'USA' }[row.regionCode], requireVat: false,
      };
      let result = await app.quote.simulateQuote({ ...request, destinationZip: zipFor(row.regionCode, row.destZone) });
      if (result.assumptions?.some((a) => a.code === 'REMOTE_AREA_UNCHECKED')) zipUnchecked += 1;
      if (result.is_quotable && !(result.sell_price > 0)) report(file, 'báo giá', `ra giá không hợp lệ ${result.sell_price}: ${row.sourceSheetName} · ${row.destZone}`);
      reason = result.is_quotable ? null : result.unquotable_reason;
    } catch (error) {
      reason = `LỖI: ${error.message}`;
    }
    if (reason === null) sheet.ok += 1;
    else {
      const key = reason.replace(/[0-9a-f-]{36}|\d+([.,]\d+)*/gi, '#').slice(0, 110);
      const seen = sheet.reasons.get(key) || { count: 0, sample: reason.slice(0, 200) };
      seen.count += 1;
      sheet.reasons.set(key, seen);
    }
  }
  if (zipUnchecked) console.log(`  ${zipUnchecked}/${services.size} dịch vụ ra giá kèm cảnh báo chưa kiểm được vùng xa (chưa gửi khách được)`);
  for (const [name, sheet] of sheets) {
    if (sheet.ok === sheet.total) continue;
    const top = [...sheet.reasons.values()].sort((a, b) => b.count - a.count)[0];
    report(file, 'báo giá', `sheet "${name}": ${sheet.total - sheet.ok}/${sheet.total} dịch vụ không ra giá. Lý do nhiều nhất: ${top.sample}`);
  }
  return { ok: [...sheets.values()].reduce((n, s) => n + s.ok, 0), total: services.size };
}

/** Cùng đầu vào thì bảng so sánh và báo giá chi tiết phải ra cùng một giá. */
async function compareMatchesQuote(app) {
  for (const [weightKg, destinationZip] of [[1, '10001'], [21, '90001'], [100, undefined]]) {
    const { options } = await app.quote.compareQuotes({ region: 'ALL', weightKg, destinationZip, requireVat: false });
    const quotable = options.filter((o) => o.is_quotable);
    const different = [];
    for (const option of quotable) {
      const single = await app.quote.simulateQuote({
        serviceCode: option.service_code, region: option.region, weightKg, destinationZip, requireVat: false,
      });
      if (!single.is_quotable || single.sell_price !== option.sell_price) {
        different.push(`${option.sheet_name} · ${option.dest_zone.slice(0, 50)}: so sánh ${option.sell_price}, chi tiết ${single.is_quotable ? single.sell_price : single.unquotable_reason.slice(0, 100)}`);
      }
    }
    console.log(`So sánh ${weightKg}kg ZIP ${destinationZip || '(trống)'}: ${quotable.length}/${options.length} phương án ra giá, ${different.length} lệch với báo giá chi tiết`);
    if (different.length) report('tất cả', 'so sánh', `${weightKg}kg ZIP ${destinationZip || '(trống)'}: ${different.length} phương án lệch, ví dụ ${different[0]}`);
  }
}

async function main() {
  const app = await services();
  // Chạy mặc định chỉ lấy file ngay trong tn/; chỉ định thư mục thì quét cả thư mục con
  const files = fs.readdirSync(sources, { recursive: Boolean(process.argv[2]) }).map(String).filter((f) => /\.xlsx$/i.test(f)).sort();
  const active = [];
  try {
    for (const name of files) {
      const file = name.normalize('NFC');
      const started = Date.now();
      try {
        const upload = (partner) => app.intake.processUpload(fs.readFileSync(path.join(sources, name)), path.basename(name),
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', partner);
        const { batchId } = await upload().catch((error) => {
          if (!/Không nhận ra nhà cung cấp/.test(error.message) || path.dirname(name) === '.') throw error;
          report(file, 'nạp', 'không tự nhận ra nhà cung cấp, người dùng phải nhập tên');
          return upload(path.basename(path.dirname(name)));
        });
        const answered = await answerAll(app, file, batchId);
        const rules = await reviewRules(app, file, batchId);
        const ok = await approve(app, file, batchId, answered);
        if (ok) active.push({ file, batchId });
        console.log(`${file}: ${answered} câu, phụ phí ${JSON.stringify(rules)}, ${ok ? 'đã áp dụng' : 'KHÔNG áp dụng được'} (${Math.round((Date.now() - started) / 1000)}s)`);
      } catch (error) {
        report(file, 'nạp', error.message);
      }
    }
    for (const { file, batchId } of active) {
      const batch = await app.prisma.candidateBatch.findUnique({ where: { id: batchId } });
      if (batch.batchStatus !== 'ACTIVE') report(file, 'áp dụng', `bị file khác thay thế (${batch.batchStatus})`);
      const quoted = await quoteEveryService(app, file, batchId);
      console.log(`${file}: ${quoted.ok}/${quoted.total} dịch vụ ra giá`);
    }
    await compareMatchesQuote(app);
  } finally {
    await app.prisma.$disconnect();
    fs.rmSync(temp, { recursive: true, force: true });
  }
  console.log(`\n=== ${problems.length} điểm cần xem ===`);
  for (const p of problems) console.log(`- [${p.stage}] ${p.file}: ${p.text}`);
  process.exitCode = problems.length ? 1 : 0;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 2;
});
