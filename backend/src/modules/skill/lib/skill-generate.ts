import { SkillContext } from './context';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { safeJsonParse, mapSkillToDto } from './shared';
import { SkillSheetOverride, SkillDefaults, SkillSurchargeTemplate, SuggestedOption, SkillQaEntry } from '../skill.types';
import { learnedAnswer, unanimous } from './clarification-sync';
import { remoteGroupKeys, ruleMemoryKey } from '../rule-memory';
import { answerMemoryKey } from '../answer-memory';
import { mergeSkillMemory, type MergedSkillMemory } from './skill-merge';
import { randomUUID as uuidv4 } from 'crypto';
import type { PartnerSkill, Prisma } from '@prisma/client';

/** Bảng ở các trạng thái này đã có người duyệt: ghi nhớ của nó mới được dùng ngay cho file sau */
const REVIEWED_BATCH_STATUSES = ['APPROVED', 'SCHEDULED', 'ACTIVE'];

export async function generatePartnerSkillFromBatch(ctx: SkillContext, batchId: string, createdBy = 'Ops Manager', activate = false) {
  const batch = await ctx.prisma.candidateBatch.findUnique({
    where: { id: batchId },
    include: { receipt: true },
  });
  if (!batch) {
    throw new NotFoundException('Không tìm thấy đợt bảng giá!');
  }

  const [items, surcharges, questions, artifacts, simOnlyCount] = await Promise.all([
    ctx.prisma.candidateItem.findMany({ where: { batchId } }),
    ctx.prisma.surchargeRule.findMany({ where: { receiptId: batch.receiptId } }),
    ctx.prisma.clarificationQuestion.findMany({
      where: {
        batchId,
        saveToSkill: 1,
        // "Đọc sẵn từ file" không phải đáp án của người: lần sau đọc lại từ file mới
        answeredBy: { notIn: ['SIMULATION_TEST', 'SYSTEM_EXTRACTOR'] },
        status: { in: ['ANSWERED', 'AUTO_RESOLVED_BY_SKILL'] },
      },
      orderBy: { createdAt: 'asc' },
    }),
    ctx.prisma.rawArtifact.findMany({ where: { receiptId: batch.receiptId } }),
    ctx.prisma.clarificationQuestion.count({
      where: { batchId, saveToSkill: 0, status: 'ANSWERED' },
    }),
  ]);

  const hasOpsConfirmedQa = questions.some(
    (q) => q.answeredBy && q.answeredBy !== 'SYSTEM_EXTRACTOR' && q.answeredBy !== 'SIMULATION_TEST',
  );
  if (simOnlyCount > 0 && !hasOpsConfirmedQa && batch.batchStatus === 'PENDING_REVIEW') {
    throw new BadRequestException(
      'Đáp án giả lập/kiểm thử (is_simulation=true) không được phép lưu vào Skill dùng cho lần sau — cần Ops xác nhận thật (OPS_CONFIRMED).',
    );
  }

  const sheetSignature = new Set<string>();
  for (const art of artifacts) {
    const cat = safeJsonParse<Array<{ sheetName?: string }>>(art.sheetCatalogJson, []);
    for (const entry of cat) {
      if (entry.sheetName) sheetSignature.add(entry.sheetName.trim());
    }
  }
  for (const item of items) {
    if (item.sourceSheetName) sheetSignature.add(item.sourceSheetName.trim());
  }

  // Build per-sheet overrides from actual resolved items
  const bySheet = new Map<string, typeof items>();
  for (const item of items) {
    const list = bySheet.get(item.sourceSheetName) || [];
    list.push(item);
    bySheet.set(item.sourceSheetName, list);
  }

  const sheetOverrides: SkillSheetOverride[] = [];
  for (const [sheetName, sheetItems] of bySheet.entries()) {
    const fuel = learnedAnswer(questions, 'FUEL', sheetName, sheetItems);
    const vat = learnedAnswer(questions, 'VAT', sheetName, sheetItems);
    sheetOverrides.push({
      sheetName,
      carrierCode: sheetItems[0].carrierCode || null,
      fuelStatus: fuel?.status ?? 'UNKNOWN',
      fuelRatePercent: fuel?.ratePercent ?? null,
      vatStatus: vat?.status ?? 'UNKNOWN',
      vatRatePercent: vat?.ratePercent ?? null,
    });
  }

  const defaultsOf = (overrides: SkillSheetOverride[]) => skillDefaultsOf(overrides, items[0]?.currency || 'VND', items[0]?.dimDivisor || 5000);

  // Chỉ nhớ khoản do người thật chốt; tên người gốc được giữ qua các lần áp lại
  const humanDecided = (s: { verifiedBy: string | null; ruleStatus: string }) =>
    Boolean(s.verifiedBy) && s.verifiedBy !== 'SIMULATION_TEST' && ['APPROVED', 'ACTIVE', 'HOLD'].includes(s.ruleStatus);
  const memoryOf = (s: { verifiedBy: string | null }, key: string | null) =>
    key ? { sourceKey: key, verifiedBy: (s.verifiedBy || '').split(' · theo ')[0] } : {};

  const remoteTemplates: SkillSurchargeTemplate[] = [];
  for (const group of remoteGroupKeys(surcharges).values()) {
    const [first] = group.rules;
    if (!group.rules.every((r) => humanDecided(r) && r.ruleStatus === first.ruleStatus)) continue;
    remoteTemplates.push({
      ruleCategory: first.ruleCategory,
      chargeScope: first.chargeScope,
      targetRegion: first.targetRegion,
      commodityCode: null,
      commodityNameVi: `Vùng xa ${first.zoneType || 'REMOTE'} (${group.rules.length} mã)`,
      surchargeAmount: first.surchargeAmount,
      surchargeUnit: first.surchargeUnit,
      ruleStatus: first.ruleStatus,
      sourceSheetName: first.sourceSheetName,
      ...memoryOf(first, group.key),
    });
  }

  const surchargeTemplates: SkillSurchargeTemplate[] = surcharges
    // Bảng mã ZIP không phải kiến thức dùng lại; khoản chưa người nào chốt thì không học
    .filter(
      (s) =>
        s.ruleCategory !== 'ZIP_ZONE_MAP' &&
        s.ruleCategory !== 'REMOTE_ZIPCODE' &&
        humanDecided(s),
    )
    .map((s): SkillSurchargeTemplate => ({
      ruleCategory: s.ruleCategory,
      chargeScope: s.chargeScope,
      targetRegion: s.targetRegion,
      commodityCode: s.commodityCode,
      commodityNameVi: s.commodityNameVi,
      surchargeAmount: s.surchargeAmount,
      surchargeUnit: s.surchargeUnit,
      ruleStatus: s.ruleStatus,
      sourceSheetName: s.sourceSheetName,
      ...memoryOf(s, ruleMemoryKey(s)),
    }))
    .concat(remoteTemplates);

  const remembered = (q: (typeof questions)[number]) => {
    const options = safeJsonParse<SuggestedOption[]>(q.suggestedOptionsJson, []);
    const chosen = options.find((o) => o.label === q.answerRaw);
    const memoryKey = chosen ? answerMemoryKey(q, chosen.value) : null;
    return chosen && memoryKey
      ? { memoryKey, optionLabel: chosen.label, answeredBy: (q.answeredBy || '').split(' · theo ')[0] }
      : {};
  };
  const qaHistory: SkillQaEntry[] = questions.map((q) => ({
    ...remembered(q),
    questionKey: q.questionKey,
    category: q.category,
    targetSheet: q.targetSheet,
    questionVi: q.questionVi,
    answerRaw: q.answerRaw,
    answeredAt: q.answeredAt,
  }));

  const partnerId = batch.receipt.partnerId;
  const partnerName = batch.receipt.partnerName;
  const nowIso = new Date().toISOString();

  // Mặc định là Nháp: chỉ tự điền cho file sau khi có người bấm "Kích hoạt".
  // Người duyệt chọn "Dùng câu trả lời này cho file sau" thì dùng ngay, nhưng chỉ khi bảng đã được duyệt.
  if (activate && !REVIEWED_BATCH_STATUSES.includes(batch.batchStatus || '')) {
    throw new BadRequestException('Bảng chưa được duyệt nên chưa dùng ghi nhớ này cho file sau được. Duyệt bảng trước, hoặc lưu ở dạng Nháp.');
  }
  const learned = { sheetSignature: Array.from(sheetSignature), sheetOverrides, surchargeTemplates, qaHistory };
  const created = await ctx.prisma.$transaction(async (tx) => {
    // Giữ quyền ghi ngay từ đầu (SQLite chỉ một người ghi): hai file của cùng đại lý duyệt gần như cùng lúc phải lần lượt,
    // nếu không cả hai cùng đọc bản mới nhất, cùng ra một số bản và cùng thành "Đang dùng", bản sau thiếu phần của bản trước.
    // Đã kiểm (Prisma 5.22): transaction SQLite mở bằng BEGIN IMMEDIATE và lệnh dưới vẫn gửi UPDATE khi đại lý chưa có
    // ghi nhớ nào (0 dòng), nên lần ghi nhớ đầu tiên cũng được giữ quyền ghi; test "duyệt cùng lúc" dùng đúng trường hợp này
    await tx.partnerSkill.updateMany({ where: { partnerId }, data: { version: { increment: 0 } } });
    const existingLatest = await tx.partnerSkill.findFirst({ where: { partnerId }, orderBy: { version: 'desc' } });
    const nextVersion = existingLatest ? existingLatest.version + 1 : 1;
    const skillCode = `SKILL_${partnerId.replace(/[^A-Z0-9_]/gi, '_').toUpperCase()}_V${nextVersion}`;
    let memory: typeof learned | MergedSkillMemory = learned;
    let keptFrom: { skillCode: string; sheets: string[] } | null = null;
    if (activate) {
      // N63: đại lý gửi nhiều file mà chỉ có một ghi nhớ đang dùng. Sheet có trong bảng này lấy theo bảng này,
      // sheet không có thì giữ phần của ghi nhớ đang dùng, thay vì xóa mất khi ghi nhớ cũ chuyển Lưu trữ.
      const current = await tx.partnerSkill.findFirst({ where: { partnerId, status: 'ACTIVE' }, orderBy: { version: 'desc' } });
      if (current) {
        const merged = mergeSkillMemory(learned, memoryPartsOf(current), current.skillCode);
        memory = merged;
        if (merged.keptSheets.length > 0) keptFrom = { skillCode: current.skillCode, sheets: merged.keptSheets };
      }
      // Mỗi đại lý chỉ một ghi nhớ đang dùng, giống nút "Kích hoạt"
      await tx.partnerSkill.updateMany({
        where: { partnerId, status: 'ACTIVE' },
        data: { status: 'ARCHIVED', updatedAt: nowIso },
      });
    }
    const defaults = defaultsOf(memory.sheetOverrides);
    const markdown = renderSkillMarkdown(ctx, {
      skillCode,
      version: nextVersion,
      partnerId,
      partnerName,
      sourceFilename: batch.receipt.sourceFilename,
      batchCode: batch.batchCode,
      sheetSignature: memory.sheetSignature,
      defaults,
      sheetOverrides: memory.sheetOverrides,
      surchargeTemplates: memory.surchargeTemplates,
      qaHistory: memory.qaHistory,
      createdBy,
      createdAt: nowIso,
      keptFrom,
    });
    return tx.partnerSkill.create({
    data: {
      id: uuidv4(),
      partnerId,
      partnerName,
      skillCode,
      version: nextVersion,
      status: activate ? 'ACTIVE' : 'DRAFT',
      sourceBatchId: batchId,
      sheetSignatureJson: JSON.stringify(memory.sheetSignature),
      defaultsJson: JSON.stringify(defaults),
      sheetOverridesJson: JSON.stringify(memory.sheetOverrides),
      surchargeTemplatesJson: JSON.stringify(memory.surchargeTemplates),
      qaHistoryJson: JSON.stringify(memory.qaHistory),
      skillMarkdown: markdown,
      appliedCount: 0,
      createdBy,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    });
  });

  return mapSkillToDto(ctx, created);
}

/** Chỉ coi là mặc định khi mọi sheet giống nhau; khác nhau thì để "chưa rõ" */
function skillDefaultsOf(overrides: SkillSheetOverride[], currency: string, dimDivisor: number): SkillDefaults {
  const fuelDefault = unanimous(overrides.map((o) => ({ status: o.fuelStatus, ratePercent: o.fuelRatePercent })));
  const vatDefault = unanimous(overrides.map((o) => ({ status: o.vatStatus, ratePercent: o.vatRatePercent })));
  return {
    vatStatus: vatDefault?.status ?? 'UNKNOWN',
    vatRatePercent: vatDefault?.ratePercent ?? null,
    fuelStatus: fuelDefault?.status ?? 'UNKNOWN',
    fuelRatePercent: fuelDefault?.ratePercent ?? null,
    currency,
    dimDivisor,
  };
}

function memoryPartsOf(row: PartnerSkill) {
  return {
    sheetSignature: safeJsonParse<string[]>(row.sheetSignatureJson, []),
    sheetOverrides: safeJsonParse<SkillSheetOverride[]>(row.sheetOverridesJson, []),
    surchargeTemplates: safeJsonParse<SkillSurchargeTemplate[]>(row.surchargeTemplatesJson, []),
    qaHistory: safeJsonParse<SkillQaEntry[]>(row.qaHistoryJson, []),
  };
}

/**
 * Bản Nháp được bấm "Kích hoạt": gộp với ghi nhớ đang dùng như lúc duyệt có bật ô ghi nhớ (N63), để sheet
 * không có trong bảng của bản Nháp không bị mất. Trả về các cột cần ghi lại cho bản Nháp.
 */
export async function mergeDraftWithActive(ctx: SkillContext, tx: Prisma.TransactionClient, draft: PartnerSkill, current: PartnerSkill) {
  const merged = mergeSkillMemory(memoryPartsOf(draft), memoryPartsOf(current), current.skillCode);
  const base = safeJsonParse<Partial<SkillDefaults>>(draft.defaultsJson, {});
  const defaults = skillDefaultsOf(merged.sheetOverrides, base.currency || 'VND', base.dimDivisor || 5000);
  const batch = draft.sourceBatchId
    ? await tx.candidateBatch.findUnique({ where: { id: draft.sourceBatchId }, include: { receipt: true } })
    : null;
  const skillMarkdown = renderSkillMarkdown(ctx, {
    skillCode: draft.skillCode,
    version: draft.version,
    partnerId: draft.partnerId,
    partnerName: draft.partnerName,
    sourceFilename: batch?.receipt.sourceFilename ?? '',
    batchCode: batch?.batchCode ?? '',
    sheetSignature: merged.sheetSignature,
    defaults,
    sheetOverrides: merged.sheetOverrides,
    surchargeTemplates: merged.surchargeTemplates,
    qaHistory: merged.qaHistory,
    createdBy: draft.createdBy || '',
    createdAt: draft.createdAt,
    keptFrom: merged.keptSheets.length > 0 ? { skillCode: current.skillCode, sheets: merged.keptSheets } : null,
  });
  return {
    sheetSignatureJson: JSON.stringify(merged.sheetSignature),
    defaultsJson: JSON.stringify(defaults),
    sheetOverridesJson: JSON.stringify(merged.sheetOverrides),
    surchargeTemplatesJson: JSON.stringify(merged.surchargeTemplates),
    qaHistoryJson: JSON.stringify(merged.qaHistory),
    skillMarkdown,
  };
}

export function buildAnswerScope(ctx: SkillContext, 
  batchId: string,
  targetSheet: string | null,
  applyToAll: boolean,
  missing: Array<Record<string, unknown>>,
) {
  if (!applyToAll && targetSheet) return { batchId, sourceSheetName: targetSheet };
  return {
    batchId,
    OR: [...(targetSheet ? [{ sourceSheetName: targetSheet }] : []), ...missing],
  };
}

export function inferActionFromCategory(ctx: SkillContext, category: string): string {
  switch (category) {
    case 'EFFECTIVE_DATE':
      return 'SET_EFFECTIVE_DATE';
    case 'FUEL':
      return 'SET_FUEL';
    case 'VAT':
      return 'SET_VAT';
    case 'SURCHARGE_AMOUNT':
    case 'REMOTE_ZIP':
      return 'SET_SURCHARGE_AMOUNT';
    case 'FOREIGN_CURRENCY':
      return 'SET_FX_RATES';
    case 'UNSUPPORTED_RULE':
      return 'REVIEW_RULE';
    default:
      return 'ACK_ALERT';
  }
}

export function renderSkillMarkdown(ctx: SkillContext, params: {
  skillCode: string;
  version: number;
  partnerId: string;
  partnerName: string;
  sourceFilename: string;
  batchCode: string;
  sheetSignature: string[];
  defaults: SkillDefaults;
  sheetOverrides: SkillSheetOverride[];
  surchargeTemplates: SkillSurchargeTemplate[];
  qaHistory: SkillQaEntry[];
  createdBy: string;
  createdAt: string;
  /** Sheet giữ lại từ ghi nhớ đang dùng khi gộp (N63) */
  keptFrom?: { skillCode: string; sheets: string[] } | null;
}): string {
  const lines: string[] = [
    '---',
    `name: ${params.skillCode.toLowerCase()}`,
    `partner_id: ${params.partnerId}`,
    `partner_name: "${params.partnerName}"`,
    `version: ${params.version}`,
    `source_batch: ${params.batchCode}`,
    `created_by: "${params.createdBy}"`,
    `created_at: ${params.createdAt}`,
    '---',
    '',
    `# Bộ Skill Đọc & Chuẩn Hóa Bảng Giá: ${params.partnerName} (${params.skillCode})`,
    '',
    `> Sinh tự động từ file mẫu \`${params.sourceFilename}\` (Đợt \`${params.batchCode}\`).`,
    ...(params.keptFrom
      ? [`> Giữ lại từ \`${params.keptFrom.skillCode}\` các sheet không có trong file này: ${params.keptFrom.sheets.map((s) => `\`${s}\``).join(', ')}.`]
      : []),
    '',
    '## 1. Dấu hiệu nhận diện Sheet',
    params.sheetSignature.length > 0
      ? params.sheetSignature.map((s) => `- \`${s}\``).join('\n')
      : '- *(Chưa có danh sách sheet)*',
    '',
    '## 2. Quy tắc mặc định toàn bảng giá',
    `- **PPXD (Fuel):** \`${params.defaults.fuelStatus}\`${params.defaults.fuelRatePercent !== null ? ` (${params.defaults.fuelRatePercent}%)` : ''}`,
    `- **VAT:** \`${params.defaults.vatStatus}\`${params.defaults.vatRatePercent !== null ? ` (${params.defaults.vatRatePercent}%)` : ''}`,
    `- **Tiền tệ mặc định:** \`${params.defaults.currency}\``,
    `- **DIM Divisor:** \`${params.defaults.dimDivisor}\``,
    '',
    '## 3. Quy tắc riêng từng Sheet',
    '| Sheet | Hãng | PPXD | VAT |',
    '|---|---|---|---|',
    ...params.sheetOverrides.map(
      (o) =>
        `| ${o.sheetName} | ${o.carrierCode || '-'} | ${o.fuelStatus}${o.fuelRatePercent !== null ? ` (${o.fuelRatePercent}%)` : ''} | ${o.vatStatus}${o.vatRatePercent !== null ? ` (${o.vatRatePercent}%)` : ''} |`,
    ),
    '',
    '## 4. Phụ phí & Quy tắc đã xác nhận',
    ...(params.surchargeTemplates.length > 0
      ? params.surchargeTemplates.map(
          (s) =>
            `- **[${s.ruleCategory}]** ${s.commodityNameVi || s.commodityCode || s.targetRegion}: \`${s.surchargeAmount.toLocaleString('vi-VN')} ${s.surchargeUnit}\` (${s.ruleStatus}) — Sheet \`${s.sourceSheetName || 'N/A'}\``,
        )
      : ['- *(Không có phụ phí đặc thù)*']),
    '',
    '## 5. Lịch sử Hỏi-Đáp đã đóng gói (Q&A Memory)',
    ...(params.qaHistory.length > 0
      ? params.qaHistory.map(
          (q) =>
            `- **${q.category}**${q.targetSheet ? ` (\`${q.targetSheet}\`)` : ''}: ${q.questionVi}\n  - **Trả lời đã chốt:** ${q.answerRaw || 'N/A'}`,
        )
      : ['- *(Chưa có câu hỏi Q&A nào được lưu)*']),
    '',
  ];
  return lines.join('\n');
}
