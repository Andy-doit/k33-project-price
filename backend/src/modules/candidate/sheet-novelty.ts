import type { PrismaClient } from '@prisma/client';
import { sheetKey } from './service-scope';

type Db = Pick<PrismaClient, 'candidateBatch' | 'candidateItem' | 'clarificationQuestion'>;

/**
 * Sheet chưa từng có ở các bảng giá trước của cùng đại lý (theo số bản, bỏ bản đã từ chối).
 * Bảng đầu tiên của một đại lý thì mọi sheet đều mới.
 */
export async function newSheetsOf(db: Db, batchId: string): Promise<Set<string>> {
  const batch = await db.candidateBatch.findUnique({
    where: { id: batchId },
    select: { versionNumber: true, receipt: { select: { partnerId: true } } },
  });
  if (!batch?.receipt) return new Set();
  // groupBy để cơ sở dữ liệu tự gom tên sheet, không nạp hàng chục nghìn dòng giá của các bản cũ
  const [mine, earlier] = await Promise.all([
    db.candidateItem.groupBy({ by: ['sourceSheetName'], where: { batchId } }),
    db.candidateItem.groupBy({
      by: ['sourceSheetName'],
      where: {
        batch: {
          id: { not: batchId },
          versionNumber: { lt: batch.versionNumber },
          batchStatus: { not: 'REJECTED' },
          receipt: { partnerId: batch.receipt.partnerId },
        },
      },
    }),
  ]);
  const seen = new Set(earlier.map((s) => sheetKey(s.sourceSheetName)));
  return new Set(mine.map((s) => s.sourceSheetName).filter((name) => !seen.has(sheetKey(name))));
}

/**
 * Sheet mới mà quy tắc tính giá còn chưa chốt (câu còn mở, hoặc đang chờ hỏi đại lý):
 * báo giá riêng sheet đó bị khóa, các sheet khác vẫn dùng được.
 */
export async function ruleLockedSheets(db: Db, batchId: string): Promise<string[]> {
  const fresh = await newSheetsOf(db, batchId);
  if (fresh.size === 0) return [];
  const questions = await db.clarificationQuestion.findMany({
    where: { batchId, questionKey: { startsWith: 'RULE_' }, targetSheet: { in: [...fresh] } },
    select: { targetSheet: true, status: true, answerPayloadJson: true },
  });
  const locked = new Set<string>();
  for (const q of questions) {
    const payload = q.answerPayloadJson ? (JSON.parse(q.answerPayloadJson) as { ask_supplier?: boolean }) : {};
    if (q.targetSheet && (q.status === 'OPEN' || payload.ask_supplier === true)) locked.add(q.targetSheet);
  }
  return [...locked];
}
