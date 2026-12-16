'use client';

import { useState } from 'react';
import { Button } from '@/components/ui';
import { useFindingReviewMutation } from '@/hooks/usePricingQueries';
import { ANSWER_IN_STEP1 } from '@/components/features/FindingsPanel';
import type { BatchSummaryResponse, ToastNotice } from '@/types/pricing';

type Finding = NonNullable<BatchSummaryResponse['validator_findings']>[number];

interface Props {
  batchId: string;
  findings: Finding[];
  /** Mở bảng giá ở sheet đó, chỉ vào ô của cảnh báo */
  onShowSheet: (sheet: string, cell?: string) => void;
  onOpenDetail: () => void;
  onNotify: (notice: ToastNotice) => void;
}

const SHOWN_LINES = 4;

/**
 * Giá khác bản đang dùng và cảnh báo phải xác nhận. Người dùng đối chiếu với file gốc
 * rồi bấm "Khớp file" cho từng sheet: đúng thao tác của màn chi tiết, máy chủ kiểm lại khi duyệt.
 */
export function FindingsCard({ batchId, findings, onShowSheet, onOpenDetail, onNotify }: Props) {
  const review = useFindingReviewMutation();
  const [error, setError] = useState('');
  if (findings.length === 0) return null;

  const confirm = async (f: Finding) => {
    setError('');
    try {
      await review.mutateAsync({ batchId, keys: [f.key], done: true });
      onNotify({ type: 'success', message: `Đã xác nhận: ${f.sheetName || f.titleVi}` });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không ghi được xác nhận.');
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-sm">
      <p className="font-semibold text-slate-900">
        Cần anh/chị đối chiếu {findings.length} chỗ với file gốc rồi xác nhận
      </p>
      <ul className="space-y-2.5">
        {findings.map((f) => {
          const lines = f.detailVi.split('; ');
          const inStep1 = ANSWER_IN_STEP1.has(f.code);
          return (
            <li key={f.key} className="space-y-1.5 rounded-lg border border-amber-200 bg-white px-3 py-2.5">
              <div className="font-semibold text-slate-900">
                {f.sheetName ? `${f.sheetName} · ` : ''}
                {f.titleVi}
              </div>
              <ul className="space-y-0.5 text-xs text-slate-700 tabular-nums">
                {lines.slice(0, SHOWN_LINES).map((line) => (
                  <li key={line}>{line}</li>
                ))}
                {lines.length > SHOWN_LINES && <li className="text-slate-500">… và {lines.length - SHOWN_LINES} dòng nữa (xem ở bảng bên phải)</li>}
              </ul>
              <div className="flex flex-wrap gap-2 pt-1">
                {inStep1 ? (
                  <Button variant="secondary" type="button" onClick={onOpenDetail}>
                    Trả lời ở màn chi tiết ↗
                  </Button>
                ) : (
                  <Button variant="primary" type="button" disabled={review.isPending} onClick={() => void confirm(f)}>
                    Khớp file, xác nhận
                  </Button>
                )}
                {f.sheetName && (
                  <Button variant="secondary" type="button" onClick={() => onShowSheet(f.sheetName, f.cellAddress || undefined)}>
                    Xem trong bảng
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-slate-600">Giá nào sai thì sửa ở màn chi tiết trước, rồi mới xác nhận.</p>
      {error && (
        <p role="alert" className="text-xs font-semibold text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}
