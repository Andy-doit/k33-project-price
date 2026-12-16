'use client';

import { useEffect, useState } from 'react';
import { Button, Checkbox, Input, Select } from '@/components/ui';
import {
  useActivateBatchMutation,
  useApproveBatchMutation,
  useBatchSummary,
  useGeneratePartnerSkillMutation,
} from '@/hooks/usePricingQueries';
import { ReplaceWarning } from '@/components/features/intake-gate/ReplaceWarning';
import { loadReviewers, rememberReviewer, surchargeCounts } from '@/lib/assistant';
import type { AssistantSummary, ReplaceMode, ToastNotice } from '@/types/pricing';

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
  const { data: batchSummary } = useBatchSummary(summary.batch_id);
  const [reviewers, setReviewers] = useState<string[]>([]);
  const [reviewer, setReviewer] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [from, setFrom] = useState(summary.effective_from ?? '');
  const [to, setTo] = useState(summary.effective_to ?? '');
  const [mode, setMode] = useState<ReplaceMode>('REPLACE_SAME');
  const [error, setError] = useState('');

  useEffect(() => {
    const names = loadReviewers();
    setReviewers(names);
    setReviewer((cur) => cur || names[0] || '');
  }, []);

  const approved = summary.batch_status === 'APPROVED';
  const busy = approve.isPending || activate.isPending;
  const datesOk = !from || !to || to >= from;
  const canSubmit = reviewer.trim().length > 0 && agreed && datesOk && !busy;
  const counts = surchargeCounts(batchSummary?.mandatory_surcharges);

  const run = async () => {
    setError('');
    const name = reviewer.trim();
    rememberReviewer(name);
    const dates = { effectiveFrom: from || undefined, effectiveTo: to || undefined };
    try {
      if (!approved) {
        await approve.mutateAsync({ batchId: summary.batch_id, replaceMode: mode, ...dates, reviewerName: name });
        // Ghi nhớ cách trả lời cho file sau của đại lý; lỗi ở đây không chặn việc áp dụng
        saveSkill.mutate({ batchId: summary.batch_id, created_by: name }, { onError: () => undefined });
      }
      const res = await activate.mutateAsync({ batchId: summary.batch_id, replaceMode: mode, ...dates, reviewerName: name });
      onNotify({ type: 'success', message: res.handoff_message });
      onActivated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không duyệt được.');
    }
  };

  const rows: Array<[string, number, boolean]> = [
    ['Dòng giá sẽ dùng để báo giá', summary.total_items, false],
    ['Phụ phí đã duyệt', counts.approved, false],
    ['Khoản giữ lại, không dùng để báo giá', counts.held, counts.held > 0],
    ['Phụ phí "duyệt khi cần", chưa duyệt', counts.needReview, counts.needReview > 0],
  ];

  return (
    <div className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-3 text-sm">
      <p className="text-base font-bold text-slate-900">{approved ? 'Đã duyệt, còn bước áp dụng' : 'Đủ điều kiện duyệt'}</p>
      <dl className="divide-y divide-emerald-100 rounded-lg border border-emerald-200 bg-white">
        {rows.map(([label, value, warn]) => (
          <div key={label} className="flex items-center justify-between gap-3 px-3 py-1.5">
            <dt className="text-slate-700">{label}</dt>
            <dd className={`font-bold tabular-nums ${warn ? 'text-amber-700' : 'text-slate-900'}`}>{value.toLocaleString('vi-VN')}</dd>
          </div>
        ))}
      </dl>
      {(counts.held > 0 || counts.needReview > 0) && (
        <p className="text-xs text-slate-600">Khoản giữ lại và phụ phí chưa duyệt sẽ không được cộng vào giá. Muốn duyệt thì mở màn chi tiết.</p>
      )}

      {!approved && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs text-slate-700">
              Áp dụng từ (trống = hôm nay)
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-700">
              Hết hạn (trống = tới khi có bản mới)
              <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          {!datesOk && (
            <p role="alert" className="text-xs font-semibold text-rose-700">
              Ngày hết hạn phải sau ngày áp dụng.
            </p>
          )}
          <label className="flex flex-col gap-1 text-xs text-slate-700">
            Bảng cũ của đại lý này
            <Select value={mode} onChange={(e) => setMode(e.target.value as ReplaceMode)} aria-label="Bảng cũ của đại lý này">
              <option value="REPLACE_SAME">Thay bảng cũ cùng dịch vụ</option>
              <option value="REPLACE_ALL">Thay mọi bảng của đại lý này</option>
              <option value="KEEP_OLD">Giữ song song bảng cũ</option>
            </Select>
          </label>
          <ReplaceWarning batchId={summary.batch_id} mode={mode} />
        </>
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
