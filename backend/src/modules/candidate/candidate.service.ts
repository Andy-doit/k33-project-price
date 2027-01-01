import type { Prisma } from '@prisma/client';
import { floorReasons, markFilePrice } from '@domain/price-floor';
import { assertPlausibleEdit } from '@domain/price-edit-sanity';
import { parseViolationReasons } from '@domain/violation-reasons';
import { assertIsoDate } from '@domain/iso-date';
import { activeSiblings, newerThan, olderFileMessage, ReplaceMode, scheduledSiblings, type ReplaceCandidate } from './replace-scope';
import { scheduledSuccessors } from './scheduled-successor';
import { findingKey, findingQuestionKey, mustConfirm } from '@domain/finding-key';
import { decodeParserMeta } from '@modules/intake/intake.service';
import { DIFF_FIELDS, loadBaseline, loadPriceChanges, summarizeDiff } from './price-change';
import { listApprovalBlockers } from './approval-blockers';
import { computeBaselineAllin } from '@domain/baseline-allin';
import { batchStatusLabel } from '@domain/batch-status-label';

/** Câu hỏi do AI nêu (khác câu hệ thống tự đặt dù cùng nhóm AI_NOTE) */
const AI_QUESTION_PREFIXES = ['AI_AUDIT:', 'AI_ALERT:', 'AI_POLICY:', 'AI_CONFLICT:'];

/** Loại quy tắc phụ phí của bảng cũ bị tắt khi bảng mới thay nó */
const REPLACED_RULE_CATEGORIES = [
  'MANDATORY_FEE',
  'COMMODITY',
  'IMPORT_SURCHARGE',
  'CONDITION_NOTE',
  'UNSUPPORTED_RULE',
  'REMOTE_ZIPCODE',
  'ZIP_ZONE_MAP',
  'EXEMPTION',
  'LIMIT',
];

/** Người khác vừa đổi trạng thái bảng này giữa lúc kiểm và lúc lưu */
const RACE_MESSAGE = 'Bảng giá này vừa được người khác xử lý. Tải lại trang để xem trạng thái mới.';
const dayBeforeIso = (iso: string) => plusDaysIso(iso, -1);

const stamp = (now: Date) => now.toISOString().replace('T', ' ').slice(0, 19);
import { plusDaysIso, vnToday } from '@domain/vn-date';
import {
  INFO_ONLY_FILTER,
  isOptionalRule,
  isUnreviewedRule,
  OPTIONAL_RULE_FILTERS,
  UNREVIEWED_RULE_FILTERS,
} from '@domain/rule-review';
import { heldFuelSheets } from '@domain/fuel-hold';
import { applyTierAmounts, hasPricedTiers, pricedBeyondAmount, TierAmountEdits } from '@domain/rule-tiers';
import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
  UnprocessableEntityException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { randomUUID as uuidv4 } from 'crypto';
import { assertUnchanged, ExpectedItemValues } from './expected-values';

export interface EditCandidateItemInput {
  base_rate?: number;
  fuel_status?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  fuel_rate_percent?: number;
  vat_status?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  vat_rate_percent?: number | null;
  notes?: string;
  editor_name?: string;
  reason?: string;
  /** Giá trị người sửa đang thấy; khác trên máy chủ thì không lưu (409) */
  expected?: ExpectedItemValues;
  /** Người sửa đã xác nhận giá lệch xa giá đang có (≥ ×10) là đúng */
  confirm_unusual?: boolean;
}

export interface ReviewSurchargeRuleInput {
  rule_status: 'APPROVED' | 'HOLD' | 'PENDING_REVIEW' | 'NEED_REVIEW';
  surcharge_amount?: number;
  surcharge_unit?: string;
  currency?: string;
  min_surcharge_amount?: number;
  tier_amounts?: TierAmountEdits;
  /** Phí đọc từ ảnh/PDF (mã IMG_…): cộng cho mọi lô của bảng hay chỉ khi chọn như loại hàng */
  charge_for?: 'ALL_SHIPMENTS' | 'WHEN_SELECTED';
  notes?: string;
  reviewer_name?: string;
}

/** Nhân bản không được biến khoản đang giữ / chưa kiểm thành khoản sẽ tự duyệt theo batch. */
function carriedRuleStatus(rule: {
  ruleStatus: string;
  ruleCategory: string;
  verifiedBy: string | null;
  surchargeAmount: number;
  tiersJson?: string | null;
}): string {
  if (rule.ruleStatus === 'HOLD') return 'HOLD';
  if (rule.ruleCategory === 'UNSUPPORTED_RULE' || isUnreviewedRule(rule)) {
    return 'NEED_REVIEW';
  }
  // Khoản người đã duyệt thì giữ nguyên chữ ký duyệt; dòng thuần thông tin chờ duyệt theo batch
  return rule.verifiedBy ? 'APPROVED' : 'PENDING_REVIEW';
}

// D32: bản chỉnh sửa chép theo từng đợt ngắn như lúc lưu file (F212). Bảng có danh sách mã ZIP dài (115.166 phụ phí,
// 212.765 dòng sheet) chép trong một giao dịch giữ khoá ghi gần 30 giây, mọi lệnh ghi khác (đăng nhập, trả lời câu hỏi)
// phải chờ rồi nhận "đang bận". Mỗi lệnh tối đa CLONE_WRITE_CHUNK dòng, mỗi giao dịch tối đa CLONE_SLICE_ROWS dòng.
const CLONE_WRITE_CHUNK = 500;
const CLONE_SLICE_ROWS = 5000;
const CLONE_SHEET_SLICE = 20000;
/** Nghỉ ngắn giữa hai đợt để lệnh ghi khác đang chờ khoá chen vào được */
const yieldWriteLock = () => new Promise((resolve) => setTimeout(resolve, 100));

const LOCKED_MESSAGE =
  'Bảng giá này đã chốt duyệt nên đã khóa. Hãy "Nhân bản bản mới" rồi sửa trên bản đó.';
/** Bảng ở các trạng thái này còn duyệt được khoản "duyệt khi cần" */
const LATE_REVIEW_STATUSES = ['APPROVED', 'SCHEDULED', 'ACTIVE'];

/** Chỉ lần duyệt ĐẦU TIÊN; khoản đã có người chốt thì muốn đổi phải tạo bản chỉnh sửa */
function canReviewAfterLock(rule: {
  ruleCategory: string;
  chargeScope: string;
  ruleStatus: string;
  verifiedBy: string | null;
}): boolean {
  return isOptionalRule(rule) && !rule.verifiedBy && ['PENDING_REVIEW', 'NEED_REVIEW'].includes(rule.ruleStatus);
}

function lateReviewData(
  batch: { batchStatus: string | null; effectiveFrom: string | null; effectiveTo: string | null },
  decision: 'APPROVED' | 'HOLD',
  reviewer: string,
  nowIso: string,
) {
  if (decision === 'HOLD') return { ruleStatus: 'HOLD' };
  const live = batch.batchStatus === 'ACTIVE';
  return {
    ruleStatus: live ? 'ACTIVE' : 'APPROVED',
    effectiveFrom: batch.effectiveFrom,
    effectiveTo: batch.effectiveTo,
    ...(live ? { activatedBy: reviewer, activatedAt: nowIso } : {}),
  };
}

