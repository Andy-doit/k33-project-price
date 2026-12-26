'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { useConfirm } from '@/components/blocks/ConfirmDialog';
import { useReparseBatchMutation } from '@/hooks/usePricingQueries';
import type { AiConfigStatus, BatchItem, ToastNotice } from '@/types/pricing';

interface Result {
  done: number;
  total: number;
  /** Lý do dừng (AI vẫn chưa đọc được, thường do key / hạn mức) hoặc các file lỗi */
  problems: string[];
  /** Đọc xong nhưng cần xem lại: chỗ sửa tay không áp lại được, AI chưa đọc hết sheet */
  notes: string[];
}

/** CSV không qua AI (chỉ có bảng số), đọc lại cũng vẫn là quy tắc: không đưa vào đây */
const EXCEL_FILE = /\.(xlsx|xlsm|xls)$/i;

/** Ảnh/PDF nạp lúc chưa có AI: 0 dòng giá, chờ AI đọc */
const imageWaiting = (b: BatchItem) => b.batch_status === 'AI_UNAVAILABLE' && !b.saving;

/** Excel nạp lúc chưa có AI: đã có giá đọc bằng quy tắc, AI chưa đọc ghi chú (cùng điều kiện dải báo ở Kiểm duyệt) */
const excelWaiting = (b: BatchItem) =>
  b.batch_status === 'PENDING_REVIEW' &&
  !b.saving &&
  b.ingestion_mode === 'RULE_ONLY_NO_AI' &&
  b.ai_status === 'MISSING_KEY' &&
  EXCEL_FILE.test(b.source_filename ?? '');

/**
 * File nạp lúc chưa có AI đang chờ: ảnh/PDF (chưa có giá) và Excel (mới đọc bằng quy tắc).
 * Khi AI đã bật và có key: cho AI đọc cả loạt, lần lượt từng file (máy chủ đọc một file một lúc), ảnh/PDF trước.
 * Excel đọc lại giữ câu đã trả lời, giá sửa tay và phụ phí đã duyệt nếu file vẫn ra đúng số cũ; chỗ không giữ được thì báo.
 */
