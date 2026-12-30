'use client';

import { useRef, useState } from 'react';
import { formatPlainDate } from '@/lib/datetime';
import { Button, Input, Select } from '@/components/ui';
import {
  useActivateBatchMutation,
  useApproveBatchMutation,
  useBatchSummary,
  useGeneratePartnerSkillMutation,
} from '@/hooks/usePricingQueries';
import { ReplaceWarning } from '@/components/features/intake-gate/ReplaceWarning';
import { rememberReviewer, surchargeCounts } from '@/lib/assistant';
import { ReviewerFields } from '@/components/blocks/ReviewerFields';
import { RememberAnswersField } from '@/components/blocks/RememberAnswersField';
import type { AssistantSummary, ReplaceMode, ToastNotice } from '@/types/pricing';

interface Props {
  summary: AssistantSummary;
  onNotify: (notice: ToastNotice) => void;
  onActivated: () => void;
  /** Sheet có câu "Chưa rõ – hỏi đại lý": duyệt xong vẫn khóa báo giá tới khi sửa câu trả lời */
  lockedSheets?: string[];
  /** Trong số đó, sheet có câu PPXD/VAT/tỷ giá chờ đại lý: duyệt rồi không sửa được, phải nạp lại file */
  reuploadSheets?: string[];
}

/**
 * Duyệt và áp dụng trong một bước: ghi tên người duyệt, cam kết, rồi máy chủ kiểm lại toàn bộ điều kiện.
 * Duyệt xong mà áp dụng lỗi thì bảng ở trạng thái "đã duyệt": sửa ngày hoặc cách thay rồi bấm lại để áp dụng.
 */
export function ApproveCard({ summary, onNotify, onActivated, lockedSheets = [], reuploadSheets = [] }: Props) {
  const approve = useApproveBatchMutation();
  const activate = useActivateBatchMutation();
  const saveSkill = useGeneratePartnerSkillMutation();
  const { data: batchSummary } = useBatchSummary(summary.batch_id);
  const [reviewer, setReviewer] = useState('');
  const [agreed, setAgreed] = useState(false);
  // Mặc định bật: đại lý gửi file sau (vd. bảng HN sau HCM) không phải trả lời lại từ đầu
  const [remember, setRemember] = useState(true);
  const [from, setFrom] = useState(summary.effective_from ?? '');
  const [to, setTo] = useState(summary.effective_to ?? '');
  const [mode, setMode] = useState<ReplaceMode>('REPLACE_SAME');
  const [error, setError] = useState('');
  // isPending đổi trễ một nhịp; bấm đúp vẫn lọt lần hai nếu chỉ dựa vào nút bị khoá
  const running = useRef(false);

  const approved = summary.batch_status === 'APPROVED';
  const busy = approve.isPending || activate.isPending;
  const datesOk = !from || !to || to >= from;
  const canSubmit = reviewer.trim().length > 0 && agreed && datesOk && !busy;
  const counts = surchargeCounts(batchSummary?.mandatory_surcharges);

  const run = async () => {
    if (running.current) return;
    running.current = true;
    setError('');
    const name = reviewer.trim();
    rememberReviewer(name);
    const dates = { effectiveFrom: from || undefined, effectiveTo: to || undefined };
    try {
      if (!approved) {
        await approve.mutateAsync({ batchId: summary.batch_id, replaceMode: mode, ...dates, reviewerName: name });
        // Ghi nhớ cách trả lời cho file sau của đại lý; lỗi ở đây không chặn việc áp dụng
        saveSkill.mutate(
          { batchId: summary.batch_id, created_by: name, activate: remember },
          { onError: () => onNotify({ type: 'info', message: 'Đã duyệt, nhưng chưa ghi nhớ được câu trả lời cho file sau.' }) },
        );
      }
      // Vừa duyệt ở đây hoặc màn hình thấy "đã duyệt": người khác hẹn ngày trong lúc đó thì báo, không ghi đè
      const res = await activate.mutateAsync({ batchId: summary.batch_id, replaceMode: mode, ...dates, reviewerName: name, expectedStatus: 'APPROVED' });
      onNotify({ type: 'success', message: res.handoff_message });
      onActivated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không duyệt được.');
    } finally {
      running.current = false;
    }
  };

  const rows: Array<[string, number, boolean]> = [
    [lockedSheets.length > 0 ? 'Dòng giá trong bảng' : 'Dòng giá sẽ dùng để báo giá', summary.total_items, false],
    ['Phụ phí đã duyệt', counts.approved, false],
    ['Khoản giữ lại, không dùng để báo giá', counts.held, counts.held > 0],
    ['Phụ phí "duyệt khi cần", chưa duyệt', counts.needReview, counts.needReview > 0],
  ];

  return (
    <div className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm">
      <p className="text-base font-bold text-slate-900">{approved ? 'Đã duyệt, còn bước áp dụng' : 'Đủ điều kiện duyệt'}</p>
      <dl className="divide-y divide-emerald-100 rounded-lg border border-emerald-200 bg-white">
        {rows.map(([label, value, warn]) => (
          <div key={label} className="flex items-center justify-between gap-3 px-3 py-1.5">
            <dt className="text-slate-700">{label}</dt>
            <dd className={`font-bold tabular-nums ${warn ? 'text-amber-700' : 'text-slate-900'}`}>{value.toLocaleString('vi-VN')}</dd>
          </div>
        ))}
      </dl>
      {lockedSheets.length > 0 && (
        <p className="text-xs font-semibold text-amber-800">
          Sheet {lockedSheets.join(', ')} còn chờ đại lý trả lời: duyệt xong vẫn khóa báo giá, tới khi sửa câu trả lời ở sheet đó.
          {reuploadSheets.length > 0 &&
            ` Riêng câu PPXD, VAT hoặc tỷ giá của sheet ${reuploadSheets.join(', ')} không sửa được sau khi duyệt: muốn mở khóa phải tạo bản chỉnh sửa ở màn chi tiết rồi duyệt lại. Nếu đại lý sắp trả lời, nên chờ rồi hãy duyệt.`}
        </p>
      )}
      {(counts.held > 0 || counts.needReview > 0) && (
        <p className="text-xs text-slate-600">Khoản giữ lại và phụ phí chưa duyệt sẽ không được cộng vào giá. Muốn duyệt thì mở màn chi tiết.</p>
      )}

      {/* Đã duyệt mà áp dụng bị chặn (vd. file đang dùng mới hơn): vẫn phải sửa được ngày và cách thay */}
      <>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs text-slate-700">
              <span>Áp dụng từ (trống = hôm nay){from && <span className="font-semibold tabular-nums text-slate-900"> · {formatPlainDate(from)}</span>}</span>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-700">
              <span>Hết hạn (trống = tới khi có bản mới){to && <span className="font-semibold tabular-nums text-slate-900"> · {formatPlainDate(to)}</span>}</span>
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
          <ReplaceWarning batchId={summary.batch_id} mode={mode} effectiveFrom={from} />
      </>

      {!approved && <RememberAnswersField checked={remember} onChange={setRemember} />}
      <ReviewerFields name={reviewer} onNameChange={setReviewer} agreed={agreed} onAgreedChange={setAgreed} />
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
