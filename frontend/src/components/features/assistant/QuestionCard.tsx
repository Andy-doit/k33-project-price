'use client';

import { useId, useState } from 'react';
import { formatPlainDate } from '@/lib/datetime';
import { Button, Input } from '@/components/ui';
import { useAnswerClarificationMutation } from '@/hooks/usePricingQueries';
import { SourceGrid } from '@/components/blocks/SourceGrid';
import { TypedAnswerForms } from './TypedAnswerForms';
import { acceptsFreeText, answeredByText, cellsOf, isAiQuestion, isCheckOnly } from '@/lib/assistant';
import { vnTodayIso } from '@/lib/datetime';
import type { ClarificationQuestionItem, ToastNotice } from '@/types/pricing';
import { useConfirm } from '@/components/blocks/ConfirmDialog';

interface Props {
  batchId: string;
  question: ClarificationQuestionItem;
  index: number;
  onNotify: (notice: ToastNotice) => void;
  /** Ghi xong (dùng khi mở lại một câu đã trả lời để sửa) */
  onDone?: () => void;
}

/**
 * Một câu hỏi trong hội thoại. Bấm nút là ghi ngay (lựa chọn do hệ thống đưa ra);
 * câu gõ tay thì AI diễn giải trước, người dùng phải bấm "Đúng, lưu" mới ghi.
 */
