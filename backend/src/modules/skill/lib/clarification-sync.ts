import { safeJsonParse } from './shared';
import { filenameDate } from '@domain/filename-date';
import { SkillDefaults, SuggestedOption, ClarificationQuestionDto } from '../skill.types';
import { SkillContext } from './context';
import { loadPartnerPreset, pricingRuleQuestions, viNumber } from './pricing-rules';
import { newSheetsOf } from '@modules/candidate/sheet-novelty';
import { AI_AUDIT_PREFIX, auditOptions } from './ai-audit-options';
import { previousSheetAnswers, withPreviousAnswer } from './previous-answer';
import { NotFoundException } from '@nestjs/common';
import { decodeParserMeta } from '@modules/intake/intake.service';
import { FUEL_HOLD_VALUE, VAT_HOLD_VALUE } from '@domain/fuel-hold';
import { isUnreviewedRule } from '@domain/rule-review';
import { isRequiredQuestion } from '@domain/required-question';
import { randomUUID as uuidv4 } from 'crypto';
import { vnToday } from '@domain/vn-date';

/** Số lưu dạng máy ("0.55000000000000004") chỉ làm gọn khi hiện cho người đọc; giá trị gốc không đổi. */
export function shownCellValue(value: string): string {
  return /^-?\d+\.\d{12,}$/.test(value) ? String(Number(Number(value).toPrecision(12))) : value;
}

export function computeViolationReasons(
  fuelStatus: string,
  vatStatus: string,
  fuelRatePercent?: number | null,
  vatRatePercent?: number | null,
): {
  reasons: string[];
  ruleCheckStatus: 'VALID' | 'WARNING';
} {
  const reasons: string[] = [];
  if (fuelStatus === 'UNKNOWN') reasons.push('UNKNOWN_FUEL_SURCHARGE');
  else if (fuelStatus === 'EXCL' && (fuelRatePercent === null || fuelRatePercent === undefined)) {
    reasons.push('UNVERIFIED_FUEL_PERCENT');
  }
  if (vatStatus === 'UNKNOWN') reasons.push('UNKNOWN_VAT');
  else if (vatStatus === 'EXCL' && (vatRatePercent === null || vatRatePercent === undefined)) {
    reasons.push('UNVERIFIED_VAT_PERCENT');
  }
  return {
    reasons,
    ruleCheckStatus: reasons.length > 0 ? 'WARNING' : 'VALID',
  };
}

export type TaxState = { status: 'INCLUDED' | 'EXCL'; ratePercent: number };

/** Chỉ học từ câu người dùng đã trả lời, và chỉ khi dữ liệu của sheet vẫn đúng với câu trả lời đó. */
export function learnedAnswer(
  questions: Array<{ questionKey: string; answerPayloadJson: string | null }>,
  category: 'FUEL' | 'VAT',
  sheetName: string,
  items: Array<{ fuelStatus: string; fuelRatePercent: number | null; vatStatus: string | null; vatRatePercent: number | null }>,
): TaxState | null {
  const question = questions.find((q) => q.questionKey === `SHEET_${category}:${sheetName}`);
  if (!question) return null;
  const payload = safeJsonParse<Record<string, unknown>>(question.answerPayloadJson, {});
  const status = category === 'FUEL' ? payload.fuel_status : payload.vat_status;
  if (status !== 'INCLUDED' && status !== 'EXCL') return null;
  const rate = status === 'INCLUDED' ? 0 : category === 'FUEL' ? payload.fuel_rate_percent : payload.vat_rate_percent;
  if (typeof rate !== 'number') return null;
  const matches = items.every((item) => {
    const itemStatus = category === 'FUEL' ? item.fuelStatus : item.vatStatus;
    const itemRate = category === 'FUEL' ? item.fuelRatePercent : item.vatRatePercent;
    return itemStatus === status && (status === 'INCLUDED' || itemRate === rate);
  });
  return matches ? { status, ratePercent: rate } : null;
}

export function unanimous(values: Array<{ status: SkillDefaults['fuelStatus']; ratePercent?: number | null }>) {
  const [first] = values;
  return first && values.every((v) => v.status === first.status && v.ratePercent === first.ratePercent) ? first : null;
}

/** Cột của phụ phí mà bước đồng bộ câu hỏi dùng tới. */
export interface QuestionRule {
  id: string;
  ruleCategory: string;
  sourceSheetName: string | null;
  sourceRowIndex: number | null;
  zoneType: string | null;
  chargeScope: string;
  surchargeAmount: number;
  surchargeUnit: string;
  currency: string;
  ruleStatus: string;
  verifiedBy: string | null;
  tiersJson: string | null;
  commodityCode: string | null;
  commodityNameVi: string | null;
  notes: string | null;
  evidenceNotes: string | null;
  zipcodePattern: string | null;
  supersededById: string | null;
  /** Số dòng phụ phí mà dòng này đại diện: dòng ZIP được gộp theo nhóm; 0 = dòng chi tiết, đã đếm trong nhóm */
  count: number;
}

/**
 * Phụ phí của một file cho bước đồng bộ câu hỏi (chạy sau mỗi câu trả lời).
 * File có bảng vùng xa / bản đồ ZIP hàng chục nghìn dòng: đọc từng dòng qua Prisma mất vài giây mỗi lần.
 * Dòng ZIP chỉ cần đếm theo nhóm, nên gộp bằng SQL (`count` = số dòng gộp lại). Riêng mã ZIP có hơn một mức phí
 * trong cùng sheet thì trả thêm từng dòng (`count` = 0, không đếm lại) để câu "ZIP nhiều mức phí" vẫn thấy.
 * SQL chuẩn, chạy được cả Postgres.
 */
