import type { Prisma } from '@prisma/client';
import { findingKey, findingQuestionKey, mustConfirm } from '@domain/finding-key';
import { OPTIONAL_RULE_FILTERS, UNREVIEWED_RULE_FILTERS } from '@domain/rule-review';
import { heldTaxSheets } from '@domain/fuel-hold';
import { OPEN_REQUIRED_QUESTIONS } from '@domain/required-question';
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
  | 'TAX_ON_HOLD'
  | 'UNCONFIRMED_FINDINGS';

export interface ApprovalBlocker {
  code: BlockerCode;
  count: number;
  message: string;
  /** Chỉ với UNVERIFIED_TAX: số dòng thiếu PPXD, số dòng thiếu VAT (một dòng có thể thiếu cả hai) */
  tax?: { fuel_rows: number; vat_rows: number };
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

  // Câu bắt buộc gồm cả câu quy tắc tính giá của sheet (làm tròn cân...), không chỉ mức BLOCKER
  const openRequired = await db.clarificationQuestion.count({ where: { batchId: id, ...OPEN_REQUIRED_QUESTIONS } });
  if (openRequired > 0) {
    blockers.push({
      code: 'OPEN_QUESTIONS',
      count: openRequired,
      message: `Còn ${openRequired} câu hỏi bắt buộc chưa trả lời. Vui lòng trả lời trước khi chốt duyệt.`,
    });
  }

  const taxQuestions = await db.clarificationQuestion.findMany({ where: { batchId: id, category: { in: ['FUEL', 'VAT'] } } });
  const heldSheets = heldTaxSheets(taxQuestions, 'FUEL');
  const heldVatSheets = heldTaxSheets(taxQuestions, 'VAT');
  const fuelMissing: Prisma.CandidateItemWhereInput[] = [
    { fuelStatus: 'UNKNOWN', sourceSheetName: { notIn: heldSheets } },
    { fuelStatus: 'EXCL', fuelRatePercent: null },
  ];
  const vatMissing: Prisma.CandidateItemWhereInput[] = [
    { vatStatus: 'UNKNOWN', sourceSheetName: { notIn: heldVatSheets } },
    { vatStatus: 'EXCL', vatRatePercent: null },
  ];
  const [unverifiedCount, fuelRows, vatRows] = await Promise.all([
    db.candidateItem.count({ where: { batchId: id, OR: [...fuelMissing, ...vatMissing] } }),
    db.candidateItem.count({ where: { batchId: id, OR: fuelMissing } }),
    db.candidateItem.count({ where: { batchId: id, OR: vatMissing } }),
  ]);
  if (unverifiedCount > 0) {
    // Nói đúng thứ còn thiếu: chỉ PPXD, chỉ VAT, hay cả hai
    const subject = fuelRows > 0 && vatRows > 0 ? 'PPXD và VAT' : fuelRows > 0 ? 'PPXD' : 'tỷ lệ % VAT';
    blockers.push({
      code: 'UNVERIFIED_TAX',
      count: unverifiedCount,
      tax: { fuel_rows: fuelRows, vat_rows: vatRows },
      message: `Còn ${unverifiedCount} dòng chưa xác minh ${subject}. Vui lòng trả lời câu hỏi ${fuelRows > 0 && vatRows > 0 ? 'PPXD/VAT' : fuelRows > 0 ? 'PPXD' : 'VAT'} trước khi duyệt.`,
    });
  }

  // "Chưa rõ – hỏi đại lý" ở câu PPXD/VAT: chưa rõ thì không duyệt, chờ đại lý trả lời rồi sửa câu đó
  const onHold = Array.from(new Set([...heldSheets, ...heldVatSheets]));
  if (onHold.length > 0) {
    const subject = heldSheets.length > 0 && heldVatSheets.length > 0 ? 'PPXD và VAT' : heldSheets.length > 0 ? 'PPXD' : 'VAT';
    blockers.push({
      code: 'TAX_ON_HOLD',
      count: onHold.length,
      message: `Sheet ${onHold.join(', ')} còn chờ đại lý trả lời ${subject}. Khi đại lý trả lời, sửa câu đó rồi mới duyệt được.`,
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