@Injectable()
export class CandidateService {
  private readonly logger = new Logger(CandidateService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Inline edit a candidate item inside an ACID transaction:
   * - Blocks edits if batch is already APPROVED or REJECTED.
   * - Writes immutable audit log entries to `candidate_edit_logs` for each changed field.
   * - Recalculates batch valid/warning/error counters.
   */
  public async updateItem(id: string, dto: EditCandidateItemInput) {
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.candidateItem.findUnique({
        where: { id },
        include: { batch: true },
      });

      if (!item) {
        throw new NotFoundException('Không tìm thấy dòng cước candidate!');
      }

      if (item.batch.batchStatus !== 'PENDING_REVIEW') {
        throw new ConflictException(
          `Không thể chỉnh sửa vì đợt bóc tách đang ở trạng thái ${batchStatusLabel(item.batch.batchStatus)}.`,
        );
      }

      await assertUnchanged([item], dto.expected ? { [item.id]: dto.expected } : null, (itemId, fieldName) =>
        tx.candidateEditLog.findFirst({ where: { itemId, fieldName }, orderBy: { editedAt: 'desc' } }),
      );

      const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const editor = dto.editor_name || 'Chưa ghi tên';
      const logs: Array<{
        id: string;
        itemId: string;
        batchId: string;
        editedBy: string;
        fieldName: string;
        oldValue: string | null;
        newValue: string | null;
        reason: string | null;
        editedAt: string;
      }> = [];

      const dataToUpdate: Record<string, unknown> = {};

      if (dto.base_rate !== undefined && dto.base_rate !== item.baseRate) {
        assertPlausibleEdit(item.baseRate, dto.base_rate, item.currency, dto.confirm_unusual === true);
        dataToUpdate.baseRate = dto.base_rate;
        logs.push({
          id: uuidv4(),
          itemId: id,
          batchId: item.batchId,
          editedBy: editor,
          fieldName: 'base_rate',
          oldValue: String(item.baseRate),
          newValue: String(dto.base_rate),
          reason: dto.reason || 'Ops Inline Edit',
          editedAt: nowIso,
        });
      }

      const effectiveFuelStatus = dto.fuel_status ?? item.fuelStatus;
      const effectiveBaseRate = dto.base_rate !== undefined ? dto.base_rate : item.baseRate;
      const effectiveFuelPercent =
        dto.fuel_rate_percent !== undefined ? dto.fuel_rate_percent : item.fuelRatePercent;
      const effectiveVatStatus = dto.vat_status ?? (item.vatStatus || 'UNKNOWN');

      if (dto.fuel_status !== undefined && dto.fuel_status !== item.fuelStatus) {
        dataToUpdate.fuelStatus = dto.fuel_status;
        logs.push({
          id: uuidv4(),
          itemId: id,
          batchId: item.batchId,
          editedBy: editor,
          fieldName: 'fuel_status',
          oldValue: item.fuelStatus,
          newValue: dto.fuel_status,
          reason: dto.reason || 'Ops Inline Edit',
          editedAt: nowIso,
        });
      }

      if (dto.fuel_rate_percent !== undefined && dto.fuel_rate_percent !== item.fuelRatePercent) {
        dataToUpdate.fuelRatePercent = dto.fuel_rate_percent;
        logs.push({
          id: uuidv4(),
          itemId: id,
          batchId: item.batchId,
          editedBy: editor,
          fieldName: 'fuel_rate_percent',
          oldValue: item.fuelRatePercent === null ? null : String(item.fuelRatePercent),
          newValue: dto.fuel_rate_percent === null ? null : String(dto.fuel_rate_percent),
          reason: dto.reason || 'Ops Inline Edit',
          editedAt: nowIso,
        });
      }

      if (dto.vat_status !== undefined && dto.vat_status !== (item.vatStatus || 'UNKNOWN')) {
        dataToUpdate.vatStatus = dto.vat_status;
        logs.push({
          id: uuidv4(),
          itemId: id,
          batchId: item.batchId,
          editedBy: editor,
          fieldName: 'vat_status',
          oldValue: item.vatStatus || 'UNKNOWN',
          newValue: dto.vat_status,
          reason: dto.reason || 'Ops VAT Verification',
          editedAt: nowIso,
        });
      }

      if (dto.vat_rate_percent !== undefined && dto.vat_rate_percent !== item.vatRatePercent) {
        dataToUpdate.vatRatePercent = dto.vat_rate_percent;
        logs.push({
          id: uuidv4(),
          itemId: id,
          batchId: item.batchId,
          editedBy: editor,
          fieldName: 'vat_rate_percent',
          oldValue: item.vatRatePercent !== null && item.vatRatePercent !== undefined ? String(item.vatRatePercent) : null,
          newValue: dto.vat_rate_percent !== null ? String(dto.vat_rate_percent) : null,
          reason: dto.reason || 'Ops VAT Verification',
          editedAt: nowIso,
        });
      } else if (dto.vat_status === 'INCLUDED' || dto.vat_status === 'UNKNOWN') {
        dataToUpdate.vatRatePercent = null;
      }

      const reasons: string[] = [];
      if (effectiveFuelStatus === 'UNKNOWN') reasons.push('UNKNOWN_FUEL_SURCHARGE');
      if (effectiveVatStatus === 'UNKNOWN') reasons.push('UNKNOWN_VAT');

      if (reasons.length > 0) {
        dataToUpdate.ruleCheckStatus = 'WARNING';
        dataToUpdate.ruleViolationReasons = JSON.stringify(reasons);
      } else {
        dataToUpdate.ruleCheckStatus = 'VALID';
        dataToUpdate.ruleViolationReasons = '[]';
      }
      dataToUpdate.baselineAllinRate = computeBaselineAllin(
        effectiveBaseRate,
        effectiveFuelStatus,
        effectiveFuelPercent,
        (dataToUpdate.currency as string | undefined) ?? item.currency,
      );

      if (dto.notes !== undefined && dto.notes !== item.footnoteText) {
        dataToUpdate.footnoteText = dto.notes;
        logs.push({
          id: uuidv4(),
          itemId: id,
          batchId: item.batchId,
          editedBy: editor,
          fieldName: 'footnote_text',
          oldValue: item.footnoteText,
          newValue: dto.notes,
          reason: dto.reason || 'Ops Inline Edit',
          editedAt: nowIso,
        });
      }

      await tx.candidateItem.update({
        where: { id },
        data: dataToUpdate,
      });

      if (logs.length > 0) {
        await tx.candidateEditLog.createMany({ data: logs });
      }

      // Recalculate batch counters
      const [validCount, warningCount, errorCount] = await Promise.all([
        tx.candidateItem.count({ where: { batchId: item.batchId, ruleCheckStatus: 'VALID' } }),
        tx.candidateItem.count({ where: { batchId: item.batchId, ruleCheckStatus: 'WARNING' } }),
        tx.candidateItem.count({ where: { batchId: item.batchId, ruleCheckStatus: 'ERROR' } }),
      ]);

      await tx.candidateBatch.update({
        where: { id: item.batchId },
        data: {
          validRowsCount: validCount,
          warningRowsCount: warningCount,
          errorRowsCount: errorCount,
        },
      });

      return { status: 'UPDATED', itemId: id, loggedChanges: logs.length };
    });
  }

  /**
   * Tóm tắt cho trợ lý bảng giá: còn việc gì chặn duyệt (đúng danh sách duyệt dùng),
   * giá đổi bao nhiêu so với bản đang dùng, bao nhiêu câu đã tự trả lời theo ghi nhớ của đại lý.
   */
  public async getAssistantSummary(batchId: string) {
    const batch = await this.prisma.candidateBatch.findUnique({ where: { id: batchId }, include: { receipt: true } });
    if (!batch) throw new NotFoundException('Không tìm thấy đợt bảng giá!');

    const [blockers, sheets, autofilled, baseline, aiFees, aiQuestions, aiRequired] = await Promise.all([
      batch.batchStatus === 'PENDING_REVIEW' ? listApprovalBlockers(this.prisma, batch) : Promise.resolve([]),
      this.prisma.candidateItem.findMany({ where: { batchId }, distinct: ['sourceSheetName'], select: { sourceSheetName: true } }),
      this.prisma.clarificationQuestion.count({ where: { batchId, status: 'ANSWERED', answeredBy: { contains: ' · theo ' } } }),
      batch.receipt ? loadBaseline(this.prisma, batchId, batch.receipt.partnerId) : Promise.resolve(null),
      this.prisma.surchargeRule.count({ where: { receiptId: batch.receiptId, notes: { contains: '[AI Đọc Sheet' } } }),
      // Nhóm AI_NOTE có cả câu do hệ thống đặt (ô chưa đọc, tỷ giá...): chỉ đếm câu AI nêu
      this.prisma.clarificationQuestion.count({ where: { batchId, OR: AI_QUESTION_PREFIXES.map((p) => ({ questionKey: { startsWith: p } })) } }),
      // Câu AI nêu ở mức bắt buộc: để màn trợ lý không gọi mọi câu AI là "không bắt buộc"
      this.prisma.clarificationQuestion.count({
        where: { batchId, severity: 'BLOCKER', OR: AI_QUESTION_PREFIXES.map((p) => ({ questionKey: { startsWith: p } })) },
      }),
    ]);
    const meta = decodeParserMeta(batch.parserVersion);
    const diff = baseline
      ? {
          baseline_batch_code: baseline.batchCode,
          baseline_version: baseline.versionNumber,
          ...summarizeDiff(
            await this.prisma.candidateItem.findMany({ where: { batchId }, select: DIFF_FIELDS }),
            await this.prisma.candidateItem.findMany({ where: { batchId: baseline.id }, select: DIFF_FIELDS }),
          ),
        }
      : null;

    return {
      batch_id: batch.id,
      batch_code: batch.batchCode,
      version_number: batch.versionNumber,
      batch_status: batch.batchStatus,
      partner_name: batch.receipt?.partnerName ?? null,
      source_filename: batch.receipt?.sourceFilename ?? null,
      total_items: batch.totalRowsExtracted ?? 0,
      sheet_count: sheets.length,
      effective_from: batch.effectiveFrom,
      effective_to: batch.effectiveTo,
      /** Còn chặn duyệt, theo đúng thứ tự máy chủ kiểm khi duyệt */
      blockers,
      ready_to_approve: batch.batchStatus === 'PENDING_REVIEW' && blockers.length === 0,
      autofilled_answers: autofilled,
      /** File này được đọc thế nào: chỉ quy tắc của hệ thống, hay có thêm AI rà ghi chú; có dùng skill của đại lý không */
      reading: {
        /** AI_VISION: ảnh/PDF, chính AI đọc ra giá (không có ô để hệ thống đọc) */
        ingestion_mode: meta.ingestionMode ?? null,
        ai_used: meta.aiUsed,
        ai_status: meta.aiStatus,
        ai_sheets: meta.aiInsights?.length ?? 0,
        ai_failed_sheets: meta.aiFailedSheets ?? [],
        /** null: bản đọc cũ chưa ghi AI đọc bao nhiêu */
        ai_coverage: meta.aiCoverage ?? null,
        ai_suggested_fees: aiFees,
        ai_questions: aiQuestions,
        ai_required_questions: aiRequired,
        skill_code: meta.appliedSkillCode ?? null,
        skill_summary: meta.appliedSkillSummary ?? null,
      },
      /** null: đại lý chưa có bản nào để so (lần đầu) */
      diff,
    };
  }

  /** Bảng giá đang dùng sắp hết hạn trong `days` ngày tới, hoặc đã hết hạn (không còn được dùng để báo giá). */
  public async listExpiringTables(days = 7, today = vnToday()) {
    const limit = new Date(`${today}T00:00:00Z`);
    limit.setUTCDate(limit.getUTCDate() + days);
    const until = limit.toISOString().slice(0, 10);
    const rows = await this.prisma.candidateBatch.findMany({
      where: { batchStatus: 'ACTIVE', effectiveTo: { not: null, lte: until } },
      include: { receipt: { select: { partnerId: true, partnerName: true, sourceFilename: true } } },
      orderBy: { effectiveTo: 'asc' },
    });
    const successors = await scheduledSuccessors(this.prisma, rows);
    return rows.map((b) => ({
      batch_id: b.id,
      batch_code: b.batchCode,
      partner_name: b.receipt?.partnerName ?? null,
      source_filename: b.receipt?.sourceFilename ?? null,
      effective_to: b.effectiveTo,
      expired: (b.effectiveTo as string) < today,
      days_left: Math.round((Date.parse(`${b.effectiveTo}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000),
      /** Bảng hẹn ngày sẽ thay bảng này đúng ngày sau khi hết hạn (không có thì null) */
      successor: successors.get(b.id) ?? null,
    }));
  }

  /**
   * Bulk update fuel_status, vat_status / vat_rate_percent, or notes across selected items or an entire sheet in one ACID transaction.
   */
  public async bulkUpdateItems(
    batchId: string,
    itemIds: string[],
    fuelStatus?: 'INCLUDED' | 'EXCL' | 'UNKNOWN',
    editorName?: string,
    notes?: string,
    sheetName?: string,
    fuelRatePercent?: number,
    vatStatus?: 'INCLUDED' | 'EXCL' | 'UNKNOWN',
    vatRatePercent?: number | null,
    expectedItems?: Record<string, ExpectedItemValues>,
  ) {
    if ((!itemIds || itemIds.length === 0) && !sheetName?.trim()) {
      return { status: 'UPDATED', updatedCount: 0 };
    }
    if (!fuelStatus && !vatStatus) {
      throw new BadRequestException('Cần chọn ít nhất trạng thái PPXD hoặc VAT để cập nhật hàng loạt.');
    }

    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.candidateBatch.findUnique({ where: { id: batchId } });
      if (!batch) {
        throw new NotFoundException('Không tìm thấy đợt bóc tách!');
      }
      if (batch.batchStatus !== 'PENDING_REVIEW') {
        throw new ConflictException(
          `Không thể chỉnh sửa vì đợt bóc tách đang ở trạng thái ${batchStatusLabel(batch.batchStatus)}.`,
        );
      }

      const whereTarget: Record<string, unknown> = { batchId };
      if (sheetName?.trim()) {
        whereTarget.sourceSheetName = sheetName.trim();
      } else {
        whereTarget.id = { in: itemIds };
      }

      const items = await tx.candidateItem.findMany({ where: whereTarget });

      await assertUnchanged(
        items,
        expectedItems,
        (itemId, fieldName) =>
          tx.candidateEditLog.findFirst({ where: { itemId, fieldName }, orderBy: { editedAt: 'desc' } }),
        (item) => {
          const row = items.find((i) => i.id === item.id);
          return row ? `dòng ${row.sourceRowIndex}, sheet ${row.sourceSheetName}` : undefined;
        },
      );

      const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const editor = editorName || 'Chưa ghi tên';
      const logs: Array<{
        id: string;
        itemId: string;
        batchId: string;
        editedBy: string;
        fieldName: string;
        oldValue: string | null;
        newValue: string | null;
        reason: string | null;
        editedAt: string;
      }> = [];

      for (const item of items) {
        const nextFuel = fuelStatus ?? (item.fuelStatus as 'INCLUDED' | 'EXCL' | 'UNKNOWN');
        const nextVat = vatStatus ?? ((item.vatStatus || 'UNKNOWN') as 'INCLUDED' | 'EXCL' | 'UNKNOWN');

        if (fuelStatus && item.fuelStatus !== fuelStatus) {
          logs.push({
            id: uuidv4(),
            itemId: item.id,
            batchId,
            editedBy: editor,
            fieldName: 'fuel_status',
            oldValue: item.fuelStatus,
            newValue: fuelStatus,
            reason: 'Ops Bulk Edit',
            editedAt: nowIso,
          });
        }
        if (fuelRatePercent !== undefined && item.fuelRatePercent !== fuelRatePercent) {
          logs.push({
            id: uuidv4(),
            itemId: item.id,
            batchId,
            editedBy: editor,
            fieldName: 'fuel_rate_percent',
            oldValue: item.fuelRatePercent === null ? null : String(item.fuelRatePercent),
            newValue: String(fuelRatePercent),
            reason: 'Ops Bulk Edit',
            editedAt: nowIso,
          });
        }
        if (vatStatus && (item.vatStatus || 'UNKNOWN') !== vatStatus) {
          logs.push({
            id: uuidv4(),
            itemId: item.id,
            batchId,
            editedBy: editor,
            fieldName: 'vat_status',
            oldValue: item.vatStatus || 'UNKNOWN',
            newValue: vatStatus,
            reason: 'Ops Bulk VAT Verification',
            editedAt: nowIso,
          });
        }
        // Đổi mức VAT mà vẫn "Chưa gồm VAT" (VD 8% -> 10%) cũng ghi lịch sử: đọc lại file mới giữ được mức đã sửa
        if (vatStatus && vatRatePercent !== undefined && (item.vatRatePercent ?? null) !== vatRatePercent) {
          logs.push({
            id: uuidv4(),
            itemId: item.id,
            batchId,
            editedBy: editor,
            fieldName: 'vat_rate_percent',
            oldValue: item.vatRatePercent === null || item.vatRatePercent === undefined ? null : String(item.vatRatePercent),
            newValue: vatRatePercent === null ? null : String(vatRatePercent),
            reason: 'Ops Bulk VAT Verification',
            editedAt: nowIso,
          });
        }

        const reasons: string[] = [];
        if (nextFuel === 'UNKNOWN') reasons.push('UNKNOWN_FUEL_SURCHARGE');
        if (nextVat === 'UNKNOWN') reasons.push('UNKNOWN_VAT');
        const ruleStatus = reasons.length > 0 ? 'WARNING' : 'VALID';
        const effectivePct = fuelRatePercent !== undefined ? fuelRatePercent : item.fuelRatePercent;
        const baseline = computeBaselineAllin(item.baseRate, nextFuel, effectivePct, item.currency);

        let nextVatPct = item.vatRatePercent;
        if (vatRatePercent !== undefined) {
          nextVatPct = vatRatePercent;
        } else if (vatStatus === 'INCLUDED' || vatStatus === 'UNKNOWN') {
          nextVatPct = null;
        }

        await tx.candidateItem.update({
          where: { id: item.id },
          data: {
            ...(fuelStatus ? { fuelStatus } : {}),
            ...(fuelRatePercent !== undefined ? { fuelRatePercent } : {}),
            ...(vatStatus ? { vatStatus, vatRatePercent: nextVatPct } : {}),
            ruleCheckStatus: ruleStatus,
            ruleViolationReasons: JSON.stringify(reasons),
            baselineAllinRate: baseline,
            ...(notes !== undefined ? { footnoteText: notes } : {}),
          },
        });
      }

      if (logs.length > 0) {
        await tx.candidateEditLog.createMany({ data: logs });
      }

      const [validCount, warningCount, errorCount] = await Promise.all([
        tx.candidateItem.count({ where: { batchId, ruleCheckStatus: 'VALID' } }),
        tx.candidateItem.count({ where: { batchId, ruleCheckStatus: 'WARNING' } }),
        tx.candidateItem.count({ where: { batchId, ruleCheckStatus: 'ERROR' } }),
      ]);

      await tx.candidateBatch.update({
        where: { id: batchId },
        data: {
          validRowsCount: validCount,
          warningRowsCount: warningCount,
          errorRowsCount: errorCount,
        },
      });

      return { status: 'UPDATED', updatedCount: items.length, loggedChanges: logs.length };
    });
  }

  /**
   * Step 1 of P0 Lifecycle (B02 §3 · DA-CP03/Q08 §7.2–7.3):
   * Approve candidate data (`PENDING_REVIEW` -> `APPROVED`).
   * Data becomes frozen/verified ONLY — NOT yet active in P0 or Sales quotation!
   */
  public async approveBatch(
    id: string,
    reviewerName?: string,
    _replaceMode: ReplaceMode = 'REPLACE_SAME',
    effectiveFromInput?: string,
    effectiveToInput?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.candidateBatch.findUnique({
        where: { id },
        include: { receipt: true },
      });
      if (!batch) {
        throw new NotFoundException('Không tìm thấy đợt bóc tách!');
      }

      if (batch.batchStatus !== 'PENDING_REVIEW') {
        throw new ConflictException(
          `Đợt bóc tách đang ở trạng thái ${batchStatusLabel(batch.batchStatus)}, không thể phê duyệt lại.`,
        );
      }

      // Cùng danh sách với màn "còn mấy việc": báo việc đầu tiên còn chặn
      const [first] = await listApprovalBlockers(tx, batch);
      if (first) {
        if (first.code === 'NO_ROWS') throw new BadRequestException(first.message);
        throw new UnprocessableEntityException(first.message);
      }

      const now = new Date();
      const today = vnToday(now);
      const effectiveFrom = effectiveFromInput?.trim() || batch.effectiveFrom || today;
      const effectiveTo = effectiveToInput?.trim() || batch.effectiveTo || null;

      assertIsoDate(effectiveFrom, 'Ngày bắt đầu hiệu lực');
      assertIsoDate(effectiveTo, 'Ngày hết hạn');
      if (effectiveTo && effectiveTo < effectiveFrom) {
        throw new BadRequestException('Ngày hết hạn phải lớn hơn hoặc bằng ngày bắt đầu hiệu lực.');
      }

      const reviewedAt = now.toISOString().replace('T', ' ').slice(0, 19);
      const reviewer = reviewerName || 'Chưa ghi tên';

      // Cập nhật có điều kiện: hai người bấm duyệt cùng lúc thì người sau nhận 409, không duyệt hai lần
      const claimed = await tx.candidateBatch.updateMany({
        where: { id, batchStatus: 'PENDING_REVIEW' },
        data: {
          batchStatus: 'APPROVED',
          effectiveFrom,
          effectiveTo,
          reviewedBy: reviewer,
          reviewedAt,
        },
      });
      if (claimed.count === 0) throw new ConflictException(RACE_MESSAGE);

      if (batch.receiptId) {
        // Khoản mang chữ "đã duyệt" mà không có người duyệt (dữ liệu cũ) không được theo bảng lên dùng
        await tx.surchargeRule.updateMany({
          where: {
            receiptId: batch.receiptId,
            ruleStatus: { in: ['APPROVED', 'ACTIVE'] },
            verifiedBy: null,
            NOT: INFO_ONLY_FILTER,
          },
          data: { ruleStatus: 'PENDING_REVIEW' },
        });
        await tx.surchargeRule.updateMany({
          // Chỉ dòng thuần thông tin được đi cùng bảng (không ghi tên người duyệt).
          // Khoản "duyệt khi cần" chưa duyệt phải giữ nguyên là chưa duyệt.
          where: { receiptId: batch.receiptId, ruleStatus: 'PENDING_REVIEW', ...INFO_ONLY_FILTER },
          data: { ruleStatus: 'APPROVED' },
        });
        await tx.surchargeRule.updateMany({
          where: { receiptId: batch.receiptId, ruleStatus: 'APPROVED' },
          data: { effectiveFrom, effectiveTo },
        });
      }

      return {
        status: 'APPROVED',
        batch_id: id,
        version_number: batch.versionNumber,
        effective_from: effectiveFrom,
        effective_to: effectiveTo,
        p0_version_id: null,
        superseded_batches_count: 0,
        reviewed_by: reviewer,
        reviewed_at: reviewedAt,
        handoff_message: `Đã duyệt bản v${batch.versionNumber}: đã khóa sửa, chưa dùng để báo giá. Bấm "Áp dụng bảng giá" để đưa vào sử dụng.`,
      };
    });
  }

  /** Cho người duyệt thấy trước file nào sẽ ngừng dùng theo từng cách thay thế. */
  public async replacePreview(id: string) {
    const batch = await this.prisma.candidateBatch.findUnique({ where: { id }, include: { receipt: true } });
    if (!batch) throw new NotFoundException('Không tìm thấy đợt bóc tách!');
    const { same, other } = await activeSiblings(this.prisma, id, batch.receipt?.partnerId || '');
    const file = (b: ReplaceCandidate) => ({ name: b.sourceFilename, effective_from: b.effectiveFrom, lost_sheets: b.lostSheets });
    return { effective_from: batch.effectiveFrom ?? null, same: same.map(file), other: other.map(file) };
  }

  /**
   * Step 2 of P0 Lifecycle (B02 §3 · DA-CP03/Q08 §7.2–7.3):
   * Activate an APPROVED (or SCHEDULED) batch into live P0 storage (`ACTIVE`),
   * superseding prior ACTIVE batches of the same service (`REPLACE_SAME`) or of the whole partner (`REPLACE_ALL`).
   */
  public async activateBatch(
    id: string,
    activatorName?: string,
    replaceMode: ReplaceMode = 'REPLACE_SAME',
    effectiveFromInput?: string,
    effectiveToInput?: string,
    expectedStatus?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.candidateBatch.findUnique({
        where: { id },
        include: { receipt: true },
      });
      if (!batch) {
        throw new NotFoundException('Không tìm thấy đợt bóc tách!');
      }

      if (!['APPROVED', 'SCHEDULED'].includes(batch.batchStatus || '')) {
        if (batch.batchStatus === 'PENDING_REVIEW') {
          throw new ConflictException(
            'Chưa thể kích hoạt: đợt bóc tách phải được Phê duyệt dữ liệu (APPROVED) trước khi kích hoạt vào Kho P0.',
          );
        }
        if (batch.batchStatus === 'ACTIVE') {
          throw new ConflictException('Đợt bảng giá này đã được kích hoạt (ACTIVE) trên Kho P0.');
        }
        throw new ConflictException(
          `Không thể kích hoạt đợt đang ở trạng thái ${batchStatusLabel(batch.batchStatus)}.`,
        );
      }
      // Màn hình còn thấy "đã duyệt" mà người khác vừa hẹn ngày (hoặc ngược lại): không ghi đè ngày và cách thay của họ
      if (expectedStatus && expectedStatus !== batch.batchStatus) throw new ConflictException(RACE_MESSAGE);

      const now = new Date();
      const today = vnToday(now);
      const effectiveFrom = effectiveFromInput?.trim() || batch.effectiveFrom || today;
      const requestedTo =
        effectiveToInput !== undefined
          ? effectiveToInput?.trim() || null
          : batch.effectiveTo || null;

      assertIsoDate(effectiveFrom, 'Ngày bắt đầu hiệu lực');
      assertIsoDate(requestedTo, 'Ngày hết hạn');
      if (requestedTo && requestedTo < effectiveFrom) {
        throw new BadRequestException('Ngày hết hạn phải lớn hơn hoặc bằng ngày bắt đầu hiệu lực.');
      }

      // Áp dụng bảng đã hết hạn sẽ đẩy bảng đang dùng ra mà không báo giá được gì
      if (requestedTo && requestedTo < today) {
        throw new BadRequestException(
          `Bảng giá này đã hết hạn ngày ${requestedTo}. Sửa ngày hết hạn hoặc nạp bảng giá mới rồi mới áp dụng.`,
        );
      }

      // Bảng cùng dịch vụ đã hẹn ngày: tới ngày thì bảng hẹn sau phải thay được bảng trước, không để hai bảng cùng dùng.
      // Bảng hẹn ngày tự thay đúng các bảng được gắn hết hạn hôm trước ngày của nó (activateDueScheduled). Chọn giữ bảng cũ thì không gắn.
      const scheduled = replaceMode !== 'KEEP_OLD' && batch.receipt?.partnerId
        ? await scheduledSiblings(tx, id, batch.receipt.partnerId)
        : { same: [], other: [] };
      const scheduledInScope = replaceMode === 'REPLACE_ALL' ? [...scheduled.same, ...scheduled.other] : scheduled.same;
      const nextStart = scheduledInScope
        .map((b) => b.effectiveFrom)
        .filter((d): d is string => Boolean(d) && d! > effectiveFrom)
        .sort()[0];
      const cutoff = nextStart ? dayBeforeIso(nextStart) : null;
      const effectiveTo = cutoff && (!requestedTo || requestedTo > cutoff) ? cutoff : requestedTo;

      const isScheduledFuture = effectiveFrom > today;
      const targetStatus = isScheduledFuture ? 'SCHEDULED' : 'ACTIVE';
      const activatedAt = now.toISOString().replace('T', ' ').slice(0, 19);
      const activator = activatorName || 'Chưa ghi tên';
      const p0VersionId = isScheduledFuture
        ? null
        : `P0-VER-${now.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;

      // Nhận bảng trước khi đụng bảng khác: hai người bấm áp dụng cùng lúc thì người sau nhận 409
      const claimed = await tx.candidateBatch.updateMany({
        where: { id, batchStatus: batch.batchStatus },
        data: {
          batchStatus: targetStatus,
          effectiveFrom,
          effectiveTo,
          ...(p0VersionId ? { p0HandoffId: p0VersionId } : {}),
        },
      });
      if (claimed.count === 0) throw new ConflictException(RACE_MESSAGE);

      let supersededCount = 0;
      let scheduledCutoverCount = 0;

      const siblings = replaceMode !== 'KEEP_OLD' && batch.receipt?.partnerId
        ? await activeSiblings(tx, id, batch.receipt.partnerId)
        : { same: [], other: [] };
      const replaced = replaceMode === 'REPLACE_ALL' ? [...siblings.same, ...siblings.other] : siblings.same;
      const replacedIds = replaced.map((b) => b.id);
      // Nạp nhầm file cũ sau file mới: không để giá cũ âm thầm thay giá đang dùng
      const newer = newerThan(replaced, effectiveFrom);
      if (newer.length > 0) throw new ConflictException(olderFileMessage(newer, effectiveFrom));

      // Bảng này hẹn ngày sau một bảng cùng dịch vụ cũng đang hẹn: gắn hết hạn cho bảng kia để tới ngày bảng này thay nó
      const earlierScheduled = scheduledInScope.filter((b) => b.effectiveFrom && b.effectiveFrom < effectiveFrom).map((b) => b.id);
      if (isScheduledFuture && earlierScheduled.length > 0) {
        const dayBefore = dayBeforeIso(effectiveFrom);
        const res = await tx.candidateBatch.updateMany({
          where: { id: { in: earlierScheduled }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: dayBefore } }] },
          data: { effectiveTo: dayBefore },
        });
        scheduledCutoverCount += res.count;
      }

      // Bảng cùng dịch vụ đã hẹn đúng ngày này: chưa dùng ngày nào, bảng hẹn sau thay luôn (không thì tới ngày hai bảng cùng dùng)
      const sameDayScheduled = scheduledInScope.filter((b) => b.effectiveFrom === effectiveFrom).map((b) => b.id);
      let sameDayReplacedCount = 0;
      if (sameDayScheduled.length > 0) {
        const res = await tx.candidateBatch.updateMany({
          where: { id: { in: sameDayScheduled }, batchStatus: 'SCHEDULED' },
          data: { batchStatus: 'SUPERSEDED', supersededByBatchId: id },
        });
        sameDayReplacedCount = res.count;
      }

      if (replacedIds.length > 0) {
        if (isScheduledFuture) {
          // Gắn hết hạn đúng ngày trước ngày hiệu lực: tới ngày, activateDueScheduled dựa vào dấu này để biết bảng nào bị thay
          const dayBefore = dayBeforeIso(effectiveFrom);

          const res = await tx.candidateBatch.updateMany({
            where: {
              id: { in: replacedIds },
              OR: [{ effectiveTo: null }, { effectiveTo: { gt: dayBefore } }],
            },
            data: { effectiveTo: dayBefore },
          });
          scheduledCutoverCount += res.count;
        } else {
          const res = await tx.candidateBatch.updateMany({
            where: {
              id: { in: replacedIds },
            },
            data: {
              batchStatus: 'SUPERSEDED',
              supersededByBatchId: id,
              effectiveTo: today,
            },
          });
          supersededCount = res.count;
        }
      }

      if (!isScheduledFuture && batch.receiptId) {
        // Thay cả đại lý: tắt mọi quy tắc cũ. Thay cùng dịch vụ: chỉ tắt quy tắc của các file bị thay.
        const oldReceipts = replaced.map((b) => b.receiptId).filter((r): r is string => Boolean(r) && r !== batch.receiptId);
        if (batch.receipt?.partnerId && (replaceMode === 'REPLACE_ALL' || oldReceipts.length > 0) && replaceMode !== 'KEEP_OLD') {
          await tx.surchargeRule.updateMany({
            where: {
              partnerId: batch.receipt.partnerId,
              ruleCategory: { in: REPLACED_RULE_CATEGORIES },
              ruleStatus: 'ACTIVE',
              receiptId: replaceMode === 'REPLACE_ALL' ? { not: batch.receiptId } : { in: oldReceipts },
            },
            data: {
              ruleStatus: 'SUPERSEDED',
              effectiveTo: today,
            },
          });
        }

        // Only promote verified APPROVED rules to ACTIVE — HOLD & NEED_REVIEW remain isolated
        await tx.surchargeRule.updateMany({
          where: {
            receiptId: batch.receiptId,
            ruleStatus: 'APPROVED',
          },
          data: {
            ruleStatus: 'ACTIVE',
            activatedBy: activator,
            activatedAt,
            effectiveFrom,
            effectiveTo,
          },
        });
      }

      let extraMsg = '';
      if (isScheduledFuture) {
        extraMsg = ` Ngày hiệu lực ở tương lai nên chưa dùng hôm nay; ${scheduledCutoverCount} bảng cũ được gắn ngày kết thúc trước ngày đó.`;
      } else if (supersededCount > 0) {
        extraMsg = ` Đã thay ${supersededCount} bảng cũ của ${batch.receipt.partnerName} (chuyển sang ${batchStatusLabel('SUPERSEDED')}).`;
      }
      if (sameDayReplacedCount > 0) {
        extraMsg += ` ${sameDayReplacedCount} bảng cùng dịch vụ đã hẹn dùng cùng ngày được thay bằng bảng này.`;
      }
      if (cutoff && effectiveTo === cutoff && nextStart) {
        const vi = (iso: string) => iso.split('-').reverse().join('/');
        extraMsg += ` Bảng này dùng tới ${vi(cutoff)} vì đã có bảng cùng dịch vụ hẹn dùng từ ${vi(nextStart)}.`;
      }

      return {
        status: targetStatus,
        batch_id: id,
        version_number: batch.versionNumber,
        effective_from: effectiveFrom,
        effective_to: effectiveTo,
        p0_version_id: p0VersionId,
        superseded_batches_count: supersededCount,
        activated_by: activator,
        activated_at: activatedAt,
        handoff_message: isScheduledFuture
          ? `Đã hẹn bản v${batch.versionNumber} tự dùng để báo giá từ ${effectiveFrom.split('-').reverse().join('/')}.${extraMsg}`
          : `Đã kích hoạt bản v${batch.versionNumber}: bảng giá đang dùng để báo giá.${extraMsg}`,
      };
    });
  }

  /**
   * Bảng đã hẹn ngày (SCHEDULED) tới ngày hiệu lực (giờ VN) thì đưa vào dùng.
   * Bảng bị thay là các bảng đang dùng của cùng đại lý mà lúc hẹn đã được gắn hết hạn đúng ngày trước ngày hiệu lực,
   * tức đúng lựa chọn thay bảng của người duyệt; lúc hẹn chọn giữ bảng cũ thì không bảng nào bị thay.
   * Bảng đã hết hạn trước khi tới lượt thì để nguyên, thông báo nhắc Ops xem lại.
   */
  public async activateDueScheduled(now: Date = new Date()) {
    const today = vnToday(now);
    const due = await this.prisma.candidateBatch.findMany({
      where: { batchStatus: 'SCHEDULED', effectiveFrom: { not: null, lte: today } },
      select: { id: true },
      orderBy: { effectiveFrom: 'asc' },
    });
    const activated: Array<{ batch_id: string; partner_name: string; effective_from: string; superseded_batches_count: number }> = [];
    for (const { id } of due) {
      const done = await this.prisma.$transaction(async (tx) => {
        const batch = await tx.candidateBatch.findUnique({ where: { id }, include: { receipt: true } });
        if (!batch?.effectiveFrom || batch.batchStatus !== 'SCHEDULED' || batch.effectiveFrom > today) return null;
        if (batch.effectiveTo && batch.effectiveTo < today) return null;

        // Nhận việc trước: hai lần chạy chồng nhau thì chỉ một lần đổi được trạng thái
        const claimed = await tx.candidateBatch.updateMany({
          where: { id, batchStatus: 'SCHEDULED' },
          data: { batchStatus: 'ACTIVE', p0HandoffId: `P0-VER-${now.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}` },
        });
        if (claimed.count === 0) return null;

        const partnerId = batch.receipt?.partnerId;
        const replaced = partnerId
          ? await tx.candidateBatch.findMany({
              where: { id: { not: id }, batchStatus: 'ACTIVE', effectiveTo: dayBeforeIso(batch.effectiveFrom), receipt: { partnerId } },
              select: { id: true, receiptId: true },
            })
          : [];
        if (replaced.length > 0) {
          await tx.candidateBatch.updateMany({
            where: { id: { in: replaced.map((b) => b.id) } },
            data: { batchStatus: 'SUPERSEDED', supersededByBatchId: id },
          });
          const oldReceipts = replaced.map((b) => b.receiptId).filter((r) => r && r !== batch.receiptId);
          if (oldReceipts.length > 0) {
            await tx.surchargeRule.updateMany({
              where: { partnerId, ruleCategory: { in: REPLACED_RULE_CATEGORIES }, ruleStatus: 'ACTIVE', receiptId: { in: oldReceipts } },
              data: { ruleStatus: 'SUPERSEDED', effectiveTo: dayBeforeIso(batch.effectiveFrom) },
            });
          }
        }
        // Chỉ quy tắc đã duyệt mới lên dùng, giống lúc kích hoạt bằng tay
        await tx.surchargeRule.updateMany({
          where: { receiptId: batch.receiptId, ruleStatus: 'APPROVED' },
          data: {
            ruleStatus: 'ACTIVE',
            activatedBy: `Tự áp dụng khi tới ngày (người duyệt: ${batch.reviewedBy || 'chưa ghi tên'})`,
            activatedAt: stamp(now),
            effectiveFrom: batch.effectiveFrom,
            effectiveTo: batch.effectiveTo,
          },
        });
        return {
          batch_id: id,
          partner_name: batch.receipt?.partnerName || batch.batchCode,
          effective_from: batch.effectiveFrom,
          superseded_batches_count: replaced.length,
        };
      });
      if (done) activated.push(done);
    }
    return activated;
  }

  /**
   * Reject an invalid/junk batch in PENDING_REVIEW state.
   */
  public async rejectBatch(id: string, reviewerName?: string) {
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.candidateBatch.findUnique({ where: { id } });
      if (!batch) {
        throw new NotFoundException('Không tìm thấy đợt bóc tách!');
      }

      if (!['PENDING_REVIEW', 'AI_UNAVAILABLE'].includes(batch.batchStatus || '')) {
        throw new ConflictException(
          `Đợt bóc tách đang ở trạng thái ${batchStatusLabel(batch.batchStatus)}, không thể từ chối.`,
        );
      }

      const reviewedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const reviewer = reviewerName || 'Chưa ghi tên';

      const claimed = await tx.candidateBatch.updateMany({
        where: { id, batchStatus: batch.batchStatus },
        data: {
          batchStatus: 'REJECTED',
          reviewedBy: reviewer,
          reviewedAt,
        },
      });
      if (claimed.count === 0) throw new ConflictException(RACE_MESSAGE);

      return {
        status: 'REJECTED',
        batch_id: id,
        reviewed_by: reviewer,
        reviewed_at: reviewedAt,
        message: 'Đã từ chối bảng giá này; bảng không được dùng để báo giá.',
      };
    });
  }

  public async getItemEditLogs(itemId: string) {
    return this.prisma.candidateEditLog.findMany({
      where: { itemId },
      orderBy: { editedAt: 'desc' },
    });
  }

  /** Đánh dấu "đã kiểm, đúng rồi" (done) hoặc hoàn tác. Chỉ trên bản đang mở, chỉ với cảnh báo có thật của bản đó. */
  public async setFindingReviews(batchId: string, keys: string[], done: boolean, reviewer?: string) {
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.candidateBatch.findUnique({ where: { id: batchId } });
      if (!batch) throw new NotFoundException('Không tìm thấy đợt bóc tách!');
      if (batch.batchStatus !== 'PENDING_REVIEW') {
        throw new ConflictException('Bảng giá này đã khóa. Hãy "Tạo bản chỉnh sửa" rồi đánh dấu trên bản đó.');
      }
      const known = new Set(
        [...(decodeParserMeta(batch.parserVersion).validatorFindings ?? []), ...(await loadPriceChanges(tx, batchId))].map(findingKey),
      );
      const unique = Array.from(new Set(keys));
      if (unique.some((key) => !known.has(key))) {
        throw new BadRequestException('Có cảnh báo không thuộc bảng giá này. Hãy tải lại trang.');
      }
      await tx.findingReview.deleteMany({ where: { batchId, findingKey: { in: unique } } });
      if (done) {
        const reviewedAt = new Date().toISOString();
        await tx.findingReview.createMany({
          data: unique.map((key) => ({
            id: uuidv4(),
            batchId,
            findingKey: key,
            reviewedBy: reviewer || 'Chưa ghi tên',
            reviewedAt,
          })),
        });
      }
      await this.applyPriceDropReviews(tx, batchId, unique, done);
      return { updated: unique.length, done };
    });
  }

  /** Xác nhận ô "nặng hơn mà rẻ hơn" đúng như file: báo giá dùng giá file thay vì giá sàn; bỏ xác nhận thì quay lại giá sàn. */
  private async applyPriceDropReviews(tx: Prisma.TransactionClient, batchId: string, keys: string[], accept: boolean) {
    const cells = keys.flatMap((key) => {
      try {
        const [code, sheetName, cellAddress] = JSON.parse(key) as string[];
        return code === 'PRICE_DROP' && cellAddress ? [{ sourceSheetName: sheetName, sourceCellAddress: cellAddress }] : [];
      } catch {
        return [];
      }
    });
    if (cells.length === 0) return;
    const items = await tx.candidateItem.findMany({
      where: { batchId, OR: cells },
      select: { id: true, footnoteText: true, ruleViolationReasons: true },
    });
    for (const item of items) {
      const footnoteText = markFilePrice(item.footnoteText, accept);
      if (footnoteText === item.footnoteText) continue;
      const reasons = floorReasons(parseViolationReasons(item.ruleViolationReasons), footnoteText);
      await tx.candidateItem.update({
        where: { id: item.id },
        data: { footnoteText, ruleViolationReasons: reasons.length ? JSON.stringify(reasons) : null },
      });
    }
  }

  /** Mã gốc của bảng: bỏ đuôi "-REV<n>-<6 ký tự>" của bản sửa; mã đại lý có chữ REV (BAT-REVO-…) vẫn giữ nguyên */
  private revisionBase(batchCode: string) {
    return batchCode.replace(/-REV\d+-[A-Z0-9]{6}$/, '');
  }

  /**
   * Bản sửa chưa duyệt của cùng bảng gốc (mã "<gốc>-REV<n>-<6 ký tự>", cùng đại lý, cùng file), kể cả chính bản
   * đang nhân bản: có rồi thì không tạo bản song song, hai bản nháp của một bảng mà duyệt sau đè duyệt trước (F274).
   * Bản nháp: Chờ duyệt và AI chưa đọc được (cả hai từ chối được). Không tính INGESTING: lần đọc lại bị đứt để bảng
   * kẹt ở đó mà không từ chối được, tính vào thì bảng không bao giờ tạo được bản sửa nữa (ghi chú cho chủ N40).
   * Bản nạp mới cùng tên file không tính.
   */
  private async pendingRevision(db: Prisma.TransactionClient, batchCode: string, partnerId: string, sourceFilename: string) {
    const base = this.revisionBase(batchCode);
    const shape = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-REV\\d+-[A-Z0-9]{6}$`);
    const rows = await db.candidateBatch.findMany({
      where: {
        batchStatus: { in: ['PENDING_REVIEW', 'AI_UNAVAILABLE'] },
        batchCode: { startsWith: `${base}-REV` },
        receipt: { partnerId, sourceFilename },
      },
      select: { id: true, batchCode: true, versionNumber: true },
      orderBy: { versionNumber: 'desc' },
    });
    return rows.find((r) => shape.test(r.batchCode)) ?? null;
  }

  private revisionConflict(pending: { id: string; versionNumber: number | null }, sourceId: string) {
    const v = pending.versionNumber ?? '?';
    return new ConflictException(
      pending.id === sourceId
        ? `Bản v${v} chưa duyệt: làm tiếp trên bản này (sửa, đọc lại hoặc từ chối), không cần tạo bản mới.`
        : `Bảng này đã có bản v${v} đang sửa, chưa duyệt. Mở bản đó để sửa tiếp, hoặc từ chối bản đó rồi mới tạo bản mới.`,
    );
  }

  /**
   * Clone an existing batch (e.g., APPROVED or SUPERSEDED) into a new PENDING_REVIEW revision
   * so Ops can fill missing PPXD % or fix rows without re-uploading the Excel file.
   */
  public async cloneRevision(id: string) {
    // Đọc bản gốc ngoài giao dịch: giao dịch Prisma trên SQLite giữ khoá ghi ngay từ đầu, kể cả khi chỉ đọc
    const source = await this.prisma.candidateBatch.findUnique({
      where: { id },
      include: {
        receipt: { include: { artifacts: true, countryZones: true } },
        items: { orderBy: { rowSequence: 'asc' } },
      },
    });
    if (!source || !source.receipt) {
      throw new NotFoundException('Không tìm thấy đợt bóc tách nguồn!');
    }
    const receipt = source.receipt;
    const pending = await this.pendingRevision(this.prisma, source.batchCode, receipt.partnerId, receipt.sourceFilename);
    if (pending) throw this.revisionConflict(pending, id);
    const [surcharges, reviews, questions] = await Promise.all([
      this.prisma.surchargeRule.findMany({ where: { receiptId: receipt.id } }),
      this.prisma.findingReview.findMany({ where: { batchId: id } }),
      this.prisma.clarificationQuestion.findMany({ where: { batchId: id } }),
    ]);

    const newBatchId = uuidv4();
    const newReceiptId = uuidv4();
    const suffix = uuidv4().slice(0, 6).toUpperCase();
    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const ruleIdMap = new Map(surcharges.map((s) => [s.id, uuidv4()]));

    // Phiếu nhận tạm để gắn dòng chép. Chưa có bảng nên không hiện ở đâu; số bản chốt ở giao dịch cuối.
    await this.prisma.sourceReceipt.create({
      data: {
        id: newReceiptId,
        receiptCode: `${receipt.receiptCode}-REV-${suffix}`,
        partnerId: receipt.partnerId,
        partnerName: receipt.partnerName,
        channel: receipt.channel,
        receivedAt: nowIso,
        senderIdentity: receipt.senderIdentity,
        sourceFilename: receipt.sourceFilename,
        fileSha256: `${receipt.fileSha256}-rev-${suffix}`,
        fileSizeBytes: receipt.fileSizeBytes,
        intakeStatus: receipt.intakeStatus,
        notes: `Đang nhân bản từ ${source.batchCode} (chưa xong)`,
        createdAt: nowIso,
      },
    });

    try {
      await this.copySheetRows(receipt.id, newReceiptId);
      await this.copySurcharges(surcharges, ruleIdMap, newReceiptId, nowIso);

      // Giao dịch cuối: bảng mới chỉ hiện ra khi mọi dòng đã chép đủ
      return await this.prisma.$transaction(async (tx) => {
        const agg = await tx.candidateBatch.aggregate({
          where: {
            receipt: {
              partnerId: receipt.partnerId,
              sourceFilename: receipt.sourceFilename,
            },
          },
          _max: { versionNumber: true },
        });
        const nextVersion = Math.max(agg._max.versionNumber ?? 1, source.versionNumber ?? 1) + 1;
        const newBatchCode = `${this.revisionBase(source.batchCode)}-REV${nextVersion}-${suffix}`;
        // Hai người bấm cùng lúc: người sau thấy bản người trước vừa tạo thì dừng (phần đã chép được dọn ở catch)
        const raced = await this.pendingRevision(tx, source.batchCode, receipt.partnerId, receipt.sourceFilename);
        if (raced) throw this.revisionConflict(raced, id);

        await tx.sourceReceipt.update({
          where: { id: newReceiptId },
          data: {
            receiptCode: `${receipt.receiptCode}-REV${nextVersion}-${suffix}`,
            fileSha256: `${receipt.fileSha256}-rev${nextVersion}-${suffix}`,
            notes: `Nhân bản từ ${source.batchCode} (v${nextVersion})`,
          },
        });

        if (receipt.artifacts.length > 0) {
          await tx.rawArtifact.createMany({
            data: receipt.artifacts.map((art) => ({
              id: uuidv4(),
              receiptId: newReceiptId,
              storageUri: art.storageUri,
              mimeType: art.mimeType,
              totalSheets: art.totalSheets,
              sheetCatalogJson: art.sheetCatalogJson,
              isImmutable: art.isImmutable,
              createdAt: nowIso,
            })),
          });
        }

        if (receipt.countryZones.length > 0) {
          await tx.countryZoneMapping.createMany({
            data: receipt.countryZones.map((cz) => ({
              id: uuidv4(),
              receiptId: newReceiptId,
              partnerId: cz.partnerId,
              carrierCode: cz.carrierCode,
              serviceName: cz.serviceName,
              countryName: cz.countryName,
              countryCode: cz.countryCode,
              zoneCode: cz.zoneCode,
              sourceSheetName: cz.sourceSheetName,
              sourceRowIndex: cz.sourceRowIndex,
              createdAt: nowIso,
            })),
          });
        }

        await tx.candidateBatch.create({
          data: {
            id: newBatchId,
            receiptId: newReceiptId,
            batchCode: newBatchCode,
            versionNumber: nextVersion,
            parserVersion: source.parserVersion,
            totalRowsExtracted: source.totalRowsExtracted,
            validRowsCount: source.validRowsCount,
            warningRowsCount: source.warningRowsCount,
            errorRowsCount: source.errorRowsCount,
            batchStatus: 'PENDING_REVIEW',
            effectiveFrom: source.effectiveFrom,
            effectiveTo: source.effectiveTo,
            createdAt: nowIso,
          },
        });

        if (reviews.length > 0) {
          await tx.findingReview.createMany({
            data: reviews.map((r) => ({ ...r, id: uuidv4(), batchId: newBatchId })),
          });
        }

        if (questions.length > 0) {
          await tx.clarificationQuestion.createMany({
            data: questions.map((q) => {
              const newRuleId = q.relatedRuleId ? ruleIdMap.get(q.relatedRuleId) : undefined;
              return {
                ...q,
                id: uuidv4(),
                batchId: newBatchId,
                relatedRuleId: newRuleId ?? null,
                questionKey:
                  q.relatedRuleId && newRuleId ? q.questionKey.split(q.relatedRuleId).join(newRuleId) : q.questionKey,
              };
            }),
          });
        }

        if (source.items.length > 0) {
          await tx.candidateItem.createMany({
            data: source.items.map((it) => ({
              id: uuidv4(),
              batchId: newBatchId,
              rowSequence: it.rowSequence,
              partnerId: it.partnerId,
              carrierCode: it.carrierCode,
              serviceCode: it.serviceCode,
              serviceName: it.serviceName,
              serviceType: it.serviceType,
              regionCode: it.regionCode,
              destZone: it.destZone,
              weightFrom: it.weightFrom,
              weightTo: it.weightTo,
              weightStep: it.weightStep,
              minBillableWeight: it.minBillableWeight,
              rateUnit: it.rateUnit,
              currency: it.currency,
              baseRate: it.baseRate,
              fuelStatus: it.fuelStatus,
              fuelRatePercent: it.fuelRatePercent,
              vatStatus: it.vatStatus,
              vatRatePercent: it.vatRatePercent,
              dimDivisor: it.dimDivisor,
              baselineAllinRate: it.baselineAllinRate,
              sourceSheetIndex: it.sourceSheetIndex,
              sourceSheetName: it.sourceSheetName,
              sourceCellAddress: it.sourceCellAddress,
              sourceRowIndex: it.sourceRowIndex,
              sourceColIndex: it.sourceColIndex,
              rawTextValue: it.rawTextValue,
              footnoteText: it.footnoteText,
              ruleCheckStatus: it.ruleCheckStatus,
              ruleViolationReasons: it.ruleViolationReasons,
              createdAt: nowIso,
              provenanceType: it.provenanceType,
              sourceBoundingBox: it.sourceBoundingBox,
            })),
          });
        }

        return {
          id: newBatchId,
          batch_code: newBatchCode,
          version_number: nextVersion,
          total_rows: source.items.length,
          message: `Đã tạo Bản v${nextVersion} (Chờ duyệt) với ${source.items.length} dòng để chỉnh sửa.`,
        };
      }, { timeout: 30000 });
    } catch (err) {
      await this.discardClone(newReceiptId);
      throw err;
    }
  }

  /** Dòng sheet (để xem ô gốc) chép bằng lệnh chép trong DB, mỗi đợt CLONE_SHEET_SLICE dòng theo rowid */
  private async copySheetRows(fromReceiptId: string, toReceiptId: string) {
    let last = 0;
    for (;;) {
      const [edge] = await this.prisma.$queryRaw<Array<{ hi: number | bigint | null }>>`SELECT MAX(rowid) AS hi FROM (SELECT rowid FROM sheet_rows WHERE receipt_id = ${fromReceiptId} AND rowid > ${last} ORDER BY rowid LIMIT ${CLONE_SHEET_SLICE})`;
      if (edge?.hi == null) return;
      const hi = Number(edge.hi);
      await this.prisma.$executeRaw`INSERT INTO sheet_rows (receipt_id, sheet_name, row_index, cells_json, country, low_code, high_code)
        SELECT ${toReceiptId}, sheet_name, row_index, cells_json, country, low_code, high_code FROM sheet_rows
        WHERE receipt_id = ${fromReceiptId} AND rowid > ${last} AND rowid <= ${hi} ORDER BY rowid`;
      last = hi;
      await yieldWriteLock();
    }
  }

  /** Phụ phí chép từng đợt; khoản đang giữ / chưa kiểm không thành khoản tự duyệt (carriedRuleStatus) */
  private async copySurcharges(
    surcharges: Prisma.SurchargeRuleGetPayload<object>[],
    ruleIdMap: Map<string, string>,
    toReceiptId: string,
    createdAt: string,
  ) {
    const rows = surcharges.map((s) => ({
      id: ruleIdMap.get(s.id)!,
      receiptId: toReceiptId,
      partnerId: s.partnerId,
      accountCode: s.accountCode,
      serviceCode: s.serviceCode,
      ruleCategory: s.ruleCategory,
      chargeScope: s.chargeScope,
      targetRegion: s.targetRegion,
      commodityCode: s.commodityCode,
      commodityNameVi: s.commodityNameVi,
      surchargeAmount: s.surchargeAmount,
      surchargeUnit: s.surchargeUnit,
      currency: s.currency || 'VND',
      minSurchargeAmount: s.minSurchargeAmount,
      tiersJson: s.tiersJson ?? null,
      ruleStatus: carriedRuleStatus(s),
      verifiedBy: ['HOLD', 'APPROVED'].includes(carriedRuleStatus(s)) ? s.verifiedBy : null,
      verifiedAt: ['HOLD', 'APPROVED'].includes(carriedRuleStatus(s)) ? s.verifiedAt : null,
      combinationMode: s.combinationMode,
      effectiveFrom: s.effectiveFrom,
      effectiveTo: s.effectiveTo,
      confirmationChannel: s.confirmationChannel,
      confirmationRef: s.confirmationRef,
      evidenceNotes: s.evidenceNotes,
      zipcodePattern: s.zipcodePattern,
      zoneType: s.zoneType,
      sourceSheetName: s.sourceSheetName,
      sourceRowIndex: s.sourceRowIndex,
      notes: s.notes,
      createdAt,
    }));
    for (let i = 0; i < rows.length; i += CLONE_SLICE_ROWS) {
      const slice = rows.slice(i, i + CLONE_SLICE_ROWS);
      await this.prisma.$transaction(async (tx) => {
        for (let j = 0; j < slice.length; j += CLONE_WRITE_CHUNK) {
          await tx.surchargeRule.createMany({ data: slice.slice(j, j + CLONE_WRITE_CHUNK) });
        }
      }, { timeout: 60000, maxWait: 10000 });
      await yieldWriteLock();
    }
  }

  /** Lỗi giữa lúc chép: xoá phần đã chép (từng đợt) và phiếu nhận tạm, không để lại dòng mồ côi */
  private async discardClone(receiptId: string) {
    try {
      while ((await this.prisma.$executeRaw`DELETE FROM sheet_rows WHERE rowid IN (SELECT rowid FROM sheet_rows WHERE receipt_id = ${receiptId} LIMIT ${CLONE_SHEET_SLICE})`) > 0) {
        await yieldWriteLock();
      }
      while ((await this.prisma.$executeRaw`DELETE FROM surcharge_rules WHERE rowid IN (SELECT rowid FROM surcharge_rules WHERE receipt_id = ${receiptId} LIMIT ${CLONE_SLICE_ROWS})`) > 0) {
        await yieldWriteLock();
      }
      await this.prisma.sourceReceipt.deleteMany({ where: { id: receiptId } });
    } catch (cleanupError) {
      this.logger.error(`Không dọn được bản chỉnh sửa chép dở (phiếu nhận ${receiptId}): ${(cleanupError as Error).message}`);
    }
  }

  /**
   * Duyệt hoặc giữ nhiều khoản một lần. Khoản không đủ điều kiện duyệt (chưa có công thức,
   * không có số tiền) được bỏ qua và trả về kèm lý do, không bao giờ duyệt lặng lẽ.
   */
  public async bulkReviewSurchargeRules(
    batchId: string,
    ruleIds: string[],
    ruleStatus: 'APPROVED' | 'HOLD',
    reviewerName?: string,
  ) {
    const reviewer = reviewerName?.trim() || 'Chưa ghi tên';
    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const ids = [...new Set(ruleIds)];

    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.candidateBatch.findUnique({ where: { id: batchId } });
      if (!batch) {
        throw new NotFoundException('Không tìm thấy đợt bảng giá này.');
      }
      const locked = batch.batchStatus !== 'PENDING_REVIEW';
      if (locked && !LATE_REVIEW_STATUSES.includes(batch.batchStatus || '')) {
        throw new ConflictException(LOCKED_MESSAGE);
      }
      const rules = await tx.surchargeRule.findMany({
        where: { id: { in: ids }, receiptId: batch.receiptId },
      });
      if (rules.length !== ids.length) {
        throw new BadRequestException('Danh sách có khoản không thuộc bảng giá này. Hãy tải lại trang.');
      }

      const skipped: Array<{ id: string; name: string; reason: string }> = [];
      const accepted: string[] = [];
      for (const rule of rules) {
        let reason = '';
        if (locked && !canReviewAfterLock(rule)) reason = 'bảng đã chốt, muốn đổi hãy tạo bản chỉnh sửa';
        // Như khi giữ từng khoản: phí ảnh đang cộng mọi lô mà giữ lại thì khóa báo giá cả bảng
        else if (ruleStatus === 'HOLD' && rule.ruleCategory === 'MANDATORY_FEE' && rule.commodityCode?.startsWith('IMG_')) {
          reason = 'phí này đang cộng cho mọi lô, giữ lại sẽ khóa báo giá cả bảng: mở khoản này, bỏ tích "Cộng cho mọi lô của bảng này" rồi bấm Giữ lại';
        } else if (ruleStatus === 'APPROVED') {
          if (rule.ruleCategory === 'UNSUPPORTED_RULE') reason = 'chưa có công thức tự tính';
          else if (!(rule.surchargeAmount > 0) && !hasPricedTiers(rule.tiersJson)) reason = 'không có số tiền';
        }
        if (reason) skipped.push({ id: rule.id, name: rule.commodityNameVi || rule.commodityCode || 'Quy tắc', reason });
        else accepted.push(rule.id);
      }
      if (locked && accepted.length === 0 && rules.every((r) => !canReviewAfterLock(r))) {
        throw new ConflictException(LOCKED_MESSAGE);
      }
      if (accepted.length > 0) {
        await tx.surchargeRule.updateMany({
          where: { id: { in: accepted } },
          data: {
            ...(locked ? lateReviewData(batch, ruleStatus, reviewer, nowIso) : { ruleStatus }),
            verifiedBy: reviewer,
            verifiedAt: nowIso,
          },
        });
      }
      return { status: 'UPDATED', updated: accepted.length, skipped };
    });
  }

  /**
   * Allow Ops/Pricing to explicitly review (APPROVE / HOLD / NEED_REVIEW) or update amount/note
   * on extracted SurchargeRules (MANDATORY_FEE, CONDITION_NOTE, UNSUPPORTED_RULE, AI-extracted) inside M01.
   */
  public async reviewSurchargeRule(ruleId: string, dto: ReviewSurchargeRuleInput) {
    // Giữ quyền ghi ngay từ đầu (SQLite chỉ một người ghi): Chốt duyệt không chen được giữa lúc
    // kiểm trạng thái bảng và lúc ghi khoản; nó chạy xong trước, hoặc chờ việc này xong mới chạy.
    return this.prisma.$transaction(async (tx) => {
      const held = await tx.surchargeRule.updateMany({ where: { id: ruleId }, data: { version: { increment: 0 } } });
      if (held.count === 0) {
        throw new NotFoundException('Không tìm thấy quy tắc phụ phí / điều kiện này.');
      }
      return this.applySurchargeReview(tx, ruleId, dto);
    });
  }

  private async applySurchargeReview(tx: Prisma.TransactionClient, ruleId: string, dto: ReviewSurchargeRuleInput) {
    const rule = await tx.surchargeRule.findUnique({ where: { id: ruleId } });
    if (!rule) {
      throw new NotFoundException('Không tìm thấy quy tắc phụ phí / điều kiện này.');
    }

    if (rule.ruleCategory === 'UNSUPPORTED_RULE' && dto.rule_status === 'APPROVED') {
      throw new ConflictException(
        'Quy tắc đang gắn UNSUPPORTED_RULE chưa có công thức tự động, không thể đánh dấu APPROVED áp dụng thẳng (chỉ giữ NEED_REVIEW hoặc HOLD theo Q06).',
      );
    }

    // Bảng đã chốt thì khóa: sửa ở đây sẽ không bao giờ lên ACTIVE
    const batches = rule.receiptId
      ? await tx.candidateBatch.findMany({
          where: { receiptId: rule.receiptId },
          select: { batchStatus: true, effectiveFrom: true, effectiveTo: true },
        })
      : [];
    const locked = batches.length > 0 && !batches.some((b) => b.batchStatus === 'PENDING_REVIEW');
    const lockedBatch = locked ? batches.find((b) => LATE_REVIEW_STATUSES.includes(b.batchStatus || '')) : undefined;
    if (locked && (!lockedBatch || !canReviewAfterLock(rule) || !['APPROVED', 'HOLD'].includes(dto.rule_status))) {
      throw new ConflictException(LOCKED_MESSAGE);
    }

    // Phí đọc từ ảnh/PDF chỉ là loại hàng để chọn; người duyệt đổi được thành phí cộng mọi lô của bảng (N64)
    const chargesAll = rule.ruleCategory === 'MANDATORY_FEE';
    const switchToAll = dto.charge_for === 'ALL_SHIPMENTS' && !chargesAll;
    const switchCharge = switchToAll || (dto.charge_for === 'WHEN_SELECTED' && chargesAll);
    if (switchCharge) {
      if (!rule.commodityCode?.startsWith('IMG_') || !['COMMODITY', 'MANDATORY_FEE'].includes(rule.ruleCategory)) {
        throw new BadRequestException('Chỉ phí đọc từ ảnh/PDF mới đổi được cách cộng ở đây.');
      }
      if (locked) {
        throw new ConflictException(
          'Bảng đã chốt duyệt: không đổi được cách cộng của phí này. Muốn đổi, tạo bản chỉnh sửa của bảng.',
        );
      }
      // Phí bắt buộc chưa duyệt khóa báo giá cả bảng: chỉ đổi khi bấm Duyệt
      if (switchToAll && dto.rule_status !== 'APPROVED') {
        throw new BadRequestException('Chọn "Cộng cho mọi lô của bảng này" thì bấm Duyệt, không bấm Giữ lại.');
      }
    }
    // Phí ảnh đang (hoặc sắp) cộng mọi lô: giữ lại thì khóa báo giá cả bảng; theo món hay theo nấc thì phí bắt buộc không tính được
    const endsAll = rule.commodityCode?.startsWith('IMG_') && (switchToAll || (chargesAll && dto.charge_for !== 'WHEN_SELECTED'));
    if (endsAll) {
      if (dto.rule_status !== 'APPROVED') {
        throw new BadRequestException(
          'Phí này đang cộng cho mọi lô của bảng: giữ lại sẽ khóa báo giá cả bảng. Bỏ tích "Cộng cho mọi lô của bảng này" rồi bấm Giữ lại.',
        );
      }
      if ((dto.surcharge_unit || rule.surchargeUnit) === 'PER_ITEM' || pricedBeyondAmount(rule.tiersJson)) {
        throw new BadRequestException(
          'Phí tính theo món / chai / cái hoặc theo nấc không cộng cho mọi lô được (báo giá không có ô số món cho phí này). Bỏ tích "Cộng cho mọi lô của bảng này".',
        );
      }
    }

    let surchargeAmount = dto.surcharge_amount;
    let tiersJson: string | undefined;
    if (dto.tier_amounts) {
      try {
        const applied = applyTierAmounts(rule.tiersJson, dto.tier_amounts);
        tiersJson = applied.tiersJson;
        if (applied.representativeAmount !== null && hasPricedTiers(rule.tiersJson)) {
          surchargeAmount = applied.representativeAmount;
        }
      } catch (error) {
        throw new BadRequestException(error instanceof Error ? error.message : 'Dữ liệu bậc không hợp lệ.');
      }
    } else if (surchargeAmount !== undefined && hasPricedTiers(rule.tiersJson)) {
      throw new BadRequestException(
        'Phụ phí này tính theo nhiều bậc/khoảng giá: sửa một số đơn không có tác dụng. Hãy sửa số của từng bậc.',
      );
    }

    const changes = [
      surchargeAmount !== undefined && surchargeAmount !== rule.surchargeAmount
        ? `số ${rule.surchargeAmount} → ${surchargeAmount}`
        : null,
      dto.surcharge_unit && dto.surcharge_unit !== rule.surchargeUnit
        ? `đơn vị ${rule.surchargeUnit} → ${dto.surcharge_unit}`
        : null,
      dto.currency && dto.currency !== rule.currency ? `tiền tệ ${rule.currency} → ${dto.currency}` : null,
      dto.min_surcharge_amount !== undefined && dto.min_surcharge_amount !== rule.minSurchargeAmount
        ? `tối thiểu ${rule.minSurchargeAmount ?? 'trống'} → ${dto.min_surcharge_amount}`
        : null,
      tiersJson ? 'sửa số theo bậc' : null,
      switchCharge ? (switchToAll ? 'cộng cho mọi lô của bảng' : 'chỉ cộng khi chọn như loại hàng') : null,
    ].filter(Boolean);

    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const reviewer = dto.reviewer_name?.trim() || 'Chưa ghi tên';

    const updated = await tx.surchargeRule.update({
      where: { id: ruleId },
      data: {
        ...(lockedBatch
          ? lateReviewData(lockedBatch, dto.rule_status as 'APPROVED' | 'HOLD', reviewer, nowIso)
          : { ruleStatus: dto.rule_status }),
        ...(surchargeAmount !== undefined ? { surchargeAmount } : {}),
        ...(dto.surcharge_unit ? { surchargeUnit: dto.surcharge_unit } : {}),
        ...(dto.currency ? { currency: dto.currency } : {}),
        ...(dto.min_surcharge_amount !== undefined ? { minSurchargeAmount: dto.min_surcharge_amount } : {}),
        ...(tiersJson ? { tiersJson } : {}),
        ...(switchCharge
          ? switchToAll
            ? { ruleCategory: 'MANDATORY_FEE', chargeScope: 'MANDATORY_BASELINE' }
            : { ruleCategory: 'COMMODITY', chargeScope: 'SHIPMENT_CONDITIONAL' }
          : {}),
        ...(changes.length > 0
          ? { evidenceNotes: `${rule.evidenceNotes || ''} [${reviewer} ${nowIso}: ${changes.join('; ')}]`.trim() }
          : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        verifiedBy: reviewer,
        verifiedAt: nowIso,
      },
    });

    return {
      status: 'UPDATED',
      id: updated.id,
      rule_status: updated.ruleStatus,
      surcharge_amount: updated.surchargeAmount,
      verified_by: reviewer,
      verified_at: nowIso,
      message: `Đã cập nhật trạng thái quy tắc "${updated.commodityNameVi || updated.commodityCode}" sang ${updated.ruleStatus}.${
        switchCharge
          ? switchToAll
            ? ' Từ nay phí này cộng vào mọi lô tính theo bảng này.'
            : ' Từ nay phí này chỉ cộng khi chọn ở "Loại hàng & phụ thu".'
          : ''
      }`,
    };
  }
}