export function AiWaitingCard({ batches, aiConfig, onNotify }: { batches: BatchItem[]; aiConfig?: AiConfigStatus; onNotify: (n: ToastNotice) => void }) {
  const reparse = useReparseBatchMutation();
  const confirm = useConfirm();
  const [progress, setProgress] = useState<{ index: number; total: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  // Đọc xong thì nút có thể biến mất (hết file chờ): đưa tiêu điểm sang dòng kết quả, không rơi về đầu trang
  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);
  const images = batches.filter(imageWaiting);
  const excels = batches.filter(excelWaiting);
  const waiting = [...images, ...excels];
  const aiReady = Boolean(aiConfig?.configured) && aiConfig?.enabled !== false;
  const running = progress !== null;

  // Đang đọc thì luôn hiện (danh sách file chờ ngắn dần trong lúc đọc)
  if (!running && !result && (!aiReady || waiting.length === 0)) return null;

  const name = (b: BatchItem) => b.source_filename || b.batch_code;
  const kinds = [images.length > 0 && `${images.length} ảnh/PDF`, excels.length > 0 && `${excels.length} Excel`].filter(Boolean).join(', ');
  const readAll = async () => {
    if (running) return;
    const list = waiting.slice();
    const excelCount = excels.length;
    const ok = await confirm(
      `Gửi ${list.length} file (${kinds}) cho AI đọc? Em đọc lần lượt từng file, mỗi file khoảng 15 giây tới vài phút tuỳ số sheet.` +
        (excelCount > 0
          ? '\n\nExcel: đọc lại sẽ dựng lại giá và phụ phí. Câu đã trả lời, giá sửa tay và phụ phí đã duyệt được giữ nếu file vẫn đọc ra đúng số cũ; chỗ nào đọc ra số khác sẽ được báo để sửa lại.'
          : ''),
      { confirmLabel: `Cho AI đọc ${list.length} file`, danger: excelCount > 0 },
    );
    if (!ok) return;
    setResult(null);
    let done = 0;
    const problems: string[] = [];
    const notes: string[] = [];
    for (let i = 0; i < list.length; i++) {
      setProgress({ index: i + 1, total: list.length });
      try {
        const res = await reparse.mutateAsync(list[i].id);
        if (res.ingestionMode === 'AI_UNAVAILABLE' || res.aiUsed === false) {
          // AI vẫn không đọc được (key sai, hết hạn mức...): các file sau cũng sẽ vậy, dừng lại
          problems.push(`${name(list[i])}: ${res.aiWarning || 'AI vẫn chưa đọc được file.'} Em dừng lại, kiểm tra mục "Cài đặt AI" rồi bấm lại.`);
          break;
        }
        done += 1;
        if (res.skippedEdits?.length) {
          notes.push(`${name(list[i])}: ${res.skippedEdits.length} chỗ đã sửa / đã duyệt không áp lại được vì file đọc ra số khác. Mở bảng để sửa lại.`);
        }
        if (res.aiWarning) notes.push(`${name(list[i])}: ${res.aiWarning}`);
      } catch (err) {
        problems.push(`${name(list[i])}: ${err instanceof Error ? err.message : 'không đọc lại được'}`);
      }
    }
    setProgress(null);
    setResult({ done, total: list.length, problems, notes });
    onNotify(
      problems.length
        ? { type: 'error', message: `AI đọc xong ${done}/${list.length} file. ${problems.length} file chưa đọc được, xem chi tiết ở màn Trợ lý.` }
        : notes.length
        ? { type: 'info', message: `AI đã đọc ${done} file. ${notes.length} chỗ cần xem lại, chi tiết ở màn Trợ lý.` }
        : { type: 'success', message: `AI đã đọc ${done} file. Mở từng bảng để trả lời câu hỏi rồi duyệt.` },
    );
  };

  return (
    <section className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-slate-800">
      {(running || (aiReady && waiting.length > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0">
            {progress ? (
              <>
                <b>{progress.total} file</b> nạp lúc chưa có AI đang được AI đọc.
              </>
            ) : (
              <>
                <b>{waiting.length} file</b> nạp lúc chưa có AI ({kinds}):
                {images.length > 0 && ' ảnh/PDF chưa có giá'}
                {images.length > 0 && excels.length > 0 && ','}
                {excels.length > 0 && ' Excel mới đọc bằng quy tắc, AI chưa đọc ghi chú'}. AI đã sẵn sàng, file gốc vẫn còn, không cần nạp lại.
              </>
            )}
          </p>
          {/* Không dùng disabled: nút đang có tiêu điểm mà bị khoá thì tiêu điểm rơi về đầu trang */}
          <Button variant="dark" type="button" aria-disabled={running} className={running ? 'opacity-60' : undefined} onClick={() => void readAll()}>
            {progress ? `Đang đọc ${progress.index}/${progress.total}…` : `Cho AI đọc cả ${waiting.length} file`}
          </Button>
        </div>
      )}
      <div role="status" className="empty:hidden">
        {progress && <p className="mt-2 text-xs text-slate-600 tabular-nums">AI đang đọc file {progress.index}/{progress.total}. Anh/chị cứ làm việc khác, đừng đóng trang.</p>}
        {result && (
          <div className="mt-2 space-y-1 text-xs">
            <p ref={resultRef} tabIndex={-1} className="font-semibold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
              AI đã đọc {result.done}/{result.total} file.{result.done > 0 ? ' Các bảng vừa đọc nằm trong danh sách dưới, mở từng bảng để trả lời câu hỏi rồi duyệt.' : ''}
            </p>
            {result.problems.map((p) => (
              <p key={p} className="text-rose-800">{p}</p>
            ))}
            {result.notes.map((p) => (
              <p key={p} className="text-amber-900">{p}</p>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
