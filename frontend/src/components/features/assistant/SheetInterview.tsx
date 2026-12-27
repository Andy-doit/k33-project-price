'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { useAnswerManyMutation } from '@/hooks/usePricingQueries';
import {
  copyFrom,
  defaultChoice,
  isAskSupplier,
  isComplete,
  kindOf,
  similarSheet,
  toAnswer,
  type Choice,
  type Interview,
  type SheetStep,
  holdValue,
  taxSourceRef,
} from '@/lib/interview';
import { answerText } from '@/lib/assistant';
import type { ClarificationQuestionItem, RuleAnswer, SheetRulesView, ToastNotice } from '@/types/pricing';
import { QuestionCard } from './QuestionCard';

type Q = ClarificationQuestionItem;

const STATUS: Record<SheetStep['status'], { dot: string; tone: string; text: (s: SheetStep) => string }> = {
  DONE: { dot: 'bg-emerald-500', tone: 'text-emerald-800', text: () => 'Xong' },
  OPEN: { dot: 'bg-amber-500', tone: 'text-amber-800', text: (s) => `Cần trả lời (${s.open.length})` },
  WAITING_SUPPLIER: { dot: 'bg-slate-400', tone: 'text-slate-700', text: () => 'Chờ đại lý' },
};

interface Props {
  batchId: string;
  interview: Interview;
  rules: SheetRulesView | undefined;
  /** Bảng đã duyệt: chỉ còn chốt quy tắc của sheet đang chờ đại lý hoặc đang khóa */
  editable: boolean;
  onNotify: (notice: ToastNotice) => void;
}

/**
 * Trả lời theo từng sheet: mỗi sheet một vòng (VAT/PPXD, quy tắc tính giá, ô cần đối chiếu).
 * Câu chọn nhanh chỉ ghi khi bấm "Xác nhận và tiếp tục"; câu cần xem ô gốc ghi ngay ở thẻ của nó.
 * Gợi ý là của hệ thống (lần xác nhận trước), không phải AI.
 */
export function SheetInterview({ batchId, interview, rules, editable, onNotify }: Props) {
  const many = useAnswerManyMutation();
  const [error, setError] = useState('');
  const sheets = editable ? interview.sheets : interview.sheets.filter((s) => s.locked || s.status === 'WAITING_SUPPLIER');
  const firstOpen = sheets.find((s) => s.status === 'OPEN')?.sheet ?? '';
  const [openSheet, setOpenSheet] = useState<string | null>(null);
  const current = openSheet ?? firstOpen;
  if (sheets.length === 0) return null;

  const submit = async (answers: RuleAnswer[], done: string) => {
    setError('');
    try {
      const res = await many.mutateAsync({ batchId, answers });
      if (res.failed.length > 0) {
        setError(`Chưa ghi được ${res.failed.length} câu: ${res.failed[0].message}`);
        return false;
      }
      onNotify({ type: 'success', message: done });
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không ghi được câu trả lời.');
      return false;
    }
  };

  const suggested = editable ? (rules?.suggested_answers ?? []) : [];
  const showNew = sheets.some((s) => !s.isNew);
  const locked = sheets.filter((s) => s.locked).length;
  const next = (after: string) => {
    const i = sheets.findIndex((s) => s.sheet === after);
    return [...sheets.slice(i + 1), ...sheets.slice(0, i)].find((s) => s.status === 'OPEN')?.sheet ?? '';
  };

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm" aria-label="Trả lời theo sheet">
      <div className="space-y-1">
        <p className="font-semibold text-slate-900">
          Từng sheet · {sheets.filter((s) => s.status !== 'OPEN').length}/{sheets.length} sheet xong
        </p>
        <p className="text-xs text-slate-600">
          Mỗi sheet vài câu. Chọn xong bấm "Xác nhận và tiếp tục" để sang sheet kế. Gợi ý do hệ thống lấy từ lần xác nhận trước, không phải AI.
        </p>
        {locked > 0 && <p className="text-xs font-semibold text-amber-900">{locked} sheet mới đang khóa báo giá cho tới khi chốt xong quy tắc.</p>}
      </div>

      {suggested.length > 0 && (
        <Button
          variant="primary"
          type="button"
          disabled={many.isPending}
          onClick={() => void submit(suggested, `Đã xác nhận ${suggested.length} gợi ý.`)}
        >
          Xác nhận {suggested.length} gợi ý{rules?.source_label ? ` ${rules.source_label}` : ''}
        </Button>
      )}

      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {sheets.map((s) => (
          <SheetRow
            key={s.sheet}
            batchId={batchId}
            step={s}
            similar={s.status === 'OPEN' ? similarSheet(s, sheets) : null}
            open={current === s.sheet}
            showNew={showNew}
            editable={editable}
            busy={many.isPending}
            onToggle={() => setOpenSheet(current === s.sheet ? '' : s.sheet)}
            onSubmit={async (answers, done) => {
              if (await submit(answers, done)) setOpenSheet(next(s.sheet));
            }}
            onNotify={onNotify}
          />
        ))}
      </ul>

      {error && (
        <p role="alert" className="text-xs font-semibold text-rose-700">
          {error}
        </p>
      )}
    </section>
  );
}

