import { Prisma } from '@prisma/client';
import { sameService, serviceScopes } from './service-scope';

/** REPLACE_SAME: chỉ thay bảng cùng dịch vụ (trùng tên sheet giá). Đại lý gửi nhiều file khác dịch vụ thì không đè nhau. */
export const REPLACE_MODES = ['REPLACE_SAME', 'REPLACE_ALL', 'KEEP_OLD'] as const;
export type ReplaceMode = (typeof REPLACE_MODES)[number];

export interface ReplaceCandidate {
  id: string;
  receiptId: string | null;
  sourceFilename: string;
}

/** Chia các bảng đang áp dụng của cùng đại lý thành "cùng dịch vụ" và "khác dịch vụ" so với bảng mới. */
export async function activeSiblings(
  db: Prisma.TransactionClient,
  batchId: string,
  partnerId: string,
): Promise<{ same: ReplaceCandidate[]; other: ReplaceCandidate[] }> {
  const current = await db.candidateBatch.findUnique({ where: { id: batchId }, include: { receipt: true } });
  const actives = await db.candidateBatch.findMany({
    where: { id: { not: batchId }, batchStatus: 'ACTIVE', receipt: { partnerId } },
    include: { receipt: true },
  });
  const scopes = await serviceScopes(db, [
    { id: batchId, sourceFilename: current?.receipt?.sourceFilename },
    ...actives.map((b) => ({ id: b.id, sourceFilename: b.receipt?.sourceFilename })),
  ]);
  const mine = scopes.get(batchId)!;
  const same: ReplaceCandidate[] = [];
  const other: ReplaceCandidate[] = [];
  for (const batch of actives) {
    const entry = { id: batch.id, receiptId: batch.receiptId, sourceFilename: batch.receipt?.sourceFilename || batch.batchCode };
    (sameService(mine, scopes.get(batch.id)!) ? same : other).push(entry);
  }
  return { same, other };
}
