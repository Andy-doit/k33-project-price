import { Prisma } from '@prisma/client';
import { sameService, serviceScopes } from './service-scope';

/** REPLACE_SAME: chỉ thay bảng cùng dịch vụ (trùng tên sheet giá). Đại lý gửi nhiều file khác dịch vụ thì không đè nhau. */
export const REPLACE_MODES = ['REPLACE_SAME', 'REPLACE_ALL', 'KEEP_OLD'] as const;
export type ReplaceMode = (typeof REPLACE_MODES)[number];

export interface ReplaceCandidate {
  id: string;
  receiptId: string | null;
  sourceFilename: string;
  effectiveFrom: string | null;
  /** Sheet giá của bảng này mà bảng mới không có: thay bảng này là mất các dịch vụ đó */
  lostSheets: string[];
}

/** Bảng đang dùng có ngày hiệu lực sau bảng sắp áp dụng: thay thì đưa giá cũ hơn vào dùng */
export function newerThan(replaced: ReplaceCandidate[], effectiveFrom: string): ReplaceCandidate[] {
  return replaced.filter((b) => Boolean(b.effectiveFrom) && b.effectiveFrom! > effectiveFrom);
}

const viDate = (iso: string) => iso.split('-').reverse().join('/');

export function olderFileMessage(newer: ReplaceCandidate[], effectiveFrom: string): string {
  const latest = newer.map((b) => b.effectiveFrom!).sort().pop()!;
  const names = newer.map((b) => `"${b.sourceFilename}" (từ ${viDate(b.effectiveFrom!)})`).join(', ');
  return `File đang dùng ${names} có ngày hiệu lực sau file này (từ ${viDate(effectiveFrom)}). Áp dụng sẽ đưa giá cũ hơn vào thay giá mới. ` +
    `Nếu đúng là muốn quay lại bảng này, sửa ngày bắt đầu hiệu lực thành từ ${viDate(latest)} trở đi rồi áp dụng.`;
}

/** Chia các bảng đang áp dụng của cùng đại lý thành "cùng dịch vụ" và "khác dịch vụ" so với bảng mới. */
export function activeSiblings(db: Prisma.TransactionClient, batchId: string, partnerId: string) {
  return siblingsWithStatus(db, batchId, partnerId, 'ACTIVE');
}

/** Như activeSiblings, cho các bảng đã hẹn ngày (chưa tới ngày dùng). */
export function scheduledSiblings(db: Prisma.TransactionClient, batchId: string, partnerId: string) {
  return siblingsWithStatus(db, batchId, partnerId, 'SCHEDULED');
}

async function siblingsWithStatus(
  db: Prisma.TransactionClient,
  batchId: string,
  partnerId: string,
  batchStatus: 'ACTIVE' | 'SCHEDULED',
): Promise<{ same: ReplaceCandidate[]; other: ReplaceCandidate[] }> {
  const current = await db.candidateBatch.findUnique({ where: { id: batchId }, include: { receipt: true } });
  const actives = await db.candidateBatch.findMany({
    where: { id: { not: batchId }, batchStatus, receipt: { partnerId } },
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
    const theirs = scopes.get(batch.id)!;
    const lostSheets = [...theirs.sheets].filter((s) => !mine.sheets.has(s)).map((s) => theirs.names.get(s) || s);
    const entry = {
      id: batch.id,
      receiptId: batch.receiptId,
      sourceFilename: batch.receipt?.sourceFilename || batch.batchCode,
      effectiveFrom: batch.effectiveFrom ?? null,
      lostSheets,
    };
    (sameService(mine, theirs) ? same : other).push(entry);
  }
  return { same, other };
}
