import { Prisma } from '@prisma/client';
import { sameService, serviceScopes, type ServiceScope } from './service-scope';

export interface ScheduledSuccessor {
  batch_id: string;
  batch_code: string;
  effective_from: string;
  source_filename: string | null;
}

interface ExpiringRow {
  id: string;
  effectiveTo: string | null;
  receipt: { partnerId: string; sourceFilename?: string | null } | null;
}

const nextDayIso = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * Bảng hẹn ngày sẽ thay một bảng đang dùng sắp hết hạn: cùng đại lý, cùng dịch vụ (sameService, như lúc áp dụng
 * thay bảng), áp dụng đúng ngày sau ngày hết hạn. Lúc hẹn ngày, bảng cũ được gắn hết hạn ngày trước ngày hiệu lực
 * (activateDueScheduled dựa vào dấu này), nên lời nhắc "xin bảng mới" không còn đúng với các bảng này.
 * Bảng khác dịch vụ hết hạn cùng ngày (tình cờ, hoặc do hẹn ngày kiểu thay tất cả) vẫn được nhắc xin file mới (F268),
 * dù tới ngày activateDueScheduled vẫn đánh dấu nó đã bị thay theo dấu hết hạn: nhắc thừa còn hơn im lặng khi một
 * dịch vụ sắp hết giá (ghi chú cho chủ N36).
 */
/** Bảng hẹn có đủ mọi sheet giá của bảng sắp hết hạn: thay một phần thì sheet còn lại vẫn hết giá, vẫn phải nhắc xin file */
function coversAll(expiring: ServiceScope, next: ServiceScope): boolean {
  return sameService(expiring, next) && [...expiring.sheets].every((s) => next.sheets.has(s));
}

export async function scheduledSuccessors(db: Prisma.TransactionClient, rows: ExpiringRow[]): Promise<Map<string, ScheduledSuccessor>> {
  const out = new Map<string, ScheduledSuccessor>();
  const wanted = rows.filter((r) => r.effectiveTo && r.receipt?.partnerId);
  if (wanted.length === 0) return out;
  const scheduled = await db.candidateBatch.findMany({
    where: {
      batchStatus: 'SCHEDULED',
      effectiveFrom: { in: [...new Set(wanted.map((r) => nextDayIso(r.effectiveTo!)))] },
      receipt: { partnerId: { in: [...new Set(wanted.map((r) => r.receipt!.partnerId))] } },
    },
    include: { receipt: { select: { partnerId: true, sourceFilename: true } } },
    orderBy: { createdAt: 'asc' },
  });
  if (scheduled.length === 0) return out;
  const scopes = await serviceScopes(db, [
    ...wanted.map((r) => ({ id: r.id, sourceFilename: r.receipt?.sourceFilename })),
    ...scheduled.map((b) => ({ id: b.id, sourceFilename: b.receipt?.sourceFilename })),
  ]);
  for (const r of wanted) {
    const s = scheduled.find(
      (b) =>
        b.receipt?.partnerId === r.receipt!.partnerId &&
        b.effectiveFrom === nextDayIso(r.effectiveTo!) &&
        coversAll(scopes.get(r.id)!, scopes.get(b.id)!),
    );
    if (s) {
      out.set(r.id, { batch_id: s.id, batch_code: s.batchCode, effective_from: s.effectiveFrom!, source_filename: s.receipt?.sourceFilename ?? null });
    }
  }
  return out;
}
