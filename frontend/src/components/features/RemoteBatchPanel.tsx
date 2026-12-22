'use client';

import { useState } from 'react';
import { Button, Checkbox } from '@/components/ui';
import { useAnswerClarificationMutation } from '@/hooks/usePricingQueries';
import type { ClarificationQuestionItem, ToastNotice } from '@/types/pricing';
import { useConfirm } from '@/components/blocks/ConfirmDialog';

const feeOf = (q: ClarificationQuestionItem) => q.question_vi.match(/file ghi mức thu (.+)\. Duyệt/)?.[1] ?? 'xem câu gốc';
const zoneOf = (q: ClarificationQuestionItem) => q.question_key.split(':').slice(2).join(':');
/** Nhóm còn mã chưa đọc được số tiền thì máy chủ chỉ cho giữ lại, không cho duyệt */
const canApprove = (q: ClarificationQuestionItem) => q.suggested_options.some((o) => o.value === 'APPROVE_AS_READ');

/** Các nhóm vùng xa đã đọc được số tiền: đối chiếu và chốt một lần. Không tích sẵn dòng nào. */
export function RemoteBatchPanel({
  batchId,
  questions,
  onNotify,
}: {
  batchId: string;
  questions: ClarificationQuestionItem[];
  onNotify: (notice: ToastNotice) => void;
}) {
  const confirm = useConfirm();
  const answer = useAnswerClarificationMutation();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const chosen = questions.filter((q) => picked.has(q.id));
  const approvable = chosen.filter(canApprove);
  const holdOnly = chosen.length - approvable.length;

  const setMany = (ids: string[], on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const save = async (value: 'APPROVE_AS_READ' | 'HOLD_RULE') => {
    const approve = value === 'APPROVE_AS_READ';
    const targets = approve ? approvable : chosen;
    const skippedNote = approve && holdOnly > 0 ? `\n${holdOnly} nhóm chưa đọc đủ số tiền nên không duyệt được, giữ nguyên để xử lý riêng.` : '';
    if (!(await confirm(`${approve ? 'Duyệt' : 'Giữ lại'} ${targets.length} nhóm vùng xa đã chọn?${skippedNote}`, { confirmLabel: approve ? 'Duyệt' : 'Giữ lại' }))) return;
    setError('');
    setSaving(true);
    let done = 0;
    try {
      for (const q of targets) {
        await answer.mutateAsync({ batchId, questionId: q.id, selected_option_value: value });
        done += 1;
      }
      // Nhóm không duyệt được vẫn để tích, người dùng thấy ngay còn nhóm nào
      setPicked(new Set(approve ? chosen.filter((q) => !canApprove(q)).map((q) => q.id) : []));
      const rest = approve && holdOnly > 0 ? ` Còn ${holdOnly} nhóm chưa đủ số tiền: chỉ giữ lại được.` : '';
      onNotify({ type: 'success', message: `Đã ${approve ? 'duyệt' : 'giữ lại'} ${done} nhóm vùng xa.${rest}` });
    } catch (err) {
      setError(`Dừng sau ${done}/${targets.length} nhóm: ${err instanceof Error ? err.message : 'không ghi được.'}`);
    } finally {
      setSaving(false);
    }
  };

  const ids = questions.map((q) => q.id);
  return (
    <div className="space-y-3">
      <div className="text-sm font-semibold text-slate-900">
        {questions.length} nhóm vùng xa: số tiền đọc từ file đã đúng chưa?
      </div>
      <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        <label className="flex items-center gap-2 bg-slate-100 px-3 py-1.5 font-bold">
          <Checkbox checked={ids.every((id) => picked.has(id))} onChange={(e) => setMany(ids, e.target.checked)} />
          Chọn cả {ids.length} nhóm
        </label>
        {questions.map((q) => (
          <label key={q.id} className="flex flex-wrap items-center gap-2 px-3 py-2 hover:bg-slate-50">
            <Checkbox checked={picked.has(q.id)} onChange={(e) => setMany([q.id], e.target.checked)} />
            <span className="min-w-[9rem] flex-1">
              <span className="block font-semibold text-slate-900">
                {q.target_sheet} · {zoneOf(q)}
              </span>
              <span className="block text-[11px] text-slate-500">
                {q.target_cell_or_ref}
                {!canApprove(q) && <span className="ml-1 font-semibold text-amber-800">· chưa đủ số tiền, chỉ giữ lại được</span>}
              </span>
            </span>
            <strong className="tabular-nums text-slate-900">{feeOf(q)}</strong>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="success" type="button" disabled={approvable.length === 0 || saving} onClick={() => void save('APPROVE_AS_READ')}>
          Duyệt {approvable.length} nhóm
        </Button>
        <Button variant="secondary" type="button" disabled={chosen.length === 0 || saving} onClick={() => void save('HOLD_RULE')}>
          Giữ lại {chosen.length} nhóm
        </Button>
        {saving && <span role="status">Đang ghi…</span>}
        {error && (
          <span role="alert" className="font-semibold text-rose-700">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}
