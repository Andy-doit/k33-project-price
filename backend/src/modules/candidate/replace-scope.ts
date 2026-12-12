import { Prisma } from '@prisma/client';
import { originOf } from '@domain/origin';

/** REPLACE_SAME: chỉ thay bảng cùng dịch vụ (trùng tên sheet giá). Đại lý gửi nhiều file khác dịch vụ thì không đè nhau. */
export const REPLACE_MODES = ['REPLACE_SAME', 'REPLACE_ALL', 'KEEP_OLD'] as const;
export type ReplaceMode = (typeof REPLACE_MODES)[number];

export interface ReplaceCandidate {
  id: string;
  receiptId: string | null;
  sourceFilename: string;
}

const sheetKey = (name: string) => name.normalize('NFC').toLowerCase().trim();

/** Chia các bảng đang áp dụng của cùng đại lý thành "cùng dịch vụ" và "khác dịch vụ" so với bảng mới. */
export async function activeSiblings(
  db: Prisma.TransactionClient,
  batchId: string,
  partnerId: string,
): Promise<{ same: ReplaceCandidate[]; other: ReplaceCandidate[] }> {
  const sheetsOf = async (id: string) => {
    const rows = await db.candidateItem.findMany({
      where: { batchId: id },
      select: { sourceSheetName: true },
      distinct: ['sourceSheetName'],
    });
    return rows.map((r) => sheetKey(r.sourceSheetName || ''));
  };
  const mine = new Set(await sheetsOf(batchId));
  const current = await db.candidateBatch.findUnique({ where: { id: batchId }, include: { receipt: true } });
  const myOrigin = originOf(current?.receipt?.sourceFilename);
  const actives = await db.candidateBatch.findMany({
    where: { id: { not: batchId }, batchStatus: 'ACTIVE', receipt: { partnerId } },
    include: { receipt: true },
  });
  const same: ReplaceCandidate[] = [];
  const other: ReplaceCandidate[] = [];
  for (const batch of actives) {
    const entry = { id: batch.id, receiptId: batch.receiptId, sourceFilename: batch.receipt?.sourceFilename || batch.batchCode };
    const theirOrigin = originOf(batch.receipt?.sourceFilename);
    // Khác nơi gửi thì là dịch vụ khác, dù trùng tên sheet
    const otherOrigin = myOrigin !== null && theirOrigin !== null && myOrigin !== theirOrigin;
    (!otherOrigin && (await sheetsOf(batch.id)).some((name) => mine.has(name)) ? same : other).push(entry);
  }
  return { same, other };
}
