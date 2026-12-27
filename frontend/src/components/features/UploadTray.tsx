'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, HelpCircle, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui';
import { useUploadFileMutation, useUploadJobs } from '@/hooks/usePricingQueries';
import { dismissUploads, setTrayMinimized, uploadedFile, useUploadTray } from '@/lib/upload-tray';
import { PartnerPickCard } from '@/components/features/assistant/PartnerPickCard';
import type { ToastNotice, UploadJob } from '@/types/pricing';

interface Props {
  onOpen: (batchId: string) => void;
  onNotify: (notice: ToastNotice) => void;
}

type Kind = 'reading' | 'queued' | 'done' | 'noAi' | 'partner' | 'failed';

const seconds = (from: string, now: number) => Math.max(0, Math.round((now - Date.parse(from)) / 1000));
const isReading = (j: UploadJob) => j.status === 'QUEUED' || j.status === 'RUNNING';
/** Máy chủ không nhận ra đại lý: hỏi rồi đọc lại bằng file còn giữ */
export const needsPartner = (j: UploadJob) => j.status === 'FAILED' && /chọn nhà cung cấp/i.test(j.error ?? '');

/** Lần hỏi đại lý đã cũ: cùng file đã được nạp lại sau đó (đang đọc hoặc đã xong) */
export function supersededAsk(j: UploadJob, jobs: UploadJob[]): boolean {
  if (!needsPartner(j) || !j.file_sha256) return false;
  return jobs.some(
    (o) => o.id !== j.id && o.file_sha256 === j.file_sha256 && o.status !== 'FAILED' && Date.parse(o.created_at) > Date.parse(j.created_at),
  );
}

function kindOf(j: UploadJob): Kind {
  if (j.status === 'QUEUED') return 'queued';
  if (j.status === 'RUNNING') return 'reading';
  if (j.status === 'DONE') return j.result?.ingestionMode === 'AI_UNAVAILABLE' ? 'noAi' : 'done';
  return needsPartner(j) ? 'partner' : 'failed';
}

const ICON: Record<Kind, React.ReactNode> = {
  queued: <Clock aria-hidden className="size-4 shrink-0 text-slate-500" />,
  reading: <Loader2 aria-hidden className="size-4 shrink-0 animate-spin text-blue-600 motion-reduce:animate-none" />,
  done: <CheckCircle2 aria-hidden className="size-4 shrink-0 text-emerald-600" />,
  noAi: <AlertTriangle aria-hidden className="size-4 shrink-0 text-amber-600" />,
  partner: <HelpCircle aria-hidden className="size-4 shrink-0 text-amber-600" />,
  failed: <AlertTriangle aria-hidden className="size-4 shrink-0 text-rose-600" />,
};

function describe(j: UploadJob, now: number): string {
  switch (kindOf(j)) {
    case 'queued':
      return 'Chờ đến lượt';
    case 'reading':
      return `Đang đọc… ${seconds(j.started_at ?? j.created_at, now)} giây`;
    case 'done':
      return `Xong: ${(j.result?.totalRows ?? 0).toLocaleString('vi-VN')} giá`;
    case 'noAi':
      return 'Chưa đọc được: ảnh/PDF cần AI';
    case 'partner':
      return 'Chưa biết file của đại lý nào';
    default:
      return j.error ?? 'Không đọc được file';
  }
}

/**
 * Tiến độ đọc file, nổi ở góc dưới phải trên mọi màn. File đọc ngầm ở máy chủ; khung này chỉ báo
 * và cho mở kết quả, không tự chuyển màn. Thu gọn thành một viên nhỏ vẫn thấy tiến độ.
 */
