'use client';

import { useState } from 'react';
import { Button, Input } from '@/components/ui';
import { useAnswerClarificationMutation } from '@/hooks/usePricingQueries';
import { acceptsFreeText } from '@/lib/assistant';
import { vnTodayIso } from '@/lib/datetime';
import type { ClarificationQuestionItem, ToastNotice } from '@/types/pricing';

interface Props {
  batchId: string;
  question: ClarificationQuestionItem;
  index: number;
  onNotify: (notice: ToastNotice) => void;
}

/**
 * Một câu hỏi trong hội thoại. Bấm nút là ghi ngay (lựa chọn do hệ thống đưa ra);
 * câu gõ tay thì AI diễn giải trước, người dùng phải bấm "Đúng, lưu" mới ghi.
 */
export function QuestionCard({ batchId, question, index, onNotify }: Props) {
  const answer = useAnswerClarificationMutation();
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<{ token: string; summary: string; scope: string | null; text: string } | null>(null);
  const [date, setDate] = useState(vnTodayIso());
  const [error, setError] = useState('');
  const busy = answer.isPending;

  const send = async (payload: Parameters<typeof answer.mutateAsync>[0], done: string) => {
    setError('');
    try {
      await answer.mutateAsync(payload);
      setPreview(null);
      setText('');
      onNotify({ type: 'success', message: done });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không ghi được câu trả lời.');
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
    <div className="max-w-[92%] space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-sm">
      <p className="font-semibold text-slate-900">
        {index}. {question.question_vi}
      </p>
      {question.context_vi && <p className="text-xs text-slate-700">{question.context_vi}</p>}
      {(question.target_sheet || question.target_cell_or_ref) && (
        <p className="text-xs text-slate-600">
          Nguồn: {[question.target_sheet && `sheet ${question.target_sheet}`, question.target_cell_or_ref && `ô ${question.target_cell_or_ref}`]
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
              onClick={() =>
                void send({ batchId, questionId: question.id, selected_option_value: option.value }, `Đã ghi: ${option.label}`)
              }
            >
              {option.label}
            </Button>
          ))}
        </div>
      )}

      {question.category === 'EFFECTIVE_DATE' && (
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
            Áp dụng từ ngày
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <Button variant="dark" type="submit" disabled={busy || !date}>
            Lưu ngày
          </Button>
        </form>
      )}

      {acceptsFreeText(question) && (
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
            aria-label={`Trả lời câu ${index} bằng lời`}
            placeholder="Hoặc gõ câu trả lời, VD: chưa gồm, 8%"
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
                  `Đã ghi: ${preview.summary}`,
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
