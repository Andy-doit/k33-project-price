'use client';

import { AlertTriangle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import type { UploadJob, UploadResponse } from '@/types/pricing';
import { needsPartner, supersededAsk } from '@/components/features/UploadTray';

export const LIVE_STATUSES = ['APPROVED', 'SCHEDULED', 'ACTIVE'];
/** Bảng còn duyệt được (nút "Mở để duyệt"); bảng đã duyệt, đã thay hay đã hủy thì chỉ mở xem */
const REVIEWABLE_STATUSES = ['PENDING_REVIEW', 'AI_UNAVAILABLE'];

/** Trạng thái bảng cũ khi file trùng nội dung một lần nạp trước: nói rõ để không tưởng còn duyệt được */
export function duplicateState(batchStatus: string | undefined): string {
  if (batchStatus && LIVE_STATUSES.includes(batchStatus)) return 'bảng này đã duyệt';
  if (batchStatus === 'SUPERSEDED') return 'bảng này đã được thay bằng bảng khác, không còn dùng để báo giá';
  if (batchStatus === 'REJECTED') return 'bảng này đã hủy';
  return 'bảng này đang chờ duyệt';
}

/** Chọn nhà cung cấp khác cho file đã có: nói rõ hệ thống giữ nhà cung cấp cũ */
export function partnerIgnoredNote(p: NonNullable<UploadResponse['partnerIgnored']>): string {
  return `Bạn chọn "${p.requested}" nhưng file này đã nạp trước đó cho ${p.kept}, nên vẫn giữ ${p.kept}.`;
}

/** Ảnh/PDF lưu được file nhưng AI chưa chạy: chưa có giá nào, không phải "đọc xong" */
const waitingAi = (job: UploadJob) => job.status === 'DONE' && job.result?.batchStatus === 'AI_UNAVAILABLE';

const seconds = (from: string, to: number) => Math.max(0, Math.round((to - Date.parse(from)) / 1000));

function describe(job: UploadJob, now: number): string {
  if (job.status === 'QUEUED') return 'Đang chờ đến lượt';
  if (job.status === 'RUNNING') return `Đang đọc… ${seconds(job.started_at ?? job.created_at, now)} giây`;
  if (job.status === 'FAILED') {
    const reason = job.error ?? 'Không đọc được file';
    // Gửi xong thì ô chọn file đã trống: nói rõ phải chọn lại file sau khi chọn nhà cung cấp
    return needsPartner(job) ? `${reason} Chọn xong thì chọn lại file này và bấm "Phân tích file".` : reason;
  }
  if (waitingAi(job)) return 'Chưa đọc được giá vì AI không chạy được. Mở để cho AI đọc lại.';
  if (job.result?.isDuplicate) {
    const state = job.result.batchStatus ? ` (${duplicateState(job.result.batchStatus)})` : '';
    const base = `File đã có sẵn: ${(job.result.totalRows ?? 0).toLocaleString('vi-VN')} dòng cước, dùng lại bảng cũ${state}`;
    return job.result.partnerIgnored ? `${base}. ${partnerIgnoredNote(job.result.partnerIgnored)}` : base;
  }
  return `Đã đọc xong: ${(job.result?.totalRows ?? 0).toLocaleString('vi-VN')} dòng cước`;
}

const ICONS = {
  QUEUED: <Clock className="w-4 h-4 text-slate-500" aria-hidden="true" />,
  RUNNING: <Loader2 className="w-4 h-4 text-blue-600 animate-spin motion-reduce:animate-none" aria-hidden="true" />,
  DONE: <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />,
  FAILED: <AlertTriangle className="w-4 h-4 text-rose-600" aria-hidden="true" />,
};

const SAME_ROUND_MS = 10_000;

interface UploadJobListProps {
  jobs: UploadJob[];
  now: number;
  onOpen: (batchId: string) => void;
}

export function UploadJobList({ jobs, now, onOpen }: UploadJobListProps) {
  // Lần hỏi nhà cung cấp mà cùng file đã nạp lại sau đó thì không hiện nữa (giống khay góc dưới)
  const shown = jobs.filter((j) => !supersededAsk(j, jobs));
  if (shown.length === 0) return null;
  // File của lần nạp mới nhất lên đầu và nổi bật; file của các lần trước chỉ là "Mở lại" để không bấm nhầm.
  // Nạp nhiều file một lần thì các file tạo cách nhau vài giây: cùng một lần nạp.
  const sorted = [...shown].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const latest = Date.parse(sorted[0].created_at);
  const isCurrent = (job: UploadJob) => latest - Date.parse(job.created_at) <= SAME_ROUND_MS;
  return (
    <section aria-label="Tiến độ nạp file" className="rounded-lg border border-slate-200 text-xs">
      <h2 className="px-3 py-2 font-bold text-slate-700 border-b border-slate-200">File đang và vừa nạp</h2>
      <ul aria-live="polite" className="divide-y divide-slate-100">
        {sorted.map((job) => {
          const newest = isCurrent(job);
          const openLabel = !newest ? 'Mở lại' : job.result?.batchStatus && !REVIEWABLE_STATUSES.includes(job.result.batchStatus) ? 'Mở xem' : 'Mở để duyệt';
          // File cũ không làm mờ: mờ 70% thì chữ xám chỉ còn tương phản ~2,7:1. File mới đã có nền xanh + nhãn "Mới nạp"
          return (
          <li key={job.id} className={newest ? 'flex items-start gap-2 px-3 py-2 bg-blue-50/60' : 'flex items-start gap-2 px-3 py-2'}>
            <span className="mt-0.5">
              {waitingAi(job) ? <AlertTriangle className="w-4 h-4 text-amber-600" aria-hidden="true" /> : ICONS[job.status]}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold text-slate-800" title={job.filename}>
                {newest && <span className="mr-1.5 rounded bg-blue-600 px-1.5 py-0.5 text-[11px] font-bold text-white">Mới nạp</span>}
                {job.filename}
              </div>
              <div className={job.status === 'FAILED' ? 'text-rose-800' : waitingAi(job) ? 'text-amber-800' : 'text-slate-500'}>{describe(job, now)}</div>
            </div>
            {job.status === 'DONE' && job.result && (
              <button
                type="button"
                aria-label={`${openLabel} ${job.filename}`}
                className={newest ? 'shrink-0 rounded-md bg-blue-600 px-2.5 py-1 font-semibold text-white hover:bg-blue-700' : 'shrink-0 font-semibold text-slate-600 underline'}
                onClick={() => onOpen(job.result!.batchId)}
              >
                {openLabel}
              </button>
            )}
          </li>
          );
        })}
      </ul>
    </section>
  );
}