export async function loadRulesForQuestions(prisma: SkillContext['prisma'], receiptId: string | null): Promise<QuestionRule[]> {
  if (!receiptId) return [];
  const [plain, grouped, dupZipRows] = await Promise.all([
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT id, rule_category, source_sheet_name, source_row_index, zone_type, charge_scope,
             surcharge_amount, surcharge_unit, currency, rule_status, verified_by,
             commodity_code, commodity_name_vi, zipcode_pattern, superseded_by_id, tiers_json, notes, evidence_notes
      FROM surcharge_rules
      WHERE receipt_id = ${receiptId} AND rule_category NOT IN ('REMOTE_ZIPCODE', 'ZIP_ZONE_MAP')`,
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT MIN(id) AS id, rule_category, source_sheet_name, zone_type, charge_scope,
             surcharge_amount, surcharge_unit, currency, rule_status, verified_by,
             MIN(superseded_by_id) AS superseded_by_id, COUNT(*) AS n
      FROM surcharge_rules
      WHERE receipt_id = ${receiptId} AND rule_category IN ('REMOTE_ZIPCODE', 'ZIP_ZONE_MAP')
      GROUP BY rule_category, source_sheet_name, zone_type, charge_scope, surcharge_amount, surcharge_unit,
               currency, rule_status, verified_by, (superseded_by_id IS NULL)
      ORDER BY MIN(source_row_index), MIN(id)`,
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT r.id, r.rule_category, r.source_sheet_name, r.zone_type, r.charge_scope, r.surcharge_amount, r.surcharge_unit,
             r.currency, r.rule_status, r.verified_by, r.zipcode_pattern, r.superseded_by_id
      FROM surcharge_rules r
      JOIN (
        SELECT COALESCE(source_sheet_name, '') AS sheet, zipcode_pattern AS zip
        FROM surcharge_rules
        WHERE receipt_id = ${receiptId} AND rule_category = 'REMOTE_ZIPCODE' AND superseded_by_id IS NULL
          AND surcharge_amount > 0 AND zipcode_pattern IS NOT NULL
        GROUP BY COALESCE(source_sheet_name, ''), zipcode_pattern
        HAVING COUNT(DISTINCT CAST(surcharge_amount AS TEXT) || '|' || COALESCE(currency, '') || '|' || surcharge_unit) > 1
      ) d ON COALESCE(r.source_sheet_name, '') = d.sheet AND r.zipcode_pattern = d.zip
      WHERE r.receipt_id = ${receiptId} AND r.rule_category = 'REMOTE_ZIPCODE' AND r.superseded_by_id IS NULL AND r.surcharge_amount > 0`,
  ]);
  const text = (v: unknown) => (v === null || v === undefined ? null : String(v));
  const toRule = (r: Record<string, unknown>, count: number): QuestionRule => ({
    id: String(r.id),
    ruleCategory: String(r.rule_category),
    sourceSheetName: text(r.source_sheet_name),
    sourceRowIndex: r.source_row_index === null || r.source_row_index === undefined ? null : Number(r.source_row_index),
    zoneType: text(r.zone_type),
    chargeScope: String(r.charge_scope),
    surchargeAmount: Number(r.surcharge_amount),
    surchargeUnit: String(r.surcharge_unit),
    currency: String(r.currency),
    ruleStatus: String(r.rule_status),
    verifiedBy: text(r.verified_by),
    tiersJson: text(r.tiers_json),
    commodityCode: text(r.commodity_code),
    commodityNameVi: text(r.commodity_name_vi),
    notes: text(r.notes),
    evidenceNotes: text(r.evidence_notes),
    zipcodePattern: text(r.zipcode_pattern),
    supersededById: text(r.superseded_by_id),
    count,
  });
  const key = (r: QuestionRule) => `${r.ruleCategory}\u0000${r.sourceSheetName ?? ''}`;
  // Giữ thứ tự cũ (loại phụ phí, rồi sheet): thứ tự này quyết định thứ tự tạo câu hỏi
  return [
    ...plain.map((r) => toRule(r, 1)),
    ...grouped.map((r) => toRule(r, Number(r.n))),
    ...dupZipRows.map((r) => toRule(r, 0)),
  ].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

export async function syncAndListClarifications(ctx: SkillContext, batchId: string) {
  const batch = await ctx.prisma.candidateBatch.findUnique({
    where: { id: batchId },
    include: { receipt: true },
  });
  if (!batch) {
    throw new NotFoundException('Không tìm thấy đợt bảng giá (CandidateBatch)!');
  }

  const [items, surcharges, activeFxRows] = await Promise.all([
    ctx.prisma.candidateItem.findMany({
      where: { batchId },
      select: {
        id: true,
        sourceSheetName: true,
        fuelStatus: true,
        fuelRatePercent: true,
        vatStatus: true,
        vatRatePercent: true,
        carrierCode: true,
        currency: true,
        ruleCheckStatus: true,
        footnoteText: true,
        weightFrom: true,
        rateUnit: true,
        minBillableWeight: true,
      },
    }),
    loadRulesForQuestions(ctx.prisma, batch.receiptId),
    ctx.prisma.fxRateConfig.findMany({
      where: { isActive: 1 },
      select: { currency: true },
    }),
  ]);
  const configuredFxSet = new Set(activeFxRows.map((f) => f.currency.toUpperCase()));

  const parserMeta = decodeParserMeta(batch.parserVersion) as ReturnType<typeof decodeParserMeta> & {
    appliedSkillId?: string | null;
    appliedSkillCode?: string | null;
    appliedSkillSummary?: string | null;
  };

  const desiredQuestions: Array<{
    questionKey: string;
    category: string;
    severity: 'BLOCKER' | 'RECOMMENDED' | 'INFO';
    targetSheet: string | null;
    targetCellOrRef: string | null;
    relatedRuleId: string | null;
    questionVi: string;
    contextVi: string;
    suggestedOptions: SuggestedOption[];
    isResolvedNow: boolean;
    /** Câu tự chốt từ file: ghi lại file đã nói gì để màn sửa câu trả lời chọn sẵn đúng đáp án */
    filePayload?: Record<string, unknown>;
    /** Câu hiển thị khi máy tự chốt từ file. Câu người dùng đã trả lời giữ nguyên chữ gốc, vì đọc lại file áp lại câu trả lời theo đúng chữ */
    fileVi?: string;
  }> = [];

  const todayStr = vnToday();
  const nameDate = batch.effectiveFrom ? null : filenameDate(batch.receipt?.sourceFilename ?? '');

  // 1. Effective date check
  desiredQuestions.push({
    questionKey: 'BATCH_EFFECTIVE_FROM',
    category: 'EFFECTIVE_DATE',
    severity: 'BLOCKER',
    targetSheet: null,
    targetCellOrRef: 'Header / Metadata',
    relatedRuleId: null,
    questionVi: 'Bảng giá này bắt đầu có hiệu lực từ ngày nào?',
    contextVi: batch.effectiveFrom
      ? `Hệ thống trích được ngày hiệu lực: ${batch.effectiveFrom}`
      : parserMeta.effectiveNote
        ? `Chưa chắc ngày hiệu lực. Trong file thấy: ${parserMeta.effectiveNote}`
        : 'Chưa phát hiện ngày hiệu lực rõ ràng trong file gốc.',
    suggestedOptions: [
      // Ngày trên tên file chỉ là gợi ý: người duyệt vẫn phải bấm chọn
      ...(nameDate && nameDate !== todayStr
        ? [
            {
              label: `Theo ngày ghi trên tên file (${nameDate})`,
              value: `DATE_${nameDate}`,
              action: 'SET_EFFECTIVE_DATE' as const,
              payload: { effective_from: nameDate },
            },
          ]
        : []),
      {
        label: `Áp dụng từ hôm nay (${todayStr})`,
        value: `DATE_${todayStr}`,
        action: 'SET_EFFECTIVE_DATE',
        payload: { effective_from: todayStr },
      },
      ...(batch.effectiveFrom
        ? [
            {
              label: `Giữ ngày trích từ file (${batch.effectiveFrom})`,
              value: `DATE_${batch.effectiveFrom}`,
              action: 'SET_EFFECTIVE_DATE' as const,
              payload: { effective_from: batch.effectiveFrom },
            },
          ]
        : []),
    ],
    isResolvedNow: Boolean(batch.effectiveFrom && batch.effectiveFrom.trim().length >= 8),
  });

  // 2. Group items by sheet to ask FUEL and VAT questions cleanly per sheet
  const aiInsightBySheet = new Map(
    (parserMeta.aiInsights || []).map((ins) => [ins.sheet_name.trim().toLowerCase(), ins]),
  );
  const foreignCurrencies = new Set<string>();
  const conflictSheets = new Map<string, string>();
  const sheetStats = new Map<
    string,
    { total: number; unknownFuel: number; unknownVat: number; fuelExcluded: number; vatExcluded: number; carrier: string | null; fuelSeen: Set<string>; vatSeen: Set<string>; vatSrc: string | null }
  >();
  for (const item of items) {
    if (item.currency && item.currency !== 'VND' && item.currency !== 'UNKNOWN') {
      foreignCurrencies.add(item.currency);
    }
    const sheet = item.sourceSheetName || 'DEFAULT';
    if (item.footnoteText && /\[CONFLICT_AI_(FUEL|VAT):[^\]]+\]/.test(item.footnoteText) && !conflictSheets.has(sheet)) {
      const m = item.footnoteText.match(/\[CONFLICT_AI_(?:FUEL|VAT):[^\]]+\]/);
      if (m) conflictSheets.set(sheet, m[0]);
    }
    const cur = sheetStats.get(sheet) || {
      total: 0,
      unknownFuel: 0,
      unknownVat: 0,
      fuelExcluded: 0,
      vatExcluded: 0,
      carrier: item.carrierCode || null,
      fuelSeen: new Set<string>(),
      vatSeen: new Set<string>(),
      vatSrc: null,
    };
    cur.fuelSeen.add(`${item.fuelStatus}|${item.fuelRatePercent ?? ''}`);
    cur.vatSeen.add(`${item.vatStatus}|${item.vatRatePercent ?? ''}`);
    cur.total += 1;
    const fuelMissing =
      item.fuelStatus === 'UNKNOWN' ||
      (item.fuelStatus === 'EXCL' &&
        (item.fuelRatePercent === null || item.fuelRatePercent === undefined));
    if (fuelMissing) cur.unknownFuel += 1;
    if (fuelMissing && item.fuelStatus === 'EXCL') cur.fuelExcluded += 1;
    const vatMissing =
      item.vatStatus === 'UNKNOWN' ||
      (item.vatStatus === 'EXCL' &&
        (item.vatRatePercent === null || item.vatRatePercent === undefined));
    if (vatMissing) cur.unknownVat += 1;
    if (vatMissing && item.vatStatus === 'EXCL') cur.vatExcluded += 1;
    if (!cur.vatSrc && vatMissing && item.vatStatus === 'EXCL') cur.vatSrc = item.footnoteText?.match(/\[VAT_SRC:([^\]]+)\]/)?.[1]?.trim() || null;
    sheetStats.set(sheet, cur);
  }

  for (const rule of surcharges) {
    if (rule.currency && rule.currency !== 'VND' && rule.currency !== 'UNKNOWN') {
      foreignCurrencies.add(rule.currency);
    }
  }

  for (const [conflictSheet, conflictDetail] of conflictSheets.entries()) {
    desiredQuestions.push({
      questionKey: `AI_CONFLICT:${conflictSheet}`,
      category: 'AI_NOTE',
      severity: 'BLOCKER',
      targetSheet: conflictSheet,
      targetCellOrRef: 'Code vs AI',
      relatedRuleId: null,
      questionVi: `Sheet "${conflictSheet}" có xung đột giữa Code và AI (${conflictDetail}). Bản nào chính xác?`,
      contextVi: `Hệ thống phát hiện ghi chú mâu thuẫn trên cùng sheet "${conflictSheet}" — cần Ops chốt 1 phương án để không tính sai.`,
      suggestedOptions: [
        {
          label: 'Giữ theo Code đã đọc (xác nhận đúng)',
          value: 'CONFLICT_KEEP_CODE',
          action: 'ACK_ALERT',
          payload: { status: 'ANSWERED', note: `Ops chốt giữ theo Code (${conflictDetail})` },
        },
        {
          label: 'Sẽ chỉnh lại % PPXD/VAT ở câu hỏi của sheet này',
          value: 'CONFLICT_USE_AI',
          action: 'ACK_ALERT',
          payload: { status: 'ANSWERED', note: `Ops kiểm tra lại theo AI (${conflictDetail})` },
        },
      ],
      isResolvedNow: false,
    });
  }

  const missingFxCurrencies = Array.from(foreignCurrencies).filter((c) => !configuredFxSet.has(c));
  if (missingFxCurrencies.length > 0) {
    const currList = missingFxCurrencies.join(', ');
    // Hệ thống không tự đề xuất tỷ giá: chỉ nhắc lại số file ghi, còn lại người nhập giá gõ vào
    const fileRates = (parserMeta.fixedFxHints || [])
      .filter((fx) => fx.inferredCurrency)
      .map((fx) => `${fx.sheetName} ${fx.cellAddress}: ${fx.rateValue.toLocaleString('vi-VN')} đ/${fx.inferredCurrency}`);

    const fxOptions: SuggestedOption[] = [
      {
        label: 'Giữ nguyên ngoại tệ — tự khóa báo giá tới khi Ops nhập tỷ giá sau',
        value: 'FX_KEEP_FOREIGN',
        action: 'ACK_ALERT',
        payload: { status: 'ANSWERED', note: `Chưa cài tỷ giá ${currList} — khóa báo giá ngoại tệ cho tới khi cập nhật` },
      },
    ];

    desiredQuestions.push({
      questionKey: 'BATCH_FOREIGN_CURRENCY',
      category: 'AI_NOTE',
      severity: 'BLOCKER',
      targetSheet: null,
      targetCellOrRef: currList,
      relatedRuleId: null,
      questionVi: `Bảng giá dùng ngoại tệ (${currList}) nhưng chưa có tỷ giá quy đổi về VND. Ops chốt tỷ giá nào để tính All-In?`,
      contextVi:
        `Ngoại tệ ${currList} chưa có tỷ giá chung. Chưa nhập thì phí ngoại tệ liên quan không được quy đổi.` +
        (fileRates.length > 0 ? ` File ghi (tự dùng khi báo giá đúng sheet đó): ${fileRates.join('; ')}.` : ''),
      suggestedOptions: fxOptions,
      isResolvedNow: false,
    });
  }

  const previous = await previousSheetAnswers(ctx, batch.receipt?.partnerId || '', batchId);

  for (const [sheetName, stats] of sheetStats.entries()) {
    // Đã đọc được "chưa gồm" thì chỉ còn thiếu mức %, không được hỏi như chưa đọc được gì
    const onlyFuelRate = stats.unknownFuel > 0 && stats.fuelExcluded === stats.unknownFuel;
    const onlyVatRate = stats.unknownVat > 0 && stats.vatExcluded === stats.unknownVat;
    const sheetAi = aiInsightBySheet.get(sheetName.trim().toLowerCase());
    const aiNoteExtra = sheetAi?.ai_notes ? ` · AI ghi nhận: ${sheetAi.ai_notes}` : '';
    const dimExtra = sheetAi?.dim_divisor_hint ? ` · DIM: ${sheetAi.dim_divisor_hint}` : '';
    desiredQuestions.push({
      questionKey: `SHEET_FUEL:${sheetName}`,
      category: 'FUEL',
      severity: 'BLOCKER',
      targetSheet: sheetName,
      targetCellOrRef: `${stats.total} dòng`,
      relatedRuleId: null,
      questionVi: onlyFuelRate
        ? `Sheet "${sheetName}": file ghi giá chưa gồm PPXD nhưng không ghi mức. Thu thêm bao nhiêu %?`
        : `Sheet "${sheetName}" chưa rõ Phụ phí nhiên liệu (PPXD). Đã bao gồm hay thu thêm bao nhiêu %?`,
      contextVi:
        (onlyFuelRate
          ? `Có ${stats.unknownFuel}/${stats.total} dòng ghi chưa gồm PPXD, còn thiếu mức %.`
          : stats.unknownFuel > 0
          ? `Có ${stats.unknownFuel}/${stats.total} dòng trong sheet chưa xác định rõ trạng thái hoặc % PPXD.`
          : `Tất cả ${stats.total} dòng trong sheet đã xác định PPXD.`) +
        dimExtra +
        aiNoteExtra,
      suggestedOptions: withPreviousAnswer('FUEL', [
        {
          label: 'Đã bao gồm PPXD (INCLUDED)',
          value: 'FUEL_INCLUDED',
          action: 'SET_FUEL',
          payload: { fuel_status: 'INCLUDED', fuel_rate_percent: 0 },
        },
        {
          label: 'Miễn PPXD (0%)',
          value: 'FUEL_EXCL_0',
          action: 'SET_FUEL',
          payload: { fuel_status: 'EXCL', fuel_rate_percent: 0 },
        },
        {
          label: 'Chưa biết — giữ khóa sheet này, không báo giá',
          value: FUEL_HOLD_VALUE,
          action: 'SET_FUEL',
          payload: { fuel_status: 'UNKNOWN' },
        },
      ], previous.get(`SHEET_FUEL:${sheetName}`), onlyFuelRate),
      isResolvedNow: stats.unknownFuel === 0,
      filePayload: uniformTax(stats.fuelSeen, 'fuel'),
      fileVi: `Sheet "${sheetName}": file đã ghi rõ Phụ phí nhiên liệu (PPXD). Chỉ sửa nếu đại lý báo khác.`,
    });

    desiredQuestions.push({
      questionKey: `SHEET_VAT:${sheetName}`,
      category: 'VAT',
      severity: 'BLOCKER',
      targetSheet: sheetName,
      targetCellOrRef: `${stats.total} dòng`,
      relatedRuleId: null,
      questionVi: onlyVatRate
        ? `Sheet "${sheetName}": file ghi giá chưa gồm VAT nhưng không chốt một mức. Cộng thêm bao nhiêu %?`
        : `Sheet "${sheetName}" chưa rõ thuế VAT. Cước này đã gồm VAT hay cộng thêm bao nhiêu %?`,
      contextVi:
        onlyVatRate
          ? `Có ${stats.unknownVat}/${stats.total} dòng ghi chưa gồm VAT, còn thiếu mức %.` + (stats.vatSrc ? ` Câu VAT trong file: ${stats.vatSrc}.` : '')
          : stats.unknownVat > 0
          ? `Có ${stats.unknownVat}/${stats.total} dòng trong sheet đang ở trạng thái VAT = UNKNOWN.`
          : `Tất cả ${stats.total} dòng trong sheet đã xác định VAT.`,
      suggestedOptions: withPreviousAnswer('VAT', [
        {
          label: 'Chưa gồm VAT — cộng 8%',
          value: 'VAT_EXCL_8',
          action: 'SET_VAT',
          payload: { vat_status: 'EXCL', vat_rate_percent: 8 },
        },
        {
          label: 'Chưa gồm VAT — cộng 10%',
          value: 'VAT_EXCL_10',
          action: 'SET_VAT',
          payload: { vat_status: 'EXCL', vat_rate_percent: 10 },
        },
        {
          label: 'Đã bao gồm VAT (INCLUDED)',
          value: 'VAT_INCLUDED',
          action: 'SET_VAT',
          payload: { vat_status: 'INCLUDED', vat_rate_percent: 0 },
        },
        {
          label: 'Không áp dụng VAT (0%)',
          value: 'VAT_EXCL_0',
          action: 'SET_VAT',
          payload: { vat_status: 'EXCL', vat_rate_percent: 0 },
        },
        {
          label: 'Chưa rõ – hỏi đại lý, giữ khóa sheet này, không báo giá',
          value: VAT_HOLD_VALUE,
          action: 'SET_VAT',
          payload: { vat_status: 'UNKNOWN' },
        },
      ], previous.get(`SHEET_VAT:${sheetName}`), onlyVatRate),
      isResolvedNow: stats.unknownVat === 0,
      filePayload: uniformTax(stats.vatSeen, 'vat'),
      fileVi: `Sheet "${sheetName}": file đã ghi rõ VAT. Chỉ sửa nếu đại lý báo khác.`,
    });
  }

  // 3. Surcharges with UNKNOWN_AMOUNT / 0 amount (group REMOTE_ZIPCODE by sheet+zoneType & UNSUPPORTED_RULE by sheet!)
  const remoteZipGroups = new Map<
    string,
    {
      sheet: string;
      zoneType: string;
      count: number;
      allResolved: boolean;
      sampleRuleId: string;
      fees: Set<string>;
      missingFee: number;
    }
  >();
  const unsupportedGroups = new Map<
    string,
    { sheetName: string; count: number; hasBlocker: boolean; allResolved: boolean; sampleRuleId: string; labels: string[] }
  >();

  for (const rule of surcharges) {
    if (rule.ruleCategory === 'REMOTE_ZIPCODE') {
      const sheet = rule.sourceSheetName || 'DEFAULT';
      const zoneType = rule.zoneType || 'REMOTE';
      const groupKey = `${sheet}::${zoneType}`;
      // Đọc được số tiền chưa phải là đã duyệt: phải có người chốt cả nhóm
      const hasFee = rule.surchargeAmount > 0 && rule.surchargeUnit !== 'UNKNOWN_AMOUNT';
      const isResolved = !isUnreviewedRule(rule) && (rule.ruleStatus === 'HOLD' || hasFee);
      const fee = hasFee
        ? `${viNumber(rule.surchargeAmount)} ${rule.currency || 'VND'}${rule.surchargeUnit === 'PER_KG' ? '/kg' : rule.surchargeUnit === 'PER_PACKAGE' ? '/kiện' : '/lô'}`
        : null;
      const cur = remoteZipGroups.get(groupKey);
      if (!cur) {
        remoteZipGroups.set(groupKey, {
          sheet,
          zoneType,
          count: rule.count,
          allResolved: isResolved,
          sampleRuleId: rule.id,
          fees: new Set(fee ? [fee] : []),
          missingFee: fee ? 0 : rule.count,
        });
      } else {
        cur.count += rule.count;
        cur.allResolved = cur.allResolved && isResolved;
        if (fee) cur.fees.add(fee);
        else cur.missingFee += rule.count;
      }
      continue;
    }

    if (
      rule.ruleCategory === 'COMMODITY' &&
      (rule.currency || 'VND') === 'VND' &&
      rule.surchargeUnit !== 'PERCENT' &&
      rule.surchargeAmount > 0 &&
      rule.surchargeAmount <= 10 &&
      rule.ruleStatus === 'PENDING_REVIEW'
    ) {
      desiredQuestions.push({
        questionKey: `SURCHARGE_AMOUNT:${rule.id}`,
        category: 'SURCHARGE_AMOUNT',
        severity: 'RECOMMENDED',
        targetSheet: rule.sourceSheetName || null,
        targetCellOrRef: rule.sourceRowIndex ? `Dòng ${rule.sourceRowIndex}` : null,
        relatedRuleId: rule.id,
        questionVi: `Phụ thu "${rule.commodityNameVi || rule.commodityCode}" đang đọc được là ${rule.surchargeAmount} đ (khả năng gõ thiếu "000" hoặc "tr" trong Excel: "${rule.notes || ''}"). Mức thu đúng là bao nhiêu?`,
        contextVi: `Phát hiện số tiền VND bất thường (${rule.surchargeAmount} đ) ở sheet ${rule.sourceSheetName || 'N/A'} — nhập lại số tiền đúng (VD: 1000000) hoặc giữ (HOLD).`,
        suggestedOptions: [
          {
            label: 'Giữ lại (HOLD) — không tự báo giá',
            value: 'HOLD_RULE',
            action: 'REVIEW_RULE',
            payload: { decision: 'HOLD', reason: 'Số tiền gốc bất thường, giữ để Ops kiểm tra' },
          },
        ],
        isResolvedNow: false,
      });
    }

    if (
      rule.ruleCategory !== 'UNSUPPORTED_RULE' &&
      rule.ruleCategory !== 'CONDITION_NOTE' &&
      rule.ruleCategory !== 'ZIP_ZONE_MAP' &&
      rule.ruleCategory !== 'EXEMPTION' &&
      rule.ruleCategory !== 'LIMIT' &&
      (rule.surchargeAmount <= 0 || rule.surchargeUnit === 'UNKNOWN_AMOUNT')
    ) {
      const isManualCheck = rule.surchargeUnit === 'MANUAL_CHECK_CASE';
      const isMandatory = rule.chargeScope === 'MANDATORY_BASELINE';
      desiredQuestions.push({
        questionKey: `SURCHARGE_AMOUNT:${rule.id}`,
        category: 'SURCHARGE_AMOUNT',
        severity: isMandatory ? 'BLOCKER' : 'RECOMMENDED',
        targetSheet: rule.sourceSheetName || null,
        targetCellOrRef: rule.sourceRowIndex ? `Dòng ${rule.sourceRowIndex}` : null,
        relatedRuleId: rule.id,
        questionVi: isManualCheck
          ? `Phụ thu "${rule.commodityNameVi || rule.commodityCode}" (Sheet ${rule.sourceSheetName || 'N/A'}) đang ghi "Check Case" — cần Ops xác nhận mức phí hoặc giữ báo giá thủ công.`
          : `Phụ phí "${rule.commodityNameVi || rule.ruleCategory}" (Sheet ${rule.sourceSheetName || 'N/A'}) chưa có đơn giá cụ thể. Mức thu là bao nhiêu?`,
        contextVi: rule.evidenceNotes || `Trạng thái hiện tại: ${rule.ruleStatus}, đơn vị: ${rule.surchargeUnit}`,
        suggestedOptions: isManualCheck
          ? [
              {
                label: 'Giữ báo giá thủ công (HOLD / BLOCKED nếu khách chọn)',
                value: 'HOLD_RULE',
                action: 'SET_SURCHARGE_AMOUNT',
                payload: { rule_status: 'HOLD' },
              },
            ]
          : [
              {
                label: 'Giữ lại (HOLD) — không tự báo giá',
                value: 'HOLD_RULE',
                action: 'SET_SURCHARGE_AMOUNT',
                payload: { rule_status: 'HOLD' },
              },
            ],
        isResolvedNow: rule.ruleStatus === 'HOLD' || (rule.surchargeAmount > 0 && rule.surchargeUnit !== 'UNKNOWN_AMOUNT'),
      });
    }

    if (rule.ruleCategory === 'UNSUPPORTED_RULE') {
      const sKey = rule.sourceSheetName || 'DEFAULT';
      const isResolved = rule.ruleStatus === 'APPROVED' || rule.ruleStatus === 'HOLD';
      const label = (rule.commodityNameVi || 'Quy tắc đặc thù').trim();
      const cur = unsupportedGroups.get(sKey);
      if (!cur) {
        unsupportedGroups.set(sKey, {
          sheetName: sKey,
          count: 1,
          hasBlocker: rule.chargeScope === 'MANDATORY_BASELINE',
          allResolved: isResolved,
          sampleRuleId: rule.id,
          labels: label ? [label] : [],
        });
      } else {
        cur.count += 1;
        cur.hasBlocker = cur.hasBlocker || rule.chargeScope === 'MANDATORY_BASELINE';
        cur.allResolved = cur.allResolved && isResolved;
        if (label && !cur.labels.includes(label) && cur.labels.length < 6) {
          cur.labels.push(label);
        }
      }
    }
  }

  for (const uGrp of unsupportedGroups.values()) {
    const preview = uGrp.labels.slice(0, 4).join('; ');
    desiredQuestions.push({
      questionKey: `UNSUPPORTED_SHEET:${uGrp.sheetName}`,
      category: 'UNSUPPORTED_RULE',
      severity: uGrp.hasBlocker ? 'BLOCKER' : 'RECOMMENDED',
      targetSheet: uGrp.sheetName,
      targetCellOrRef: `${uGrp.count} quy tắc`,
      relatedRuleId: uGrp.sampleRuleId,
      questionVi:
        uGrp.count === 1
          ? `Quy tắc "${uGrp.labels[0] || 'Chưa hỗ trợ'}" (Sheet ${uGrp.sheetName}) chưa tự động tính được. Bạn xử lý thế nào?`
          : `Sheet "${uGrp.sheetName}" có ${uGrp.count} quy tắc đặc thù chưa tự tính động (${preview}${uGrp.count > 4 ? '; ...' : ''}). Bạn chốt xử lý chung cho sheet này thế nào?`,
      contextVi: `Gom toàn bộ ${uGrp.count} quy tắc/công thức đặc thù (CBM, Pallet, m3...) của sheet ${uGrp.sheetName} để Ops chốt 1 lần.`,
      suggestedOptions: [
        {
          label: `Giữ (HOLD) toàn bộ ${uGrp.count} mục — xử lý tay khi báo giá`,
          value: 'HOLD_UNSUPPORTED',
          action: 'REVIEW_RULE',
          payload: { rule_status: 'HOLD' },
        },
        {
          label: `Đã nắm điều kiện — Xác nhận toàn bộ (APPROVED)`,
          value: 'APPROVE_UNSUPPORTED',
          action: 'REVIEW_RULE',
          payload: { rule_status: 'APPROVED' },
        },
      ],
      isResolvedNow: uGrp.allResolved,
    });
  }

  for (const grp of remoteZipGroups.values()) {
    if (!grp.allResolved) {
      desiredQuestions.push({
        questionKey: `REMOTE_ZIP_GROUP:${grp.sheet}:${grp.zoneType}`,
        category: 'REMOTE_ZIP',
        severity: 'BLOCKER',
        targetSheet: grp.sheet,
        targetCellOrRef: `${grp.count.toLocaleString('vi-VN')} mã ZIP`,
        relatedRuleId: grp.sampleRuleId,
        questionVi:
          grp.fees.size === 0
            ? `Danh mục vùng xa "${grp.zoneType}" (Sheet ${grp.sheet}, ${grp.count.toLocaleString('vi-VN')} mã ZIP) chưa có số tiền phụ phí. Mức thu là bao nhiêu?`
            : `Vùng xa "${grp.zoneType}" (Sheet ${grp.sheet}, ${grp.count.toLocaleString('vi-VN')} mã ZIP): file ghi mức thu ${[...grp.fees].join('; ')}. Duyệt đúng số này chưa?`,
        contextVi:
          grp.fees.size > 0 && grp.missingFee > 0
            ? `Có ${grp.missingFee.toLocaleString('vi-VN')} mã chưa đọc được số tiền nên chỉ giữ (HOLD) được cả nhóm.`
            : `Áp dụng chung cho toàn bộ ${grp.count.toLocaleString('vi-VN')} mã ZIP vùng ${grp.zoneType} trên sheet ${grp.sheet}. Đối chiếu với file gốc trước khi duyệt.`,
        suggestedOptions: [
          {
            label: 'Giữ lại (HOLD) — không tự báo giá vùng xa',
            value: 'HOLD_RULE',
            action: 'SET_SURCHARGE_AMOUNT',
            payload: { rule_status: 'HOLD' },
          },
          ...(grp.fees.size > 0 && grp.missingFee === 0
              ? [
                  {
                    label: 'Đúng với file — duyệt cả nhóm',
                    value: 'APPROVE_AS_READ',
                    action: 'SET_SURCHARGE_AMOUNT' as const,
                    payload: { rule_status: 'APPROVED' },
                  },
                ]
              : []),
        ],
        isResolvedNow: grp.allResolved,
      });
    }
  }

  // 3b. Validator findings (Price drops, Weight gaps 20-21kg, VAT truncated, Ambiguous fixed FX 20.000Vnd, Stale dates)
  if (Array.isArray(parserMeta.fixedFxHints)) {
    for (const fx of parserMeta.fixedFxHints) {
      if (!fx.inferredCurrency) {
        desiredQuestions.push({
          questionKey: `FIXED_FX:${fx.sheetName}:${fx.cellAddress}`,
          category: 'AI_NOTE',
          severity: 'RECOMMENDED',
          targetSheet: fx.sheetName,
          targetCellOrRef: fx.cellAddress,
          relatedRuleId: null,
          questionVi: `Tỷ giá cố định "${fx.rawText}" tại ${fx.sheetName} (${fx.cellAddress}) không ghi tên ngoại tệ — áp cho đồng nào (CAD hay USD)?`,
          contextVi: `Hệ thống giữ nguyên phí ngoại tệ có điều kiện trong mục "Có thể phát sinh" cho tới khi nhà cung cấp xác nhận đồng tiền áp tỷ giá ${fx.rateValue.toLocaleString('vi-VN')} đ.`,
          suggestedOptions: [
            {
              label: `Áp cho CAD (1 CAD = ${fx.rateValue.toLocaleString('vi-VN')} đ)`,
              value: `FX_CAD_${fx.rateValue}`,
              action: 'SET_FX_RATES',
              payload: { rates: { CAD: fx.rateValue } },
            },
            {
              label: `Áp cho USD (1 USD = ${fx.rateValue.toLocaleString('vi-VN')} đ)`,
              value: `FX_USD_${fx.rateValue}`,
              action: 'SET_FX_RATES',
              payload: { rates: { USD: fx.rateValue } },
            },
            {
              label: 'Chờ nhà cung cấp xác nhận — giữ nguyên ngoại tệ phát sinh',
              value: 'FX_WAIT_MKLOG',
              action: 'ACK_ALERT',
              payload: { status: 'ANSWERED', note: `Chờ nhà cung cấp xác nhận đồng tiền của ${fx.rawText}` },
            },
          ],
          isResolvedNow: false,
        });
      }
    }
  }

  if (Array.isArray(parserMeta.validatorFindings)) {
    const seenValKeys = new Set<string>();
    for (const vf of parserMeta.validatorFindings) {
      if (['MERGED_EMPTY', 'TEXT_RATE_NUMBER', 'FIXED_FX_AMBIGUOUS_CURRENCY'].includes(vf.code)) continue;
      const vKey = `VAL:${vf.code}:${vf.sheetName}:${vf.cellAddress}`;
      if (seenValKeys.has(vKey)) continue;
      seenValKeys.add(vKey);
      desiredQuestions.push({
        questionKey: vKey,
        category: 'AI_NOTE',
        severity: vf.severity === 'BLOCKER' ? 'BLOCKER' : 'RECOMMENDED',
        targetSheet: vf.sheetName,
        targetCellOrRef: vf.cellAddress,
        relatedRuleId: null,
        questionVi: `[Validator] ${vf.titleVi}`,
        contextVi: (() => {
          if (vf.code !== 'DIM_DIVISOR_UNKNOWN' || !Array.isArray(parserMeta.aiInsights)) return vf.detailVi;
          const hint = (parserMeta.aiInsights as Array<{ sheet_name: string; dim_divisor_hint?: string | null }>).find(
            (a) => a.sheet_name === vf.sheetName,
          )?.dim_divisor_hint;
          return hint ? `${vf.detailVi} AI đọc thấy gợi ý: "${hint}" (chỉ là gợi ý, cần bạn xác nhận).` : vf.detailVi;
        })(),
        suggestedOptions:
          vf.code === 'SINGLE_PRICE_CELL'
            ? [
                {
                  label: 'Đúng là giá cước — giữ lại',
                  value: 'ACK_VAL_OK',
                  action: 'ACK_ALERT',
                  payload: { status: 'ANSWERED', note: vf.titleVi },
                },
                {
                  label: 'Không phải giá cước — bỏ khỏi bảng giá',
                  value: 'DROP_PRICE_CELL',
                  action: 'DROP_PRICE_CELL',
                  payload: { sheet_name: vf.sheetName, cell_address: vf.cellAddress },
                },
              ]
            : vf.code === 'DIM_DIVISOR_UNKNOWN'
              ? [
                  ...([4000, 5000, 5500, 6000] as const).map((divisor) => ({
                    label: `Chia ${divisor}`,
                    value: `DIM_${divisor}`,
                    action: 'SET_SHEET_DIM' as const,
                    payload: { sheet_name: vf.sheetName, dim_divisor: divisor },
                  })),
                  {
                    label: 'Chưa rõ — giữ 5000 tạm thời, nhắc kiểm lại khi báo giá',
                    value: 'ACK_VAL_OK',
                    action: 'ACK_ALERT' as const,
                    payload: { status: 'ANSWERED', note: `${vf.titleVi} (chưa xác định, tạm 5000)` },
                  },
                ]
            : vf.code === 'MISSING_CURRENCY'
              ? [
                  ...(['USD', 'VND', 'EUR', 'AUD'] as const).map((currency) => ({
                    label: `Các giá này ghi bằng ${currency}`,
                    value: `CCY_${currency}`,
                    action: 'SET_SHEET_CURRENCY' as const,
                    payload: { sheet_name: vf.sheetName, currency },
                  })),
                  {
                    label: 'Chưa rõ — giữ chặn báo giá cho tới khi biết đơn vị tiền',
                    value: 'ACK_VAL_OK',
                    action: 'ACK_ALERT' as const,
                    payload: { status: 'ANSWERED', note: `${vf.titleVi} (chưa xác định tiền tệ)` },
                  },
                ]
            : [
                {
                  label: 'Đã xác nhận / Ghi nhận cảnh báo này',
                  value: 'ACK_VAL_OK',
                  action: 'ACK_ALERT',
                  payload: { status: 'ANSWERED', note: vf.titleVi },
                },
              ],
        isResolvedNow: false,
      });
    }
  }

  // 4. AI missed_table_alert & policy/surcharge sheet notes
  if (Array.isArray(parserMeta.aiInsights)) {
    for (const ins of parserMeta.aiInsights) {
      if (ins.missed_table_alert && ins.missed_table_alert.trim()) {
        desiredQuestions.push({
          questionKey: `AI_ALERT:${ins.sheet_name}`,
          category: 'AI_NOTE',
          severity: 'RECOMMENDED',
          targetSheet: ins.sheet_name,
          targetCellOrRef: 'AI Sheet Scan',
          relatedRuleId: null,
          questionVi: `AI phát hiện cảnh báo ở sheet "${ins.sheet_name}": ${ins.missed_table_alert}. Bạn xác nhận đã kiểm tra chưa?`,
          contextVi: ins.ai_notes || 'Cảnh báo từ AI khi quét cấu trúc sheet.',
          suggestedOptions: [
            {
              label: 'Đã kiểm tra xong — Bỏ qua cảnh báo',
              value: 'ACK_OK',
              action: 'ACK_ALERT',
              payload: { status: 'ANSWERED', note: 'Ops đã kiểm tra sheet' },
            },
            {
              label: 'Ghi chú cần rà lại sau',
              value: 'ACK_SKIP',
              action: 'ACK_ALERT',
              payload: { status: 'SKIPPED', note: 'Tạm bỏ qua để rà lại sau' },
            },
          ],
          isResolvedNow: false,
        });
      } else if (
        (ins.sheet_role === 'GUIDE_OR_META' || ins.sheet_role === 'SURCHARGE_TABLE') &&
        ins.ai_notes &&
        ins.ai_notes.trim() &&
        // Sheet danh bạ nhân viên không có quy tắc giá nào để xác nhận
        !(isContactSheet(ins.sheet_name) && !(Array.isArray(ins.extracted_rules) && ins.extracted_rules.length > 0))
      ) {
        const rulesPreview =
          Array.isArray(ins.extracted_rules) && ins.extracted_rules.length > 0
            ? ` [Gồm ${ins.extracted_rules.length} mục: ${ins.extracted_rules
                .slice(0, 4)
                .map((r) => r.name_vi)
                .join('; ')}]`
            : '';
        desiredQuestions.push({
          questionKey: `AI_POLICY:${ins.sheet_name}`,
          category: 'AI_NOTE',
          severity: 'RECOMMENDED',
          targetSheet: ins.sheet_name,
          targetCellOrRef: ins.sheet_role,
          relatedRuleId: null,
          questionVi: `AI đọc được quy tắc ở sheet "${ins.sheet_name}": ${ins.ai_notes}${rulesPreview}. Bạn xác nhận áp dụng quy tắc này nhé?`,
          contextVi: `Trích từ phân tích AI (${ins.sheet_role}${ins.vat_status !== 'UNKNOWN' ? ` · VAT: ${ins.vat_status}${ins.vat_percent ? ` ${ins.vat_percent}%` : ''}` : ''}).`,
          suggestedOptions: [
            {
              label: 'Xác nhận đã nắm quy tắc này',
              value: 'ACK_POLICY_OK',
              action: 'ACK_ALERT',
              payload: { status: 'ANSWERED', note: `${ins.ai_notes}${rulesPreview}`.slice(0, 180) },
            },
          ],
          isResolvedNow: false,
        });
      }
    }
  }

  if (Array.isArray(parserMeta.aiFailedSheets) && parserMeta.aiFailedSheets.length > 0) {
    desiredQuestions.push({
      questionKey: 'AI_PARTIAL_SCAN',
      category: 'AI_NOTE',
      severity: 'RECOMMENDED',
      targetSheet: null,
      targetCellOrRef: `${parserMeta.aiFailedSheets.length} sheet`,
      relatedRuleId: null,
      questionVi: `AI chưa đọc xong ${parserMeta.aiFailedSheets.length} sheet (${parserMeta.aiFailedSheets.join(', ')}) do nghẽn API tạm thời. Bạn muốn bấm "Đọc lại từ RAW" hay đã kiểm tra thủ công các sheet này?`,
      contextVi: 'Cảnh báo an toàn: đảm bảo không bỏ sót ghi chú/phụ phí ở các sheet chưa quét hết.',
      suggestedOptions: [
        {
          label: 'Đã kiểm tra thủ công các sheet này',
          value: 'ACK_PARTIAL_OK',
          action: 'ACK_ALERT',
          payload: { status: 'ANSWERED', note: `Ops đã kiểm tra: ${parserMeta.aiFailedSheets.join(', ')}` },
        },
      ],
      isResolvedNow: false,
    });
  }

  // Đối soát: mỗi sheet còn ô trông như giá chưa được đọc phải được xác nhận
  for (const { kind, sheetName, count, sample: cells, groups, readCount } of parserMeta.unreadCells || []) {
    const isText = kind === 'TEXT';
    const isReadback = kind === 'READBACK';
    const isZone = kind === 'ZONE';
    const sample = cells.map((c) => `${c.cellAddress}=${shownCellValue(c.value)}`).join(isText ? '\n' : ', ');
    // Mọi ô chưa đọc đều nằm ở dòng ghi rõ mức cân: có thể là giá trọn gói cả lô (vd. "< 3KG" trong cột "VNĐ / KG")
    const flatBands = !kind && cells.length === count && cells.every((c) => c.band)
      ? cells.map((c) => ({ cellAddress: c.cellAddress, ...c.band! }))
      : [];
    desiredQuestions.push({
      questionKey: `${isText ? 'UNREAD_TEXT' : isReadback ? 'READBACK_MISMATCH' : 'UNREAD_CELLS'}:${sheetName}`,
      category: 'AI_NOTE',
      severity: 'BLOCKER',
      targetSheet: sheetName,
      targetCellOrRef: cells[0]?.cellAddress || null,
      relatedRuleId: null,
      questionVi: isReadback
        ? `Sheet "${sheetName}" có ${count} ô giá lưu khác với file gốc. Đã đối chiếu file gốc chưa?`
        : isZone
        ? `Sheet "${sheetName}" có ${count} ô số (trông như mã vùng, mã bưu chính) nhưng chưa đọc được dòng nào. Có cần dùng bảng này không?`
        : isText
        ? `Sheet "${sheetName}" còn ${count} câu có số tiền chưa thành phụ phí. Đã đối chiếu file gốc chưa?`
        : `Sheet "${sheetName}" còn ${count} ô số chưa được đọc vào bảng giá. Đã đối chiếu file gốc chưa?`,
      contextVi: [
        readCount ? `Đã đọc ${readCount} ô giá, còn ${count} ô chưa đọc (${Math.round((count / (readCount + count)) * 100)}%).` : '',
        ...(groups ?? []).map((g) => `Cột ${g.column}${g.header ? ` "${g.header}"` : ''}: ${unreadGroupRange(g)} (từ ô ${g.firstCell})`),
        `${sample}${count > cells.length ? `, … và ${count - cells.length} mục khác` : ''}`,
      ].filter(Boolean).join('\n'),
      suggestedOptions: [
        {
          label: isReadback
            ? 'Đã đối chiếu: giá đã lưu là đúng'
            : isZone
            ? 'Đã xem file gốc: bảng này không cần dùng để tính giá'
            : isText
            ? 'Đã đối chiếu: các câu này không cần đưa vào tính giá'
            : 'Đã đối chiếu: các ô này không phải giá cần lấy',
          value: 'ACK_UNREAD_OK',
          action: 'ACK_ALERT',
          payload: { status: 'ANSWERED', note: `Người duyệt xác nhận bỏ qua ${count} ${isText ? 'câu' : 'ô'}` },
        },
        ...(flatBands.length > 0
          ? [
              {
                label: `Đây là giá trọn gói cả lô cho mức cân đó (${flatBands.map((b) => `${b.cellAddress} ${b.label} = ${b.amount.toLocaleString('vi-VN')}`).join('; ')})`,
                value: 'UNREAD_FLAT_BANDS',
                action: 'ADD_FLAT_BANDS' as const,
                payload: { status: 'ANSWERED', sheet: sheetName, bands: flatBands },
              },
            ]
          : []),
        ...(isReadback
          ? []
          : [
              {
                label: 'Có cần dùng: hệ thống chưa tự tính, nhắc người báo giá',
                value: 'UNREAD_NEEDED',
                action: 'HOLD_UNREAD' as const,
                payload: { status: 'ANSWERED', sheet: sheetName, cells: sample, count },
              },
            ]),
      ],
      isResolvedNow: false,
    });
  }

  // Sheet bị ẩn trong file nhưng vẫn có giá: thường là bảng cũ hoặc nội bộ, không tự tin dùng
  for (const { sheetName, priceCount } of parserMeta.hiddenSheets || []) {
    desiredQuestions.push({
      questionKey: `HIDDEN_SHEET:${sheetName}`,
      category: 'AI_NOTE',
      severity: 'BLOCKER',
      targetSheet: sheetName,
      targetCellOrRef: null,
      relatedRuleId: null,
      questionVi: `Sheet "${sheetName}" đang bị ẩn trong file nhưng có ${priceCount} dòng giá. Có dùng bảng giá này không?`,
      contextVi: 'Sheet ẩn thường là bảng cũ hoặc để tính nội bộ. Mở file gốc (chuột phải tên sheet → Hiện) rồi đối chiếu ngày áp dụng và giá với các sheet còn lại.',
      suggestedOptions: [
        {
          label: 'Có, sheet này đang áp dụng — dùng',
          value: 'ACK_HIDDEN_USE',
          action: 'ACK_ALERT',
          payload: { status: 'ANSWERED', note: `Người duyệt xác nhận dùng sheet ẩn ${sheetName}` },
        },
        {
          label: 'Không, bảng cũ hoặc nội bộ — bỏ sheet này khỏi bảng giá',
          value: 'DROP_HIDDEN_SHEET',
          action: 'DROP_SHEET',
          payload: { sheet_name: sheetName },
        },
      ],
      isResolvedNow: false,
    });
  }

  // 5. Cross-sheet deep business audit questions generated by AI (suppress redundant FX/Remote duplicates; attach real SET_VAT when actionable)
  if (Array.isArray(parserMeta.aiAuditQuestions)) {
    // Tên sheet đúng như trong bảng giá: AI có thể viết khác hoa thường
    const sheetByLower = new Map(Array.from(sheetStats.keys()).map((s) => [s.trim().toLowerCase(), s]));
    for (const aq of parserMeta.aiAuditQuestions) {
      if (aq.focus === 'FX_RATE' && missingFxCurrencies.length > 0) continue;
      if (/remote|vsvx|das/i.test(`${aq.audit_key} ${aq.question_vi}`) && remoteZipGroups.size > 0) continue;
      const singleTargetSheet = aq.target_sheet ? sheetByLower.get(aq.target_sheet.trim().toLowerCase()) ?? null : null;

      desiredQuestions.push({
        questionKey: `${AI_AUDIT_PREFIX}${aq.audit_key}`,
        category: 'AI_NOTE',
        // Câu AI tự đặt đổi theo lần chạy nên không được chặn duyệt
        severity: 'RECOMMENDED',
        // Sheet AI nêu không phải sheet giá (vd sheet chính sách): câu áp cho cả bảng
        targetSheet: singleTargetSheet,
        targetCellOrRef: aq.focus,
        relatedRuleId: null,
        questionVi: aq.question_vi,
        contextVi: `${aq.context_vi}${aq.source_quote ? ` (Bằng chứng: "${aq.source_quote}")` : ''}${
          aq.target_sheet && !singleTargetSheet ? ` (AI nêu sheet "${aq.target_sheet}")` : ''
        }`.trim(),
        // Lựa chọn nào đổi số thì đổi thật (đã kiểm số và sheet); chưa chắc thì có lựa chọn khóa báo giá
        suggestedOptions: auditOptions(aq, singleTargetSheet, singleTargetSheet),
        isResolvedNow: false,
      });
    }
  }

  // Quy tắc tính giá theo đại lý (làm tròn, cân tối thiểu, kg/bill, ZIP nhiều mức phí)
  // Chỉ hỏi khi bảng còn chờ duyệt: bảng đã áp dụng trước khi có các câu này không bị khóa lại
  // Cả lúc đang nạp (INGESTING): câu phải có sẵn trước khi skill trả lời hộ và bảng mở ra
  if (['PENDING_REVIEW', 'INGESTING'].includes(batch.batchStatus || '')) desiredQuestions.push(
    ...pricingRuleQuestions(
      items,
      surcharges,
      loadPartnerPreset(batch.receipt?.partnerId || '', batch.receipt?.partnerName || ''),
      await newSheetsOf(ctx.prisma, batchId),
    ),
  );

  // Deduplicate desiredQuestions by questionKey and upsert safely (prevents concurrent race condition)
  const dedupedMap = new Map<string, (typeof desiredQuestions)[number]>();
  for (const q of desiredQuestions) {
    if (!dedupedMap.has(q.questionKey)) {
      dedupedMap.set(q.questionKey, q);
    }
  }

  // Clean up legacy per-row REMOTE_ZIP and fragmented per-row UNSUPPORTED_RULE questions
  await ctx.prisma.clarificationQuestion.deleteMany({
    where: {
      batchId,
      OR: [
        { category: 'REMOTE_ZIP', questionKey: { startsWith: 'SURCHARGE_AMOUNT:' } },
        { category: 'UNSUPPORTED_RULE', questionKey: { startsWith: 'UNSUPPORTED_RULE:' } },
      ],
    },
  });

  const existingRows = await ctx.prisma.clarificationQuestion.findMany({
    where: { batchId },
  });
  const existingByKey = new Map(existingRows.map((r) => [r.questionKey, r]));
  const nowIso = new Date().toISOString();

  const toCreate: Array<{
    id: string;
    batchId: string;
    questionKey: string;
    category: string;
    severity: string;
    targetSheet: string | null;
    targetCellOrRef: string | null;
    relatedRuleId: string | null;
    questionVi: string;
    contextVi: string | null;
    suggestedOptionsJson: string;
    status: string;
    answerRaw: string | null;
    answeredBy: string | null;
    answeredAt: string | null;
    answerPayloadJson: string | null;
    saveToSkill: number;
    createdAt: string;
  }> = [];

  const toUpdateIds: Array<{
    id: string;
    severity: string;
    questionVi: string;
    contextVi: string | null;
    suggestedOptionsJson: string;
    status: string;
    answerRaw: string | null;
    answeredAt: string | null;
    targetCellOrRef: string | null;
  }> = [];

  for (const q of dedupedMap.values()) {
    const existing = existingByKey.get(q.questionKey);
    if (!existing) {
      toCreate.push({
        id: uuidv4(),
        batchId,
        questionKey: q.questionKey,
        category: q.category,
        severity: q.severity,
        targetSheet: q.targetSheet,
        targetCellOrRef: q.targetCellOrRef,
        relatedRuleId: q.relatedRuleId,
        questionVi: q.isResolvedNow && q.fileVi ? q.fileVi : q.questionVi,
        contextVi: q.contextVi,
        suggestedOptionsJson: JSON.stringify(q.suggestedOptions),
        status: q.isResolvedNow ? 'ANSWERED' : 'OPEN',
        answerRaw: q.isResolvedNow ? resolvedFromFileText(q, batch.effectiveFrom) : null,
        answeredBy: q.isResolvedNow ? 'SYSTEM_EXTRACTOR' : null,
        answeredAt: q.isResolvedNow ? nowIso : null,
        answerPayloadJson: q.isResolvedNow && q.filePayload ? JSON.stringify(q.filePayload) : null,
        saveToSkill: 1,
        createdAt: nowIso,
      });
    } else {
      // Nhóm vùng xa còn dòng chưa ai duyệt thì phải mở lại, kể cả câu đã từng đóng
      const reopen = q.category === 'REMOTE_ZIP' && !q.isResolvedNow;
      const nextStatus =
        existing.status === 'OPEN' && q.isResolvedNow ? 'ANSWERED' : reopen ? 'OPEN' : existing.status;
      const nextAnswerRaw =
        existing.status === 'OPEN' && q.isResolvedNow
          ? 'Đã xử lý trực tiếp trên bảng kiểm duyệt'
          : existing.answerRaw;
      const nextAnsweredAt =
        existing.status === 'OPEN' && q.isResolvedNow ? nowIso : existing.answeredAt;
      const nextOptsJson = JSON.stringify(q.suggestedOptions);
      const nextVi = q.isResolvedNow && q.fileVi && existing.answeredBy === 'SYSTEM_EXTRACTOR' ? q.fileVi : q.questionVi;
      // Câu còn mở thì ô/danh sách đích theo lần đọc mới (vd. tỷ giá: bỏ loại tiền vừa có tỷ giá chung),
      // để máy chủ và ô nhập khớp với chữ câu hỏi. Câu đã trả lời giữ nguyên (câu trả lời gắn với danh sách cũ),
      // trừ câu tỷ giá: chữ câu đã theo danh sách mới, ô sửa mà còn loại đã có tỷ giá chung thì sẽ ghi đè tỷ giá chung
      const nextRef = nextStatus === 'OPEN' || q.questionKey === 'BATCH_FOREIGN_CURRENCY' ? q.targetCellOrRef : existing.targetCellOrRef;

      if (
        existing.status !== nextStatus ||
        existing.questionVi !== nextVi ||
        existing.suggestedOptionsJson !== nextOptsJson ||
        existing.targetCellOrRef !== nextRef
      ) {
        toUpdateIds.push({
          id: existing.id,
          severity: q.severity,
          questionVi: nextVi,
          contextVi: q.contextVi,
          suggestedOptionsJson: nextOptsJson,
          status: nextStatus,
          answerRaw: nextAnswerRaw,
          answeredAt: nextAnsweredAt,
          targetCellOrRef: nextRef,
        });
      }
    }
  }

  if (toCreate.length > 0) {
    await ctx.prisma.clarificationQuestion.createMany({ data: toCreate });
  }
  if (toUpdateIds.length > 0) {
    await ctx.prisma.$transaction(
      toUpdateIds.map((u) =>
        ctx.prisma.clarificationQuestion.update({
          where: { id: u.id },
          data: {
            severity: u.severity,
            questionVi: u.questionVi,
            contextVi: u.contextVi,
            suggestedOptionsJson: u.suggestedOptionsJson,
            status: u.status,
            answerRaw: u.answerRaw,
            answeredAt: u.answeredAt,
            targetCellOrRef: u.targetCellOrRef,
          },
        }),
      ),
    );
  }

  // Nhóm vùng xa đã duyệt hết, hoặc sheet đã có giá cho hàng nhẹ (thêm giá trọn gói): câu không còn cần hỏi thì đóng
  const staleRemote = existingRows.filter(
    (r) => r.status === 'OPEN' && (r.questionKey.startsWith('REMOTE_ZIP_GROUP:') || r.questionKey.startsWith('RULE_MIN_BILLABLE:')) && !dedupedMap.has(r.questionKey),
  );
  for (const row of staleRemote) {
    await ctx.prisma.clarificationQuestion.update({
      where: { id: row.id },
      data: {
        status: 'ANSWERED',
        answerRaw: row.answerRaw ?? (row.questionKey.startsWith('RULE_MIN_BILLABLE:') ? 'Sheet đã có giá cho hàng nhẹ hơn' : 'Đã xử lý trực tiếp trên bảng kiểm duyệt'),
        answeredBy: row.answeredBy ?? 'SYSTEM_EXTRACTOR',
        answeredAt: row.answeredAt ?? nowIso,
      },
    });
  }

  // Tỷ giá là cấu hình chung: đã nhập ở file khác thì file này không hỏi lại
  if (missingFxCurrencies.length === 0) {
    await ctx.prisma.clarificationQuestion.updateMany({
      where: { batchId, questionKey: 'BATCH_FOREIGN_CURRENCY', status: 'OPEN' },
      data: { status: 'ANSWERED', answerRaw: 'Đã có tỷ giá chung', answeredBy: 'SYSTEM_EXTRACTOR', answeredAt: nowIso },
    });
  }

  const finalRows = await ctx.prisma.clarificationQuestion.findMany({
    where: { batchId },
    orderBy: [{ severity: 'asc' }, { createdAt: 'asc' }],
  });

  const questions: ClarificationQuestionDto[] = finalRows.map((r) => ({
    id: r.id,
    batch_id: r.batchId,
    question_key: r.questionKey,
    category: r.category,
    severity: (r.severity as ClarificationQuestionDto['severity']) || 'RECOMMENDED',
    target_sheet: r.targetSheet,
    target_cell_or_ref: r.targetCellOrRef,
    related_rule_id: r.relatedRuleId,
    question_vi: r.questionVi,
    context_vi: r.contextVi,
    suggested_options: safeJsonParse<SuggestedOption[]>(r.suggestedOptionsJson, []),
    status: (r.status as ClarificationQuestionDto['status']) || 'OPEN',
    answer_raw: r.answerRaw,
    answer_payload: safeJsonParse<Record<string, unknown> | null>(r.answerPayloadJson, null),
    answered_by: r.answeredBy,
    answered_at: r.answeredAt,
    save_to_skill: r.saveToSkill === 1,
  }));

  const openCount = questions.filter((q) => q.status === 'OPEN').length;
  // Cùng định nghĩa "câu bắt buộc" với việc chặn duyệt: mức BLOCKER và câu quy tắc tính giá của sheet
  const blockerOpenCount = questions.filter(
    (q) =>
      q.status === 'OPEN' &&
      isRequiredQuestion({ severity: q.severity, questionKey: q.question_key, targetSheet: q.target_sheet ?? null }),
  ).length;
  const answeredCount = questions.filter((q) => q.status === 'ANSWERED').length;
  const autoResolvedCount = questions.filter(
    (q) => q.status === 'AUTO_RESOLVED_BY_SKILL',
  ).length;

  return {
    batch_id: batch.id,
    batch_code: batch.batchCode,
    batch_status: batch.batchStatus,
    partner_id: batch.receipt.partnerId,
    partner_name: batch.receipt.partnerName,
    applied_skill: parserMeta.appliedSkillCode
      ? {
          skill_id: parserMeta.appliedSkillId || null,
          skill_code: parserMeta.appliedSkillCode,
          summary: parserMeta.appliedSkillSummary || null,
        }
      : null,
    summary: {
      total: questions.length,
      open: openCount,
      blocker_open: blockerOpenCount,
      answered: answeredCount,
      auto_resolved: autoResolvedCount,
      ready_to_approve: blockerOpenCount === 0,
    },
    questions,
  };
}

/** "4 ô, từ 850.000 đến 1.000.000"; cột ghi bằng chữ thì nêu ví dụ, không in khoảng 0–0. */
export function unreadGroupRange(g: { count: number; min: number; max: number; numericCount?: number; textExample?: string }): string {
  // Nhóm lưu trước khi có numericCount: coi như toàn số, như cũ
  const numeric = g.numericCount ?? g.count;
  const parts = [`${g.count} ô`];
  if (numeric > 0) parts.push(g.min === g.max ? `đều là ${g.min.toLocaleString('vi-VN')}` : `từ ${g.min.toLocaleString('vi-VN')} đến ${g.max.toLocaleString('vi-VN')}`);
  if (g.textExample && numeric < g.count) parts.push(`${numeric > 0 ? 'có ô' : ''} ghi bằng chữ, vd. "${g.textExample}"`.trim());
  return parts.join(', ');
}

/** Cả sheet cùng một trạng thái PPXD/VAT đã rõ (gồm, hoặc chưa gồm có mức %) thì trả về đúng câu trả lời đó; lẫn lộn thì không */
function uniformTax(seen: Set<string>, key: 'fuel' | 'vat'): Record<string, unknown> | undefined {
  if (seen.size !== 1) return undefined;
  const [status, rate] = [...seen][0].split('|');
  if (status === 'INCLUDED') return { [`${key}_status`]: 'INCLUDED', [`${key}_rate_percent`]: 0 };
  if (status === 'EXCL' && rate !== '') return { [`${key}_status`]: 'EXCL', [`${key}_rate_percent`]: Number(rate) };
  return undefined;
}

/**
 * Câu máy tự chốt từ file: ghi rõ đã chốt giá trị nào để người duyệt đối chiếu với file gốc
 * ("Theo file: Chưa gồm VAT — cộng 8%"), thay vì chỉ ghi "đã xác định".
 */
export function resolvedFromFileText(q: {
  questionKey: string;
  suggestedOptions: SuggestedOption[];
  filePayload?: Record<string, unknown>;
}, effectiveFrom: string | null): string {
  const filePayload = q.filePayload;
  if (filePayload) {
    const match = q.suggestedOptions.find((o) => {
      const payload = (o.payload ?? {}) as Record<string, unknown>;
      return Object.entries(filePayload).every(([k, v]) => payload[k] === v);
    });
    if (match) return `Theo file: ${match.label}`;
  }
  const iso = effectiveFrom?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (q.questionKey === 'BATCH_EFFECTIVE_FROM' && iso) return `Theo file: áp dụng từ ${iso[3]}/${iso[2]}/${iso[1]}`;
  return 'Đã xác định sẵn từ file gốc';
}

/** Sheet danh bạ / liên hệ (số điện thoại nhân viên, hotline): không phải bảng giá hay quy tắc */
export function isContactSheet(sheetName: string): boolean {
  return /(?<![\p{L}])(?:SĐT|SDT|LIÊN\s*HỆ|DANH\s*BẠ|HOTLINE)(?![\p{L}])/iu.test((sheetName || '').normalize('NFC'));
}