interface RowProps {
  batchId: string;
  step: SheetStep;
  similar: SheetStep | null;
  open: boolean;
  showNew: boolean;
  editable: boolean;
  busy: boolean;
  onToggle: () => void;
  onSubmit: (answers: RuleAnswer[], done: string) => Promise<void>;
  onNotify: (notice: ToastNotice) => void;
}

function SheetRow({ batchId, step, similar, open, showNew, editable, busy, onToggle, onSubmit, onNotify }: RowProps) {
  const [picked, setPicked] = useState<Record<string, Choice>>({});
  const [editing, setEditing] = useState(false);
  const st = STATUS[step.status];
  const quick = (q: Q) => kindOf(q) !== 'card' && (editable || kindOf(q) === 'rule');
  const staged = [...step.open.filter(quick), ...(editing ? step.answered.filter(quick) : [])];
  const cards = editable ? step.open.filter((q) => kindOf(q) === 'card') : [];
  const choice = (q: Q) => picked[q.id] ?? defaultChoice(q);
  const set = (q: Q, next: Choice) => setPicked((all) => ({ ...all, [q.id]: { ...choice(q), ...next } }));
  const ready = staged.filter((q) => isComplete(q, choice(q)));
  const Icon = open ? ChevronDown : ChevronRight;
  const panelId = `sheet-${step.sheet.replace(/\W+/g, '-')}`;

  return (
    <li data-focus-card>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-slate-50"
      >
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${st.dot}`} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
          <span className="min-w-0 break-words font-medium text-slate-900">
            {step.sheet}
            {showNew && step.isNew && <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-700">mới</span>}
          </span>
          <span className={`text-xs sm:shrink-0 ${st.tone}`}>
            {st.text(step)}
            {step.locked ? ' · đang khóa báo giá' : ''}
          </span>
        </span>
        <Icon aria-hidden className="size-4 shrink-0 text-slate-400" />
      </button>

      {open && (
        <div id={panelId} className="space-y-4 border-t border-slate-100 bg-slate-50/60 px-3 py-3">
          {step.answered.length > 0 && !editing && (
            <div className="space-y-1 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">Đã trả lời</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {step.answered.map((q) => (
                  <li key={q.id}>
                    {shortTitle(q)}: <b>{answerText(q)}</b>
                  </li>
                ))}
              </ul>
              {step.answered.some(quick) && (
                <Button variant="link" type="button" onClick={() => setEditing(true)}>
                  Sửa câu trả lời
                </Button>
              )}
            </div>
          )}

          {staged.map((q) =>
            kindOf(q) === 'tax' ? (
              <TaxRow key={q.id} q={q} choice={choice(q)} onChange={(c) => set(q, c)} />
            ) : (
              <fieldset key={q.id} className="space-y-2">
                <legend className="font-medium text-slate-900">{q.question_vi}</legend>
                {q.context_vi && <p className="text-xs text-slate-600">{q.context_vi}</p>}
                <div className="flex flex-col gap-1.5">
                  {q.suggested_options.map((o) => (
                    <label key={o.value} className="flex cursor-pointer items-start gap-2 text-slate-800">
                      <input
                        type="radio"
                        name={q.id}
                        value={o.value}
                        checked={choice(q).value === o.value}
                        onChange={() => set(q, { value: o.value })}
                        className="mt-0.5 size-4 shrink-0 accent-blue-600"
                      />
                      <span className={isAskSupplier(o.value) ? 'text-slate-600' : undefined}>{o.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ),
          )}

          {staged.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="dark"
                type="button"
                disabled={busy || ready.length === 0}
                onClick={() => void onSubmit(ready.map((q) => toAnswer(q, choice(q))), `Đã ghi ${ready.length} câu của sheet ${step.sheet}.`).then(() => setEditing(false))}
              >
                {ready.length < staged.length ? `Xác nhận ${ready.length}/${staged.length} câu` : 'Xác nhận và tiếp tục'}
              </Button>
              {similar && (
                <Button variant="secondary" type="button" disabled={busy} onClick={() => setPicked((all) => ({ ...all, ...copyFrom(step, similar) }))}>
                  Giống {similar.sheet}
                </Button>
              )}
              {editing && (
                <Button variant="link" type="button" onClick={() => setEditing(false)}>
                  Thôi sửa
                </Button>
              )}
            </div>
          )}

          {cards.length > 0 && (
            <div className="space-y-3">
              {staged.length > 0 && <p className="text-xs font-semibold text-slate-700">Cần xem ô gốc (bấm là ghi ngay):</p>}
              {cards.map((q) => (
                <QuestionCard key={q.id} batchId={batchId} question={q} index={0} onNotify={onNotify} />
              ))}
            </div>
          )}

          {editable && step.optional.length > 0 && <Optional batchId={batchId} questions={step.optional} onNotify={onNotify} />}
        </div>
      )}
    </li>
  );
}

/** VAT hoặc PPXD của một sheet: đã gồm / cộng thêm % / chưa rõ – hỏi đại lý, giữ khóa */
function TaxRow({ q, choice, onChange }: { q: Q; choice: Choice; onChange: (c: Choice) => void }) {
  const fuel = q.question_key.startsWith('SHEET_FUEL:');
  const name = fuel ? 'Phụ phí xăng dầu (PPXD)' : 'VAT';
  // Máy chủ cũ chưa có lựa chọn giữ khóa cho VAT thì không hiện
  const canHold = q.suggested_options.some((o) => o.value === holdValue(q));
  const source = taxSourceRef(q.context_vi);
  // Chỉ đưa con trỏ vào ô % khi người dùng vừa chọn "Cộng thêm %", không giành focus lúc mở trang
  const [picked, setPicked] = useState(false);
  const rate = Number((choice.rate ?? '').replace(',', '.'));
  const badRate = choice.mode === 'EXCL' && (choice.rate ?? '').trim() !== '' && !(rate >= 0 && rate <= 100);
  return (
    <div className="space-y-1.5">
      <p className="font-medium text-slate-900">{name}</p>
      <p className="text-xs text-slate-600">{q.question_vi}</p>
      {source && <p className="text-xs text-slate-600">Câu gốc trong file: {source}</p>}
      {/* Cùng kiểu radio với các câu khác của sheet: thấy hết lựa chọn, không phải mở dropdown */}
      <div role="radiogroup" aria-label={`${name} sheet ${q.target_sheet}`} className="flex flex-col gap-1.5">
        {([
          ['INCLUDED', 'Đã gồm trong giá'],
          ['EXCL', 'Cộng thêm %'],
          ...(canHold ? [['HOLD', 'Chưa rõ – hỏi đại lý, giữ khóa']] : []),
        ] as Array<[NonNullable<Choice['mode']>, string]>).map(([mode, label]) => (
          <label key={mode} className="flex cursor-pointer items-center gap-2 text-slate-800">
            <input
              type="radio"
              name={`${q.id}-mode`}
              value={mode}
              checked={choice.mode === mode}
              onChange={() => {
                setPicked(true);
                onChange({ mode });
              }}
              className="size-4 shrink-0 accent-blue-600"
            />
            <span className={mode === 'HOLD' ? 'text-slate-600' : undefined}>{label}</span>
            {mode === 'EXCL' && choice.mode === 'EXCL' && (
              <Input
                aria-label={`Mức % ${name} sheet ${q.target_sheet}`}
                inputMode="decimal"
                className="w-20"
                value={choice.rate ?? ''}
                onChange={(e) => onChange({ rate: e.target.value })}
                placeholder="%"
                autoFocus={picked}
              />
            )}
          </label>
        ))}
      </div>
      {badRate && (
        <p role="alert" className="text-xs font-semibold text-rose-700">
          Mức % phải từ 0 đến 100.
        </p>
      )}
    </div>
  );
}

/** Câu nên xem của sheet: gom lại, mở ra mới hiện, mỗi lần 20 câu */
export function Optional({ batchId, questions, onNotify }: { batchId: string; questions: Q[]; onNotify: (n: ToastNotice) => void }) {
  const [limit, setLimit] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  // F195: lần "Xem thêm" cuối làm nút biến mất → đưa tiêu điểm sang điểm đầu tiên vừa hiện, không để rơi về đầu trang
  const focusFrom = useRef<number | null>(null);
  useEffect(() => {
    if (focusFrom.current === null) return;
    const card = listRef.current?.querySelectorAll<HTMLElement>('[data-focus-card]')[focusFrom.current];
    focusFrom.current = null;
    card?.focus();
  }, [limit]);
  return (
    <div className="space-y-2" ref={listRef}>
      <Button variant="link" type="button" aria-expanded={limit > 0} onClick={() => setLimit(limit > 0 ? 0 : 20)}>
        {limit > 0 ? 'Ẩn' : 'Xem'} {questions.length} điểm nên xem (không bắt buộc)
      </Button>
      {questions.slice(0, limit).map((q) => (
        <QuestionCard key={q.id} batchId={batchId} question={q} index={0} onNotify={onNotify} />
      ))}
      {limit > 0 && questions.length > limit && (
        <Button
          variant="secondary"
          type="button"
          onClick={() => {
            if (limit + 20 >= questions.length) focusFrom.current = limit;
            setLimit(limit + 20);
          }}
        >
          Xem thêm ({questions.length - limit})
        </Button>
      )}
    </div>
  );
}

const shortTitle = (q: Q) =>
  q.question_key.startsWith('SHEET_FUEL:') ? 'PPXD' : q.question_key.startsWith('SHEET_VAT:') ? 'VAT' : q.question_vi.replace(/^Sheet "[^"]*"[:,]?\s*/, '');
