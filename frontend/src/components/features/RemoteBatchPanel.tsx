'use client';

import { useState } from 'react';
import { Button, Checkbox } from '@/components/ui';
import { useAnswerClarificationMutation } from '@/hooks/usePricingQueries';
import type { ClarificationQuestionItem, ToastNotice } from '@/types/pricing';
import { useConfirm } from '@/components/blocks/ConfirmDialog';

const feeOf = (q: ClarificationQuestionItem) => q.question_vi.match(/file ghi mức thu (.+)\. Duyệt/)?.[1] ?? 'xem câu gốc';
const zoneOf = (q: ClarificationQuestionItem) => q.question_key.split(':').slice(2).join(':');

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
    if (!(await confirm(`${approve ? 'Duyệt' : 'Giữ lại'} ${chosen.length} nhóm vùng xa đã chọn?`, { confirmLabel: approve ? 'Duyệt' : 'Giữ lại' }))) return;
    setError('');
    setSaving(true);
    let done = 0;
    try {
      for (const q of chosen) {
        await answer.mutateAsync({ batchId, questionId: q.id, selected_option_value: value });
        done += 1;
      }
      setPicked(new Set());
      onNotify({ type: 'success', message: `Đã ${approve ? 'duyệt' : 'giữ lại'} ${done} nhóm vùng xa.` });
    } catch (err) {
      setError(`Dừng sau ${done}/${chosen.length} nhóm: ${err instanceof Error ? err.message : 'không ghi được.'}`);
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
              <span className="block text-[11px] text-slate-500">{q.target_cell_or_ref}</span>
            </span>
            <strong className="tabular-nums text-slate-900">{feeOf(q)}</strong>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="success" type="button" disabled={chosen.length === 0 || saving} onClick={() => void save('APPROVE_AS_READ')}>
          Duyệt {chosen.length} nhóm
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
