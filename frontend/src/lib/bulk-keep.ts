import type { ClarificationQuestionItem } from '@/types/pricing';

/** Các lựa chọn "đúng/đã đối chiếu, giữ lại" — an toàn để áp cùng lúc sau khi người duyệt đã xem danh sách. */
const KEEP_VALUES = ['ACK_VAL_OK', 'ACK_UNREAD_OK'];

export interface BulkKeepGroup {
  optionValue: string;
  optionLabel: string;
  questions: ClarificationQuestionItem[];
}

const kindOf = (key: string) => key.split(':').slice(0, key.startsWith('VAL:') ? 2 : 1).join(':');

/** Các câu còn mở cùng loại với câu đang xem (kể cả chính nó) mà đều có lựa chọn "giữ lại". */
export function bulkKeepGroup(
  current: ClarificationQuestionItem | null,
  openQuestions: ClarificationQuestionItem[],
): BulkKeepGroup | null {
  if (!current || current.status !== 'OPEN') return null;
  const keep = current.suggested_options.find((o) => KEEP_VALUES.includes(o.value));
  if (!keep) return null;
  const kind = kindOf(current.question_key);
  const questions = openQuestions.filter(
    (q) => kindOf(q.question_key) === kind && q.suggested_options.some((o) => o.value === keep.value),
  );
  return questions.length > 1 ? { optionValue: keep.value, optionLabel: keep.label, questions } : null;
}
