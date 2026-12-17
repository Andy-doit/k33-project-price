import type { Prisma } from '@prisma/client';
import { findingKey, findingQuestionKey, mustConfirm } from '@domain/finding-key';
import { OPTIONAL_RULE_FILTERS, UNREVIEWED_RULE_FILTERS } from '@domain/rule-review';
import { heldTaxSheets } from '@domain/fuel-hold';
import { decodeParserMeta } from '@modules/intake/intake.service';
import { loadPriceChanges } from './price-change';

/**
 * Những việc còn chặn duyệt một bảng giá. Duyệt và màn "còn mấy việc" dùng chung danh sách này,
 * nên màn hình không bao giờ báo "sẵn sàng" trong khi máy chủ vẫn từ chối duyệt.
 * Thứ tự là thứ tự kiểm khi duyệt: việc đầu tiên là lỗi duyệt sẽ báo.
 */
export type BlockerCode =
  | 'NO_ROWS'
  | 'ERROR_ROWS'
  | 'REMOTE_ZIPS'
  | 'SURCHARGE_RULES'
  | 'OPEN_QUESTIONS'
  | 'UNVERIFIED_TAX'
  | 'UNCONFIRMED_FINDINGS';

export interface ApprovalBlocker {
  code: BlockerCode;
  count: number;
  message: string;
}

type Db = Pick<
  Prisma.TransactionClient,
  'candidateBatch' | 'candidateItem' | 'clarificationQuestion' | 'surchargeRule' | 'findingReview'
>;

export async function listApprovalBlockers(
  db: Db,
  batch: { id: string; receiptId: string | null; totalRowsExtracted: number | null; parserVersion: string | null },
): Promise<ApprovalBlocker[]> {
  const id = batch.id;
  const blockers: ApprovalBlocker[] = [];

  if ((batch.totalRowsExtracted || 0) === 0) {
    blockers.push({ code: 'NO_ROWS', count: 0, message: 'Đợt bóc tách chưa có dòng cước nào để chốt duyệt.' });
    return blockers;
  }

  const errorCount = await db.candidateItem.count({ where: { batchId: id, ruleCheckStatus: 'ERROR' } });
  if (errorCount > 0) {
    blockers.push({
      code: 'ERROR_ROWS',
      count: errorCount,
      message: `Còn ${errorCount} dòng cước ở trạng thái ERROR. Vui lòng sửa trước khi chốt duyệt dữ liệu.`,
    });
  }

  const countUnreviewed = (ruleCategory: { equals?: string; not?: string }) =>
    batch.receiptId
      ? db.surchargeRule.count({
          where: {
            receiptId: batch.receiptId,
            ruleCategory,
            OR: UNREVIEWED_RULE_FILTERS,
            NOT: { OR: OPTIONAL_RULE_FILTERS },
          },
        })
      : Promise.resolve(0);
  const unreviewedZips = await countUnreviewed({ equals: 'REMOTE_ZIPCODE' });
  if (unreviewedZips > 0) {
    blockers.push({
      code: 'REMOTE_ZIPS',
      count: unreviewedZips,
      message: `Còn ${unreviewedZips} mã vùng xa chưa ai duyệt mức thu. Trả lời câu hỏi "Vùng xa" trong danh sách việc (duyệt cả nhóm hoặc HOLD) rồi chốt.`,
    });
  }
  const unreviewedRules = await countUnreviewed({ not: 'REMOTE_ZIPCODE' });
  if (unreviewedRules > 0) {
    blockers.push({
      code: 'SURCHARGE_RULES',
      count: unreviewedRules,
      message: `Còn ${unreviewedRules} phụ phí/quy tắc cần kiểm. Mỗi khoản phải được "Duyệt" hoặc "HOLD" trước khi chốt duyệt.`,
    });
  }

  const openBlockers = await db.clarificationQuestion.count({
    where: { batchId: id, severity: 'BLOCKER', status: 'OPEN' },
  });
  if (openBlockers > 0) {
    blockers.push({
      code: 'OPEN_QUESTIONS',
      count: openBlockers,
      message: `Còn ${openBlockers} câu hỏi bắt buộc chưa trả lời. Vui lòng trả lời trước khi chốt duyệt.`,
    });
  }

  const taxQuestions = await db.clarificationQuestion.findMany({ where: { batchId: id, category: { in: ['FUEL', 'VAT'] } } });
  const heldSheets = heldTaxSheets(taxQuestions, 'FUEL');
  const heldVatSheets = heldTaxSheets(taxQuestions, 'VAT');
  const unverifiedCount = await db.candidateItem.count({
    where: {
      batchId: id,
      OR: [
        { fuelStatus: 'UNKNOWN', sourceSheetName: { notIn: heldSheets } },
        { fuelStatus: 'EXCL', fuelRatePercent: null },
        { vatStatus: 'UNKNOWN', sourceSheetName: { notIn: heldVatSheets } },
        { vatStatus: 'EXCL', vatRatePercent: null },
      ],
    },
  });
  if (unverifiedCount > 0) {
    blockers.push({
      code: 'UNVERIFIED_TAX',
      count: unverifiedCount,
      message: `Còn ${unverifiedCount} dòng chưa xác minh đủ PPXD hoặc tỷ lệ % VAT (RV-02). Vui lòng trả lời câu hỏi AI để bổ sung trước khi duyệt!`,
    });
  }

  const findings = [
    ...(decodeParserMeta(batch.parserVersion).validatorFindings ?? []),
    ...(await loadPriceChanges(db, id)),
  ].filter(mustConfirm);
  if (findings.length > 0) {
    const reviewed = new Set((await db.findingReview.findMany({ where: { batchId: id } })).map((r) => r.findingKey));
    const answered = new Set(
      (
        await db.clarificationQuestion.findMany({
          where: { batchId: id, status: { not: 'OPEN' } },
          select: { questionKey: true },
        })
      ).map((q) => q.questionKey),
    );
    const left = findings.filter((f) => !reviewed.has(findingKey(f)) && !answered.has(findingQuestionKey(f)));
    if (left.length > 0) {
      blockers.push({
        code: 'UNCONFIRMED_FINDINGS',
        count: left.length,
        message: `Còn ${left.length} chỗ phải xử lý hoặc giá bất thường chưa xác nhận. Mở "Cần kiểm tra" ở bước 2, xem rồi bấm "Đúng rồi" hoặc trả lời ở bước 1.`,
      });
    }
  }

  return blockers;
}
