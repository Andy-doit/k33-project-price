'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, Select } from '@/components/ui';
import { useAnswerClarificationMutation } from '@/hooks/usePricingQueries';
import { fetchApi } from '@/lib/api-client';
import type { ClarificationQuestionItem, ToastNotice } from '@/types/pricing';

export type TaxCategory = 'FUEL' | 'VAT';

type Mode = '' | 'INCLUDED' | 'EXCL' | 'HOLD';
interface Choice {
  mode: Mode;
  rate: string;
}

const NAME: Record<TaxCategory, string> = { FUEL: 'phụ phí xăng dầu', VAT: 'VAT' };

/** Sheet file đã ghi "chưa gồm" thì chọn sẵn, chỉ còn thiếu mức. */
const initial = (q: ClarificationQuestionItem): Choice => ({
  mode: q.question_vi.includes('ghi giá chưa gồm') ? 'EXCL' : '',
  rate: '',
});

const rateOf = (c: Choice) => Number(c.rate.replace(',', '.'));
const rateOk = (c: Choice) => Number.isFinite(rateOf(c)) && rateOf(c) >= 0 && rateOf(c) <= 100;
/** Đã gõ mức nhưng mức sai (chữ, âm, quá 100): phải báo, không chỉ khóa nút */
const isBadRate = (c: Choice) => c.mode === 'EXCL' && c.rate.trim() !== '' && !rateOk(c);
const isFilled = (c: Choice) =>
  c.mode === 'INCLUDED' || c.mode === 'HOLD' || (c.mode === 'EXCL' && c.rate.trim() !== '' && rateOk(c));

