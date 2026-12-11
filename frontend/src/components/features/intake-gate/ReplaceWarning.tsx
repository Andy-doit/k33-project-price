'use client';

import { useBatches } from '@/hooks/usePricingQueries';
import type { ReplaceMode } from '@/types/pricing';

/** Nói rõ file nào của cùng nhà cung cấp sẽ ngừng áp dụng nếu chọn "Thay thế". */
export function ReplaceWarning({ batchId, mode }: { batchId: string; mode: ReplaceMode }) {
  const { data: batches = [] } = useBatches();
  const current = batches.find((b) => b.id === batchId);
  const active = batches.filter(
    (b) => b.id !== batchId && b.batch_status === 'ACTIVE' && current && b.partner_id === current.partner_id,
  );
  if (mode !== 'REPLACE_ALL' || active.length === 0) return null;
  return (
    <div role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950">
      <strong>{active.length} bảng giá đang áp dụng của {current?.partner_name} sẽ ngừng dùng:</strong>
      <ul className="list-disc pl-4">
        {active.map((b) => (
          <li key={b.id}>{b.source_filename || b.batch_code}</li>
        ))}
      </ul>
      Nếu file mới chỉ bổ sung (khác tuyến hoặc dịch vụ), hãy chọn "Giữ song song bảng giá cũ".
    </div>
  );
}
