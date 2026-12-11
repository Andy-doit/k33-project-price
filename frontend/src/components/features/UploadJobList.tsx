'use client';

import { AlertTriangle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import type { UploadJob } from '@/types/pricing';

const seconds = (from: string, to: number) => Math.max(0, Math.round((to - Date.parse(from)) / 1000));

function describe(job: UploadJob, now: number): string {
  if (job.status === 'QUEUED') return 'Đang chờ đến lượt';
  if (job.status === 'RUNNING') return `Đang đọc… ${seconds(job.started_at ?? job.created_at, now)} giây`;
  if (job.status === 'FAILED') return job.error ?? 'Không đọc được file';
  return `Đã đọc xong: ${(job.result?.totalRows ?? 0).toLocaleString('vi-VN')} dòng cước`;
}

const ICONS = {
  QUEUED: <Clock className="w-4 h-4 text-slate-500" aria-hidden="true" />,
  RUNNING: <Loader2 className="w-4 h-4 text-blue-600 animate-spin motion-reduce:animate-none" aria-hidden="true" />,
  DONE: <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />,
  FAILED: <AlertTriangle className="w-4 h-4 text-rose-600" aria-hidden="true" />,
};

interface UploadJobListProps {
  jobs: UploadJob[];
  now: number;
  onOpen: (batchId: string) => void;
}

export function UploadJobList({ jobs, now, onOpen }: UploadJobListProps) {
  if (jobs.length === 0) return null;
  return (
    <section aria-label="Tiến độ nạp file" className="rounded-lg border border-slate-200 text-xs">
      <h3 className="px-3 py-2 font-bold text-slate-700 border-b border-slate-200">File đang và vừa nạp</h3>
      <ul aria-live="polite" className="divide-y divide-slate-100">
        {jobs.map((job) => (
          <li key={job.id} className="flex items-start gap-2 px-3 py-2">
            <span className="mt-0.5">{ICONS[job.status]}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold text-slate-800" title={job.filename}>{job.filename}</div>
              <div className={job.status === 'FAILED' ? 'text-rose-800' : 'text-slate-500'}>{describe(job, now)}</div>
            </div>
            {job.status === 'DONE' && job.result && (
              <button type="button" className="font-semibold text-blue-700 underline" onClick={() => onOpen(job.result!.batchId)}>
                Mở để duyệt
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