/** Một câu hỏi chung cho mọi sheet còn thiếu; mỗi sheet vẫn một mức riêng, chỉ ghi khi bấm Xác nhận. */
export function TaxBatchPanel({
  batchId,
  category,
  questions,
  onNotify,
}: {
  batchId: string;
  category: TaxCategory;
  questions: ClarificationQuestionItem[];
  onNotify: (notice: ToastNotice) => void;
}) {
  const answer = useAnswerClarificationMutation();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [text, setText] = useState('');
  const [common, setCommon] = useState<Choice>({ mode: '', rate: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const split = useMutation({
    mutationFn: () =>
      fetchApi<{ rows: Array<{ sheet: string; status: 'INCLUDED' | 'EXCL'; rate_percent: number }> }>(
        `/api/v1/intake/batches/${batchId}/clarifications/tax-preview`,
        { method: 'POST', body: JSON.stringify({ category, text }) },
      ),
  });

  const choiceOf = (q: ClarificationQuestionItem) => choices[q.id] ?? initial(q);
  const set = (q: ClarificationQuestionItem, next: Partial<Choice>) =>
    setChoices((all) => ({ ...all, [q.id]: { ...(all[q.id] ?? initial(q)), ...next } }));
  const ready = questions.filter((q) => isFilled(choiceOf(q)));
  const badSheets = questions.filter((q) => isBadRate(choiceOf(q))).map((q) => q.target_sheet || '');
  const saysExcluded = questions.filter((q) => initial(q).mode === 'EXCL');
  const key = category === 'FUEL' ? 'fuel' : 'vat';
  /** Đáp án người duyệt đã chọn ở file trước của cùng đại lý, cho sheet cùng tên */
  const previousOf = (q: ClarificationQuestionItem) => q.suggested_options.find((o) => o.label.includes('giống lần trước'));
  const withPrevious = questions.filter((q) => previousOf(q));
  const usePrevious = (q: ClarificationQuestionItem) => {
    const payload = previousOf(q)?.payload as Record<string, unknown> | undefined;
    if (!payload) return;
    set(q, { mode: payload[`${key}_status`] as Mode, rate: String(payload[`${key}_rate_percent`] ?? '') });
  };
  // Chỉ điền vào bảng; người duyệt xem lại rồi mới bấm Xác nhận
  const usePreviousAll = () => withPrevious.forEach(usePrevious);

  // Chỉ điền vào bảng; sheet file đã ghi "chưa gồm" không bị đổi thành "đã gồm"
  const setEvery = (next: Partial<Choice>) => {
    const merged = { ...common, ...next };
    setCommon(merged);
    for (const q of questions) {
      if (merged.mode === 'INCLUDED' && initial(q).mode === 'EXCL') continue;
      set(q, merged);
    }
  };

  const read = async () => {
    setError('');
    try {
      const { rows } = await split.mutateAsync();
      for (const row of rows) {
        const q = questions.find((item) => item.target_sheet === row.sheet);
        if (q) set(q, { mode: row.status, rate: row.status === 'EXCL' ? String(row.rate_percent) : '' });
      }
      if (rows.length === 0) setError('Không thấy sheet và mức nào trong câu này. Hãy chọn trong bảng.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đọc được câu này.');
    }
  };

  const save = async () => {
    setError('');
    setSaving(true);
    let done = 0;
    try {
      for (const q of ready) {
        const choice = choiceOf(q);
        await answer.mutateAsync({
          batchId,
          questionId: q.id,
          ...(choice.mode === 'HOLD'
            ? { selected_option_value: 'FUEL_HOLD' }
            : { payload: { [`${key}_status`]: choice.mode, [`${key}_rate_percent`]: choice.mode === 'EXCL' ? rateOf(choice) : 0 } }),
        });
        done += 1;
      }
      onNotify({ type: 'success', message: `Đã ghi ${NAME[category]} cho ${done} sheet.` });
    } catch (err) {
      setError(`Dừng sau ${done}/${ready.length} sheet: ${err instanceof Error ? err.message : 'không ghi được.'}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="text-sm font-semibold text-slate-900">
        {questions.length} sheet chưa có mức {NAME[category]}. Mỗi sheet là bao nhiêu?
      </div>

      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) void read();
        }}
      >
        <Input
          aria-label={`Gõ mức ${NAME[category]} cho nhiều sheet`}
          className="min-w-[16rem] flex-1"
          value={text}
          maxLength={600}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ví dụ: US 10%, AU 8%, còn lại đã gồm"
        />
        <Button variant="secondary" type="submit" disabled={!text.trim() || split.isPending}>
          {split.isPending ? 'Đang đọc…' : 'Điền vào bảng'}
        </Button>
      </form>

      {withPrevious.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-blue-950">
          <span className="flex-1">
            {withPrevious.length}/{questions.length} sheet đã có đáp án ở file trước của đại lý này. Điền vào bảng để xem lại, chưa ghi gì.
          </span>
          <Button variant="secondary" type="button" onClick={usePreviousAll}>
            Điền theo file trước ({withPrevious.length} sheet)
          </Button>
        </div>
      )}

      <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {questions.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 bg-slate-50 px-3 py-2">
            <span className="min-w-[9rem] flex-1 font-semibold text-slate-900">
              Tất cả sheet
              {common.mode === 'INCLUDED' && saysExcluded.length > 0 && (
                <span className="block font-normal text-slate-500">
                  Trừ {saysExcluded.length} sheet file ghi chưa gồm
                </span>
              )}
            </span>
            <Select
              aria-label="Cách tính cho tất cả sheet"
              value={common.mode}
              onChange={(e) => setEvery({ mode: e.target.value as Mode })}
            >
              <option value="">Chọn một lần</option>
              <option value="INCLUDED">Đã gồm trong giá</option>
              <option value="EXCL">Cộng thêm %</option>
              {category === 'FUEL' && <option value="HOLD">Chưa biết, giữ khóa</option>}
            </Select>
            <Input
              aria-label="Mức % cho tất cả sheet"
              className={isBadRate(common) ? 'w-20 border-rose-500' : 'w-20'}
              aria-invalid={isBadRate(common) || undefined}
              inputMode="decimal"
              disabled={common.mode !== 'EXCL'}
              value={common.rate}
              onChange={(e) => setEvery({ rate: e.target.value })}
              placeholder="%"
            />
          </div>
        )}
        {questions.map((q) => {
          const choice = choiceOf(q);
          const previous = q.suggested_options.find((o) => o.label.includes('giống lần trước'));
          const sheet = q.target_sheet || '';
          return (
            <div key={q.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="min-w-[9rem] flex-1 font-semibold text-slate-900">{sheet}</span>
              <Select
                aria-label={`Cách tính ${sheet}`}
                value={choice.mode}
                onChange={(e) => set(q, { mode: e.target.value as Mode })}
              >
                <option value="">Chưa chọn</option>
                <option value="INCLUDED">Đã gồm trong giá</option>
                <option value="EXCL">Cộng thêm %</option>
                {category === 'FUEL' && <option value="HOLD">Chưa biết, giữ khóa</option>}
              </Select>
              <Input
                aria-label={`Mức % ${sheet}`}
                className={isBadRate(choice) ? 'w-20 border-rose-500' : 'w-20'}
                aria-invalid={isBadRate(choice) || undefined}
                inputMode="decimal"
                disabled={choice.mode !== 'EXCL'}
                value={choice.rate}
                onChange={(e) => set(q, { rate: e.target.value })}
                placeholder="%"
              />
              {previous && (
                <Button
                  variant="link"
                  type="button"
                  onClick={() => usePrevious(q)}
                >
                  Dùng {previous.label}
                </Button>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="success" type="button" disabled={ready.length === 0 || saving} onClick={() => void save()}>
          {saving ? 'Đang ghi…' : `Xác nhận ${ready.length} sheet`}
        </Button>
        <span className="text-xs text-slate-500">Sheet để trống vẫn được hỏi tiếp.</span>
        {badSheets.length > 0 && (
          <span role="alert" className="font-semibold text-rose-700">
            Nhập mức % từ 0 đến 100, đúng số đại lý báo. Đang sai ở: {badSheets.slice(0, 3).join(', ')}
            {badSheets.length > 3 ? ` và ${badSheets.length - 3} sheet khác` : ''}.
          </span>
        )}
        {error && (
          <span role="alert" className="font-semibold text-rose-700">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}
