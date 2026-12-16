/**
 * Giá khác với bản đang áp dụng phải có người xác nhận, kể cả khi con số trông hợp lý.
 * Tính lại mỗi lần xem và lúc duyệt, vì bản đang áp dụng có thể đã đổi.
 */
import { createHash } from 'crypto';
import type { Prisma } from '@prisma/client';
import type { ValidatorFinding } from '@modules/parser/validators/rate-table.validator';
import { sameService, serviceScopes } from './service-scope';

/** Hai dòng chỉ là "cùng một giá" khi trùng cả sheet, dịch vụ và mốc cân, không chỉ vùng. */
export const DIFF_FIELDS = {
  sourceSheetName: true,
  serviceCode: true,
  regionCode: true,
  destZone: true,
  weightFrom: true,
  weightTo: true,
  rateUnit: true,
  baseRate: true,
  currency: true,
  sourceCellAddress: true,
} as const;

export interface DiffRow {
  sourceSheetName: string;
  serviceCode: string;
  regionCode: string;
  destZone: string;
  weightFrom: number;
  weightTo: number;
  rateUnit: string | null;
  baseRate: number;
  currency: string | null;
  sourceCellAddress: string;
}

export const diffKey = (r: DiffRow) =>
  [r.sourceSheetName, r.serviceCode, r.regionCode, r.destZone, r.weightFrom, r.weightTo, r.rateUnit].join('|');

const LISTED = 15;
const money = (r: DiffRow) => `${r.baseRate.toLocaleString('vi-VN')} ${r.currency || 'VND'}`;
const place = (r: DiffRow) => `${r.destZone} ${r.weightFrom}-${r.weightTo}kg`;

export function priceChangeFindings(current: DiffRow[], baseline: DiffRow[], baselineCode: string): ValidatorFinding[] {
  const before = new Map(baseline.map((r) => [diffKey(r), r]));
  const sheets = new Map<string, Array<{ cell: string; line: string }>>();
  const add = (sheet: string, cell: string, line: string) => {
    const list = sheets.get(sheet);
    if (list) list.push({ cell, line });
    else sheets.set(sheet, [{ cell, line }]);
  };
  for (const row of current) {
    const key = diffKey(row);
    const old = before.get(key);
    before.delete(key);
    if (!old) add(row.sourceSheetName, row.sourceCellAddress, `${row.sourceCellAddress} dòng mới: ${place(row)} = ${money(row)}`);
    else if (old.baseRate !== row.baseRate || old.currency !== row.currency) {
      add(row.sourceSheetName, row.sourceCellAddress, `${row.sourceCellAddress} ${place(row)}: ${money(old)} → ${money(row)}`);
    }
  }
  // Còn lại là dòng bản cũ có mà bản mới không còn
  for (const row of before.values()) {
    add(row.sourceSheetName, row.sourceCellAddress, `${row.sourceCellAddress} KHÔNG CÒN: ${place(row)} (trước ${money(row)})`);
  }

  return Array.from(sheets, ([sheetName, changes]) => {
    const sorted = changes.map((c) => c.line).sort();
    // Danh sách dài thì thêm mã đối chiếu để xác nhận cũ không dính sang nội dung khác
    const rest =
      sorted.length > LISTED
        ? `; … và ${sorted.length - LISTED} dòng khác (mã đối chiếu ${createHash('sha256').update(sorted.join('\n')).digest('hex').slice(0, 8)})`
        : '';
    return {
      code: 'PRICE_CHANGED' as const,
      severity: 'WARNING' as const,
      sheetName,
      cellAddress: changes[0].cell,
      titleVi: `${changes.length} giá khác bản đang dùng (${baselineCode})`,
      detailVi: `${sorted.slice(0, LISTED).join('; ')}${rest}`,
    };
  });
}

type Db = Pick<Prisma.TransactionClient, 'candidateBatch' | 'candidateItem'>;

