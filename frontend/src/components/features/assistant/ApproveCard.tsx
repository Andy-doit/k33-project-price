'use client';

import { useEffect, useState } from 'react';
import { Button, Checkbox, Input } from '@/components/ui';
import {
  useActivateBatchMutation,
  useApproveBatchMutation,
  useGeneratePartnerSkillMutation,
  useReplacePreview,
} from '@/hooks/usePricingQueries';
import { loadReviewers, rememberReviewer } from '@/lib/assistant';
import { formatPlainDate } from '@/lib/datetime';
import type { AssistantSummary, ToastNotice } from '@/types/pricing';

interface Props {
  summary: AssistantSummary;
  onNotify: (notice: ToastNotice) => void;
  onActivated: () => void;
}

/**
 * Duyệt và áp dụng trong một bước: ghi tên người duyệt, cam kết, rồi máy chủ kiểm lại toàn bộ điều kiện.
 * Duyệt xong mà áp dụng lỗi thì bảng ở trạng thái "đã duyệt", bấm lại để áp dụng.
 */
export function ApproveCard({ summary, onNotify, onActivated }: Props) {
  const approve = useApproveBatchMutation();
  const activate = useActivateBatchMutation();
  const saveSkill = useGeneratePartnerSkillMutation();
  const { data: replace } = useReplacePreview(summary.batch_id);
  const [reviewers, setReviewers] = useState<string[]>([]);
  const [reviewer, setReviewer] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [from, setFrom] = useState(summary.effective_from ?? '');
  const [error, setError] = useState('');

  useEffect(() => {
    const names = loadReviewers();
    setReviewers(names);
    setReviewer((cur) => cur || names[0] || '');
  }, []);

  const approved = summary.batch_status === 'APPROVED';
  const busy = approve.isPending || activate.isPending;
  const canSubmit = reviewer.trim().length > 0 && agreed && !busy;

  const run = async () => {
    setError('');
    const name = reviewer.trim();
    rememberReviewer(name);
    try {
      if (!approved) {
        await approve.mutateAsync({ batchId: summary.batch_id, replaceMode: 'REPLACE_SAME', effectiveFrom: from || undefined, reviewerName: name });
        // Ghi nhớ cách trả lời cho file sau của đại lý; lỗi ở đây không chặn việc áp dụng
        saveSkill.mutate({ batchId: summary.batch_id, created_by: name }, { onError: () => undefined });
      }
      const res = await activate.mutateAsync({ batchId: summary.batch_id, replaceMode: 'REPLACE_SAME', effectiveFrom: from || undefined, reviewerName: name });
      onNotify({ type: 'success', message: res.handoff_message });
      onActivated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không duyệt được.');
    }
  };

  const replacing = replace?.same ?? [];

  return (
    <div className="max-w-[92%] space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-3 text-sm">
      <p className="text-base font-bold text-slate-900">{approved ? 'Đã duyệt, còn bước áp dụng' : 'Đủ điều kiện duyệt'}</p>
      <ul className="list-disc space-y-1 pl-5 text-slate-800">
        <li>
          {summary.total_items.toLocaleString('vi-VN')} giá · {summary.sheet_count} sheet
        </li>
        <li>
          {replacing.length > 0
            ? `Thay bảng đang dùng: ${replacing.slice(0, 3).join(', ')}${replacing.length > 3 ? ` và ${replacing.length - 3} bảng khác` : ''}`
            : 'Không thay bảng nào đang dùng (đại lý hoặc dịch vụ mới)'}
        </li>
        {summary.effective_to && <li>Hết hạn {formatPlainDate(summary.effective_to)}</li>}
      </ul>
      {!approved && (
        <label className="flex max-w-[14rem] flex-col gap-1 text-xs text-slate-700">
          Áp dụng từ ngày (trống = hôm nay)
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
      )}
      <label className="flex max-w-[20rem] flex-col gap-1 text-xs text-slate-700">
        Người duyệt
        <Input
          value={reviewer}
          onChange={(e) => setReviewer(e.target.value)}
          list="k33-reviewers"
          maxLength={120}
          placeholder="Gõ tên của bạn"
          required
        />
        <datalist id="k33-reviewers">
          {reviewers.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </label>
      <label className="flex cursor-pointer items-start gap-2 text-slate-800">
        <Checkbox checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>Tôi đã kiểm tra và chịu trách nhiệm về bảng giá này.</span>
      </label>
      <Button variant="success" size="3" type="button" disabled={!canSubmit} onClick={() => void run()}>
        {busy ? 'Đang duyệt…' : approved ? 'Áp dụng bảng giá' : 'Duyệt & áp dụng'}
      </Button>
      {error && (
        <p role="alert" className="text-xs font-semibold text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}
