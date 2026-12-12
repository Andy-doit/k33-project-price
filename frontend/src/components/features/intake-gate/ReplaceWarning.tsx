'use client';

import { useReplacePreview } from '@/hooks/usePricingQueries';
import type { ReplaceMode } from '@/types/pricing';

function Files({ title, files }: { title: string; files: string[] }) {
  if (files.length === 0) return null;
  return (
    <>
      <strong>{title}</strong>
      <ul className="list-disc pl-4">
        {files.map((name, i) => (
          <li key={`${name}-${i}`}>{name}</li>
        ))}
      </ul>
    </>
  );
}

/** Nói rõ file nào của cùng nhà cung cấp sẽ ngừng áp dụng, file nào còn giữ. */
export function ReplaceWarning({ batchId, mode }: { batchId: string; mode: ReplaceMode }) {
  const { data } = useReplacePreview(batchId);
  if (!data || mode === 'KEEP_OLD') return null;
  const stopped = mode === 'REPLACE_ALL' ? [...data.same, ...data.other] : data.same;
  const kept = mode === 'REPLACE_ALL' ? [] : data.other;
  if (stopped.length === 0 && kept.length === 0) return null;
  return (
    <div role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950">
      <Files title="Sẽ ngừng dùng:" files={stopped} />
      <Files title="Vẫn áp dụng (khác dịch vụ):" files={kept} />
    </div>
  );
}