/**
 * Bản cũ để so giá: bản cùng dịch vụ gần nhất (ưu tiên bản đang áp dụng), theo đúng quy tắc thay bảng khi áp dụng.
 * Đại lý gửi nhiều file khác dịch vụ (Epacket và Parcel, ảnh nước này và nước khác) thì không đem so chéo,
 * vì so chéo vừa báo sai "dòng không còn" vừa che mất giá đổi so với bản cũ thật của dịch vụ.
 */
export async function loadBaseline(db: Db, batchId: string, partnerId: string) {
  const current = await db.candidateBatch.findUnique({ where: { id: batchId }, include: { receipt: true } });
  for (const statuses of [['ACTIVE'], ['APPROVED', 'SUPERSEDED']]) {
    const candidates = await db.candidateBatch.findMany({
      where: { id: { not: batchId }, receipt: { partnerId }, batchStatus: { in: statuses } },
      include: { receipt: true },
      orderBy: { versionNumber: 'desc' },
    });
    if (candidates.length === 0) continue;
    const scopes = await serviceScopes(db, [
      { id: batchId, sourceFilename: current?.receipt?.sourceFilename },
      ...candidates.map((c) => ({ id: c.id, sourceFilename: c.receipt?.sourceFilename })),
    ]);
    const mine = scopes.get(batchId)!;
    const found = candidates.find((c) => sameService(mine, scopes.get(c.id)!));
    if (found) return found;
  }
  return null;
}

export async function loadPriceChanges(db: Db, batchId: string): Promise<ValidatorFinding[]> {
  const batch = await db.candidateBatch.findUnique({ where: { id: batchId }, include: { receipt: true } });
  if (!batch?.receipt) return [];
  const baseline = await loadBaseline(db, batchId, batch.receipt.partnerId);
  if (!baseline) return [];
  const [current, previous] = await Promise.all([
    db.candidateItem.findMany({ where: { batchId }, select: DIFF_FIELDS }),
    db.candidateItem.findMany({ where: { batchId: baseline.id }, select: DIFF_FIELDS }),
  ]);
  return priceChangeFindings(current, previous, baseline.batchCode);
}

/** Ngưỡng "tăng mạnh" mặc định (%). Chỉ để làm nổi bật; mọi giá đổi vẫn phải xác nhận như cũ. */
export const STRONG_RISE_PERCENT = 20;

export interface DiffCounts {
  same: number;
  down: number;
  up: number;
  /** Trong số `up`: tăng từ ngưỡng trở lên */
  up_strong: number;
  added: number;
  removed: number;
  /** Đổi loại tiền: không so được hơn/kém, phải xem tay */
  currency_changed: number;
  strong_threshold_percent: number;
}

/** Đếm giá đổi so với bản đang dùng, cùng cách ghép dòng với phần xác nhận giá đổi. */
export function summarizeDiff(current: DiffRow[], baseline: DiffRow[], strongPercent = STRONG_RISE_PERCENT): DiffCounts {
  const before = new Map(baseline.map((r) => [diffKey(r), r]));
  const counts: DiffCounts = { same: 0, down: 0, up: 0, up_strong: 0, added: 0, removed: 0, currency_changed: 0, strong_threshold_percent: strongPercent };
  for (const row of current) {
    const key = diffKey(row);
    const old = before.get(key);
    before.delete(key);
    if (!old) counts.added += 1;
    else if ((old.currency || 'VND') !== (row.currency || 'VND')) counts.currency_changed += 1;
    else if (row.baseRate === old.baseRate) counts.same += 1;
    else if (row.baseRate < old.baseRate) counts.down += 1;
    else {
      counts.up += 1;
      if (old.baseRate <= 0 || ((row.baseRate - old.baseRate) / old.baseRate) * 100 >= strongPercent) counts.up_strong += 1;
    }
  }
  counts.removed = before.size;
  return counts;
}
