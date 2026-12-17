/** Câu trả lời lần trước chỉ được dùng lại khi câu hỏi lần này đúng là câu đó. */
import { createHash } from 'crypto';
import { TAX_HOLD_VALUES } from '@domain/fuel-hold';

interface Question {
  questionKey: string;
  questionVi: string;
  contextVi: string | null;
}

const REUSABLE = /^(VAL:|UNREAD_|BATCH_FOREIGN_CURRENCY$|SHEET_FUEL:|SHEET_VAT:|RULE_)/;

/**
 * null = luôn phải hỏi lại. "Giữ khóa vì chưa rõ PPXD" chỉ làm chặt hơn nên theo tên sheet;
 * mọi câu khác phải trùng nguyên nội dung, và nội dung phải liệt kê đủ (không bị cắt bớt).
 */
export function answerMemoryKey(q: Question, optionValue: string): string | null {
  if (!REUSABLE.test(q.questionKey)) return null;
  if (TAX_HOLD_VALUES.includes(optionValue)) return q.questionKey;
  // Quy tắc tính giá là của đại lý cho sheet đó, không đổi theo số liệu từng file (lựa chọn vẫn phải trùng nhãn)
  if (q.questionKey.startsWith('RULE_')) return q.questionKey;
  if (q.questionKey.startsWith('SHEET_FUEL:') || q.questionKey.startsWith('SHEET_VAT:')) return null;
  if (/… và \d+ mục khác/.test(q.contextVi || '')) return null;
  const digest = createHash('sha256').update(JSON.stringify([q.questionVi, q.contextVi || ''])).digest('hex');
  return `${q.questionKey}#${digest}`;
}
