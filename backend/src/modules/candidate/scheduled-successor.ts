import { Prisma } from '@prisma/client';

export interface ScheduledSuccessor {
  batch_id: string;
  batch_code: string;
  effective_from: string;
  source_filename: string | null;
}

interface ExpiringRow {
  id: string;
  effectiveTo: string | null;
  receipt: { partnerId: string } | null;
}

const nextDayIso = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * Bảng hẹn ngày sẽ thay một bảng đang dùng sắp hết hạn: cùng đại lý, áp dụng đúng ngày sau ngày hết hạn.
 * Đây cũng là cách activateDueScheduled chọn bảng bị thay (lúc hẹn ngày, bảng cũ được gắn hết hạn
 * ngày trước ngày hiệu lực), nên lời nhắc "xin bảng mới" không còn đúng với các bảng này.
 */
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
  for (const r of wanted) {
    const s = scheduled.find((b) => b.receipt?.partnerId === r.receipt!.partnerId && b.effectiveFrom === nextDayIso(r.effectiveTo!));
    if (s) {
      out.set(r.id, { batch_id: s.id, batch_code: s.batchCode, effective_from: s.effectiveFrom!, source_filename: s.receipt?.sourceFilename ?? null });
    }
  }
  return out;
}
