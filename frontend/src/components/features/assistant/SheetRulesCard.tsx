'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui';
import { useAnswerManyMutation, useSheetRules } from '@/hooks/usePricingQueries';
import type { RuleAnswer, SheetRuleEntry, SheetRuleQuestion, ToastNotice } from '@/types/pricing';

const ASK_SUPPLIER = 'ASK_SUPPLIER';

const STATUS: Record<SheetRuleEntry['status'], { dot: string; text: (s: SheetRuleEntry) => string; tone: string }> = {
  DONE: { dot: 'bg-emerald-500', text: () => 'Đã chốt', tone: 'text-emerald-800' },
  OPEN: { dot: 'bg-amber-500', text: (s) => `Cần trả lời (${s.open_count})`, tone: 'text-amber-800' },
  WAITING_SUPPLIER: { dot: 'bg-slate-400', text: () => 'Chờ đại lý', tone: 'text-slate-700' },
};

/** Lựa chọn đang chọn sẵn: câu đã trả lời giữ câu cũ, câu chưa trả lời lấy gợi ý của đại lý */
export function defaultChoice(q: SheetRuleQuestion): string {
  return q.chosen_value ?? q.options.find((o) => o.suggested)?.value ?? '';
}

interface Props {
  batchId: string;
  onNotify: (notice: ToastNotice) => void;
}

/**
 * Quy tắc tính giá của đại lý, gom theo sheet (cân trên 20 kg làm tròn, cân tối thiểu,
 * giới hạn mỗi bill, ZIP vùng xa trùng). Gợi ý ở đây do hệ thống lấy từ xác nhận trước của
 * người duyệt, không phải AI: người duyệt vẫn phải bấm xác nhận.
 */
export function SheetRulesCard({ batchId, onNotify }: Props) {
  const view = useSheetRules(batchId);
  const many = useAnswerManyMutation();
  const [open, setOpen] = useState('');
  const [error, setError] = useState('');
  const data = view.data;
  if (!data || data.total === 0) return null;
  // Bảng giá đã duyệt: chỉ còn việc với sheet đang chờ đại lý hoặc đang khóa báo giá
  const sheets = data.editable ? data.sheets : data.sheets.filter((s) => s.status !== 'DONE' || s.locked);
  if (sheets.length === 0) return null;

  const submit = async (answers: RuleAnswer[], done: string) => {
    setError('');
    try {
      const res = await many.mutateAsync({ batchId, answers });
      if (res.failed.length > 0) {
        setError(`Chưa ghi được ${res.failed.length} câu: ${res.failed[0].message}`);
      } else {
        onNotify({ type: 'success', message: done });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không ghi được câu trả lời.');
    }
  };

  const suggested = data.editable ? data.suggested_answers : [];
  // Sheet chỉ có ZIP vùng xa không có dòng giá nên không bao giờ là 'mới': không tính
  const showNew = data.sheets.some((s) => !s.is_new && s.questions.some((q) => q.kind !== 'RULE_REMOTE_DUP'));

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm" aria-label="Quy tắc tính giá theo sheet">
      <div className="space-y-1">
        <p className="font-semibold text-slate-900">
          Quy tắc tính giá · {data.done}/{data.total} sheet đã chốt
        </p>
        <p className="text-xs text-slate-600">
          Cách đại lý làm tròn cân, cân tối thiểu, giới hạn mỗi bill và ZIP vùng xa trùng. Gợi ý do hệ thống lấy từ lần xác nhận trước, không phải AI.
        </p>
        {data.locked > 0 && (
          <p className="text-xs font-semibold text-amber-900">
            {data.locked} sheet mới đang khóa báo giá cho tới khi chốt xong quy tắc.
          </p>
        )}
      </div>

      {suggested.length > 0 && (
        <Button
          variant="primary"
          type="button"
          disabled={many.isPending}
          onClick={() => void submit(suggested, `Đã xác nhận ${suggested.length} gợi ý.`)}
        >
          Xác nhận {suggested.length} gợi ý{data.source_label ? ` ${data.source_label}` : ''}
        </Button>
      )}

      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {sheets.map((s) => (
          <SheetRow
            key={s.sheet}
            sheet={s}
            showNew={showNew}
            open={open === s.sheet}
            busy={many.isPending}
            onToggle={() => setOpen(open === s.sheet ? '' : s.sheet)}
            onSubmit={(answers, done) => void submit(answers, done)}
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

function SheetRow({
  sheet,
  showNew,
  open,
  busy,
  onToggle,
  onSubmit,
}: {
  sheet: SheetRuleEntry;
  /** Bảng đầu tiên của đại lý thì sheet nào cũng mới: khỏi gắn nhãn cho rối */
  showNew: boolean;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onSubmit: (answers: RuleAnswer[], done: string) => void;
}) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const st = STATUS[sheet.status];
  const choice = (q: SheetRuleQuestion) => picked[q.id] ?? defaultChoice(q);
  const answers = sheet.questions.map((q) => ({ question_id: q.id, selected_option_value: choice(q) }));
  const complete = answers.every((a) => a.selected_option_value);
  const Icon = open ? ChevronDown : ChevronRight;
  const panelId = `rules-${sheet.sheet.replace(/\W+/g, '-')}`;

  return (
    <li>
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
            {sheet.sheet}
            {showNew && sheet.is_new && (
              <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-700">mới</span>
            )}
          </span>
          <span className={`text-xs sm:shrink-0 ${st.tone}`}>
            {st.text(sheet)}
            {sheet.locked ? ' · đang khóa báo giá' : ''}
          </span>
        </span>
        <Icon aria-hidden className="size-4 shrink-0 text-slate-400" />
      </button>

      {open && (
        <div id={panelId} className="space-y-3 border-t border-slate-100 bg-slate-50/60 px-3 py-3">
          {sheet.questions.map((q) => (
            <fieldset key={q.id} className="space-y-2">
              <legend className="font-medium text-slate-900">{q.question_vi}</legend>
              {q.context_vi && <p className="text-xs text-slate-600">{q.context_vi}</p>}
              <div className="flex flex-col gap-1.5">
                {q.options.map((o) => (
                  <label key={o.value} className="flex cursor-pointer items-start gap-2 text-slate-800">
                    <input
                      type="radio"
                      name={q.id}
                      value={o.value}
                      checked={choice(q) === o.value}
                      onChange={() => setPicked({ ...picked, [q.id]: o.value })}
                      className="mt-0.5 size-4 shrink-0 accent-blue-600"
                    />
                    <span className={o.value === ASK_SUPPLIER ? 'text-slate-600' : undefined}>{o.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="dark"
              type="button"
              disabled={busy || !complete}
              onClick={() => onSubmit(answers, `Đã chốt quy tắc sheet ${sheet.sheet}.`)}
            >
              Xác nhận sheet này
            </Button>
            {sheet.copy_from && sheet.status !== 'DONE' && (
              <Button
                variant="secondary"
                type="button"
                disabled={busy}
                onClick={() => onSubmit(sheet.copy_from!.answers, `Đã chép quy tắc từ ${sheet.copy_from!.sheet}.`)}
              >
                Giống {sheet.copy_from.sheet}
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
