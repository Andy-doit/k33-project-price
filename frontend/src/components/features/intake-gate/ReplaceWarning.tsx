'use client';

import { useReplacePreview, type ReplacedFile } from '@/hooks/usePricingQueries';
import { formatPlainDate } from '@/lib/datetime';
import type { ReplaceMode } from '@/types/pricing';

function Files({ title, files }: { title: string; files: ReplacedFile[] }) {
  if (files.length === 0) return null;
  return (
    <>
      <strong>{title}</strong>
      <ul className="list-disc pl-4">
        {files.map((file, i) => (
          <li key={`${file.name}-${i}`}>
            {file.name}
            {file.effective_from && <span className="text-amber-800"> · hiệu lực từ {formatPlainDate(file.effective_from)}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Nói rõ file nào của cùng nhà cung cấp sẽ ngừng áp dụng, file nào còn giữ.
 * Báo trước hai rủi ro: file đang dùng mới hơn file này, và dịch vụ chỉ file cũ có sẽ mất.
 */
export function ReplaceWarning({ batchId, mode, effectiveFrom }: { batchId: string; mode: ReplaceMode; effectiveFrom?: string }) {
  const { data } = useReplacePreview(batchId);
  if (!data || mode === 'KEEP_OLD') return null;
  const stopped = mode === 'REPLACE_ALL' ? [...data.same, ...data.other] : data.same;
  const kept = mode === 'REPLACE_ALL' ? [] : data.other;
  if (stopped.length === 0 && kept.length === 0) return null;
  const from = effectiveFrom || data.effective_from;
  const newer = from ? stopped.filter((f) => f.effective_from && f.effective_from > from) : [];
  const lost = Array.from(new Set(stopped.flatMap((f) => f.lost_sheets)));
  return (
    <div role="alert" className="flex flex-col gap-1 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950">
      <div>
        <Files title="Sẽ ngừng dùng:" files={stopped} />
        <Files title="Vẫn áp dụng (khác dịch vụ):" files={kept} />
      </div>
      {newer.length > 0 && from && (
        <p className="font-semibold text-red-800">
          File đang dùng có ngày hiệu lực sau file này ({formatPlainDate(from)}): áp dụng sẽ đưa giá cũ hơn vào thay. App sẽ không cho áp dụng.
          Nếu đúng là muốn quay lại bảng này, sửa ngày bắt đầu hiệu lực thành từ{' '}
          {formatPlainDate(newer.map((f) => f.effective_from!).sort().pop()!)} trở đi.
        </p>
      )}
      {lost.length > 0 && (
        <p>
          <strong>File này không có sheet:</strong> {lost.join(', ')}. Áp dụng xong các dịch vụ đó sẽ không còn báo giá
          được. Nên hỏi lại nhà cung cấp trước khi áp dụng.
        </p>
      )}
    </div>
  );
}