export function UploadTray({ onOpen, onNotify }: Props) {
  const tray = useUploadTray();
  const { data: jobs = [] } = useUploadJobs();
  const upload = useUploadFileMutation();
  const [now, setNow] = useState(() => Date.now());
  const seen = useRef(new Map<string, UploadJob['status']>());

  const visible = jobs
    .filter((j) => (tray.ids.includes(j.id) || isReading(j)) && !tray.dismissed.includes(j.id) && !supersededAsk(j, jobs))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const reading = visible.filter(isReading);

  // Đồng hồ giây chỉ chạy khi còn file đang đọc
  useEffect(() => {
    if (reading.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [reading.length]);

  // Báo một lần khi file chuyển từ đang đọc sang xong/lỗi
  useEffect(() => {
    for (const j of visible) {
      const before = seen.current.get(j.id);
      seen.current.set(j.id, j.status);
      if (before !== 'QUEUED' && before !== 'RUNNING') continue;
      if (isReading(j)) continue;
      const kind = kindOf(j);
      if (kind === 'done') onNotify({ type: 'success', message: `Đã đọc xong ${j.filename}: ${(j.result?.totalRows ?? 0).toLocaleString('vi-VN')} giá. Bấm "Mở" ở góc dưới phải để xem.` });
      else if (kind === 'partner') onNotify({ type: 'info', message: `Chưa biết ${j.filename} của đại lý nào. Chọn đại lý ở góc dưới phải.` });
      else if (kind === 'noAi') onNotify({ type: 'error', message: `Chưa đọc được ${j.filename}: ảnh/PDF cần AI.` });
      else onNotify({ type: 'error', message: `Không đọc được ${j.filename}: ${j.error ?? 'lỗi không xác định'}` });
    }
  }, [visible, onNotify]);

  // Xong hết và không có gì cần xử lý: tự thu gọn để không che nút của màn đang dùng
  const allDone = visible.length > 0 && visible.every((j) => kindOf(j) === 'done');
  useEffect(() => {
    if (!allDone || tray.minimized) return;
    const timer = setTimeout(() => setTrayMinimized(true), 5000);
    return () => clearTimeout(timer);
  }, [allDone, tray.minimized]);

  if (visible.length === 0) return null;

  const count = (k: Kind) => visible.filter((j) => kindOf(j) === k).length;
  const running = visible.find((j) => j.status === 'RUNNING');
  const partner = count('partner');
  const problems = count('failed') + count('noAi');
  const done = count('done');
  const summary =
    reading.length > 0
      ? `Đang đọc ${reading.length} file${running ? ` · ${seconds(running.started_at ?? running.created_at, now)}s` : ''}`
      : partner > 0
        ? `${partner} file cần chọn đại lý`
        : `Đã xong ${done} file${problems ? ` · ${problems} chưa đọc được` : ''}`;
  const tone =
    reading.length > 0
      ? 'border-blue-200 bg-white text-slate-900'
      : partner > 0
        ? 'border-amber-300 bg-amber-50 text-amber-900'
        : problems > 0
          ? 'border-rose-200 bg-rose-50 text-rose-900'
          : 'border-emerald-200 bg-emerald-50 text-emerald-900';
  const pillIcon = reading.length > 0 ? ICON.reading : partner > 0 ? ICON.partner : problems > 0 ? ICON.failed : ICON.done;
  const finished = visible.filter((j) => !isReading(j)).map((j) => j.id);

  const sendWithPartner = async (j: UploadJob, partnerId: string) => {
    const file = uploadedFile(j.id);
    if (!file) return;
    try {
      await upload.mutateAsync({ file, partnerId });
      dismissUploads([j.id]);
    } catch (err) {
      onNotify({ type: 'error', message: err instanceof Error ? err.message : 'Không gửi lại được file.' });
    }
  };

  const place = 'fixed right-4 bottom-24 z-50 sm:bottom-4 print:hidden';

  if (tray.minimized) {
    return (
      <button
        type="button"
        onClick={() => setTrayMinimized(false)}
        aria-label={`${summary}. Bấm để xem chi tiết`}
        className={`${place} flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold tabular-nums shadow-lg ${tone}`}
      >
        {pillIcon}
        <span className="truncate">{summary}</span>
      </button>
    );
  }

  return (
    <section aria-label="Tiến độ đọc file" className={`${place} w-[min(26rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-slate-200 bg-white text-sm shadow-xl`}>
      <header className={`flex items-center gap-2 border-b px-4 py-3 ${tone}`}>
        {pillIcon}
        <p aria-live="polite" className="min-w-0 flex-1 truncate font-semibold tabular-nums">
          {summary}
        </p>
        <Button variant="icon" type="button" aria-label="Thu gọn" title="Thu gọn" onClick={() => setTrayMinimized(true)}>
          <ChevronDown className="size-4" />
        </Button>
        <Button
          variant="icon"
          type="button"
          aria-label={reading.length > 0 ? 'Ẩn các file đã xong' : 'Đóng'}
          title={reading.length > 0 ? 'Ẩn các file đã xong' : 'Đóng'}
          disabled={finished.length === 0}
          onClick={() => dismissUploads(finished)}
        >
          <X className="size-4" />
        </Button>
      </header>
      <ul className="max-h-[min(60vh,28rem)] divide-y divide-slate-100 overflow-y-auto">
        {visible.map((j) => {
          const kind = kindOf(j);
          if (kind === 'partner' && uploadedFile(j.id)) {
            return (
              <PartnerPickCard
                key={j.id}
                file={uploadedFile(j.id)!}
                // Máy chủ nói rõ lý do (không nhận ra, gần giống hoặc trùng mã với nhà cung cấp đã có)
                reason={j.error || 'Không nhận ra đại lý từ tên file hay nội dung.'}
                busy={upload.isPending}
                onSend={(partnerId) => void sendWithPartner(j, partnerId)}
                onDrop={() => dismissUploads([j.id])}
                compact
              />
            );
          }
          return (
            <li key={j.id} className="flex items-center gap-3 px-4 py-3">
              {ICON[kind]}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-slate-900" title={j.filename}>
                  {j.filename.normalize('NFC')}
                </p>
                <p className={`text-xs tabular-nums ${kind === 'failed' ? 'text-rose-700' : kind === 'noAi' || kind === 'partner' ? 'text-amber-800' : 'text-slate-500'}`}>
                  {describe(j, now)}
                  {kind === 'partner' ? ' · tải lại trang nên phải chọn file lại' : ''}
                </p>
              </div>
              {(kind === 'done' || kind === 'noAi') && j.result && (
                <Button
                  variant="secondary"
                  size="1"
                  type="button"
                  onClick={() => {
                    onOpen(j.result!.batchId);
                    if (kind === 'done') dismissUploads([j.id]);
                  }}
                >
                  Mở
                </Button>
              )}
              {(kind === 'failed' || kind === 'partner') && (
                <Button variant="link" size="1" type="button" onClick={() => dismissUploads([j.id])}>
                  Bỏ
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