export function QuestionCard({ batchId, question, index, onNotify, onDone }: Props) {
  const confirm = useConfirm();
  const answer = useAnswerClarificationMutation();
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<{ token: string; summary: string; scope: string | null; text: string } | null>(null);
  const [date, setDate] = useState(vnTodayIso());
  // Đã có nút chọn sẵn thì ô ngày / ô gõ chữ là lối phụ, gập lại cho khỏi rối
  const hasOptions = question.suggested_options.length > 0;
  const hasTypedForm =
    question.question_key === 'BATCH_FOREIGN_CURRENCY' ||
    (question.status === 'OPEN' && ['FUEL', 'VAT', 'SURCHARGE_AMOUNT', 'REMOTE_ZIP'].includes(question.category));
  const [otherDate, setOtherDate] = useState(!hasOptions);
  const [typing, setTyping] = useState(!hasOptions && !hasTypedForm);
  const [error, setError] = useState('');
  const cells = question.target_sheet ? cellsOf(question) : [];
  const [cell, setCell] = useState(cells[0] ?? '');
  const check = isCheckOnly(question);
  const busy = answer.isPending;
  const titleId = useId();

  const send = async (payload: Parameters<typeof answer.mutateAsync>[0], done: string): Promise<boolean> => {
    setError('');
    try {
      // Câu chỉ đối chiếu là việc của riêng file này, không lưu làm kinh nghiệm cho lần sau
      await answer.mutateAsync(check ? { ...payload, save_to_skill: false } : payload);
      setPreview(null);
      setText('');
      onNotify({ type: 'success', message: done });
      onDone?.();
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      // Tỷ giá lệch xa mức thường gặp: hỏi lại rồi mới cho lưu
      const inner = payload.payload as Record<string, unknown> | undefined;
      if (inner?.rates && !inner.confirm_unusual && message.includes('bất thường') && (await confirm(`${message}\n\nVẫn lưu số này?`, { confirmLabel: 'Vẫn lưu' }))) {
        return send({ ...payload, payload: { ...inner, confirm_unusual: true } }, done);
      }
      setError(message || 'Không ghi được câu trả lời.');
      return false;
    }
  };

  const askPreview = async () => {
    const typed = text.trim();
    if (!typed) return;
    setError('');
    try {
      const view = await answer.mutateAsync({ batchId, questionId: question.id, free_text_answer: typed, preview: true });
      if (view.preview_token) setPreview({ token: view.preview_token, summary: view.summary_vi || '', scope: view.scope_sheet ?? null, text: typed });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không hiểu được câu trả lời.');
    }
  };

  return (
    // data-focus-card + tabIndex: trả lời xong câu trước thì focus nhảy sang thẻ này (useFocusRescue), đọc được tên câu hỏi
    <div
      role="group"
      aria-labelledby={titleId}
      tabIndex={-1}
      data-focus-card
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      <p id={titleId} className="font-semibold text-slate-900">
        {index > 0 ? `${index}. ` : ''}
        {question.question_vi}
        {isAiQuestion(question) && (
          <span className="ml-2 rounded bg-violet-50 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-violet-700">AI gợi ý</span>
        )}
      </p>
      {question.context_vi && <Context text={question.context_vi} />}
      {question.status !== 'OPEN' && (
        <p className="text-xs text-slate-700">
          Đang ghi: <b>{question.answer_raw || 'đã xác nhận'}</b>
          {question.answered_by ? ` · ${answeredByText(question.answered_by)}` : ''}. Chọn lại bên dưới để sửa.
        </p>
      )}
      {cells.length > 0 && question.target_sheet ? (
        <div className="space-y-1.5">
          {cells.length > 1 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[11px] text-slate-500">Xem ô:</span>
              {cells.map((address) => (
                <button
                  key={address}
                  type="button"
                  aria-pressed={cell === address}
                  onClick={() => setCell(address)}
                  className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${cell === address ? 'bg-blue-600 text-white' : 'bg-white text-blue-700 ring-1 ring-blue-200'}`}
                >
                  {address}
                </button>
              ))}
            </div>
          )}
          <SourceGrid key={cell} batchId={batchId} sheet={question.target_sheet} cell={cell} />
          {question.question_key.startsWith('UNREAD_CELLS:') && (
            <p className="text-xs font-semibold text-amber-900">
              Nhìn kỹ hàng và cột của ô tô vàng: nếu đó là một mức giá (VD mức cân nhỏ nhất) thì chọn "cần dùng", đừng bỏ qua.
            </p>
          )}
        </div>
      ) : (question.target_sheet || question.target_cell_or_ref) && (
        <p className="text-xs text-slate-600">
          Nguồn: {[question.target_sheet && `sheet ${question.target_sheet}`, question.target_cell_or_ref && sourceRef(question.target_cell_or_ref)]
            .filter(Boolean)
            .join(', ')}
        </p>
      )}

      {question.suggested_options.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {question.suggested_options.map((option) => (
            <Button
              key={option.value}
              variant="secondary"
              type="button"
              disabled={busy}
              className="h-auto min-h-8 max-w-full whitespace-normal py-1.5 text-left"
              onClick={() =>
                void send({ batchId, questionId: question.id, selected_option_value: option.value }, `Đã ghi: ${readableDates(option.label)}`)
              }
            >
              {readableDates(option.label)}
            </Button>
          ))}
        </div>
      )}

      <TypedAnswerForms
        question={question}
        busy={busy}
        onSend={(payload, done) => send({ batchId, questionId: question.id, payload }, done)}
        onError={setError}
      />

      {question.category === 'EFFECTIVE_DATE' && !otherDate && (
        <Button variant="link" type="button" onClick={() => setOtherDate(true)}>
          Chọn ngày khác
        </Button>
      )}

      {question.category === 'EFFECTIVE_DATE' && otherDate && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(
              { batchId, questionId: question.id, payload: { effective_from: date } },
              `Đã ghi ngày hiệu lực ${date.split('-').reverse().join('/')}.`,
            );
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-slate-700">
            <span>Áp dụng từ ngày{date && <span className="font-semibold tabular-nums text-slate-900"> · {formatPlainDate(date)}</span>}</span>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <Button variant="dark" type="submit" disabled={busy || !date}>
            Lưu ngày
          </Button>
        </form>
      )}

      {acceptsFreeText(question) && !typing && (
        <Button variant="link" type="button" onClick={() => setTyping(true)}>
          Không có lựa chọn đúng? Trả lời bằng lời
        </Button>
      )}

      {acceptsFreeText(question) && typing && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void askPreview();
          }}
        >
          <Input
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPreview(null);
            }}
            maxLength={400}
            aria-label={index > 0 ? `Trả lời câu ${index} bằng lời` : `Trả lời bằng lời: ${question.question_vi.slice(0, 80)}`}
            placeholder={freeTextExample(question)}
            className="min-w-[12rem] flex-1"
          />
          <Button variant="secondary" type="submit" disabled={busy || !text.trim()}>
            Xem em hiểu thế nào
          </Button>
        </form>
      )}

      {preview && (
        <div role="status" className="space-y-2 rounded-lg border border-blue-300 bg-white px-3 py-2.5">
          <p className="text-slate-900">
            Em hiểu: <strong>{preview.summary}</strong>
            {preview.scope ? ` (cho sheet ${preview.scope})` : ''}
          </p>
          <p className="text-xs text-slate-600">Chưa lưu gì. Đúng thì bấm lưu; sai thì sửa lại câu.</p>
          <div className="flex gap-2">
            <Button
              variant="primary"
              type="button"
              disabled={busy}
              onClick={() =>
                void send(
                  { batchId, questionId: question.id, free_text_answer: preview.text, preview_token: preview.token },
                  `Đã ghi: ${readableDates(preview.summary)}`,
                )
              }
            >
              Đúng, lưu
            </Button>
            <Button variant="secondary" type="button" onClick={() => setPreview(null)}>
              Sửa lại
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs font-semibold text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** Nhãn lựa chọn do máy chủ ghi ngày dạng 2026-12-18: đọc theo kiểu Việt Nam */
function readableDates(label: string): string {
  return label.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => `${d}/${m}/${y}`);
}

/** Chỗ trong file: ô thật (B7) thì ghi "ô B7"; còn lại là tên vùng chữ, không gọi là "ô" */
function sourceRef(ref: string): string {
  if (/^(header|metadata|header\s*\/\s*metadata)$/i.test(ref.trim())) return 'phần đầu file';
  return /^[A-Z]{1,3}\d{1,6}\b/.test(ref.trim()) ? `ô ${ref}` : ref;
}

/** Gợi ý gõ chữ hợp với loại câu (câu tỷ giá không gợi ý "8%") */
function freeTextExample(q: ClarificationQuestionItem): string {
  if (q.question_key === 'BATCH_FOREIGN_CURRENCY' || q.category === 'FX') return 'VD: 1 USD = 25.500 đ';
  if (q.category === 'FUEL') return 'VD: đã gồm trong giá, hoặc cộng 15%';
  if (q.category === 'VAT') return 'VD: chưa gồm, cộng 8%';
  if (q.category === 'SURCHARGE_AMOUNT') return 'VD: 50.000 đ mỗi kiện';
  return 'Gõ câu trả lời của đại lý';
}

/** Phần giải thích dài (nhiều số thô) thu gọn 2 dòng, bấm mới mở hết */
function Context({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 220;
  return (
    <div className="text-xs text-slate-700">
      <p className={long && !open ? 'line-clamp-2' : undefined}>{text}</p>
      {long && (
        <button type="button" className="mt-0.5 font-semibold text-blue-700" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Thu gọn' : 'Xem thêm'}
        </button>
      )}
    </div>
  );
}
