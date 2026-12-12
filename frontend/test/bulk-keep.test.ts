import { describe, expect, it } from 'vitest';
import { bulkKeepGroup } from '@/lib/bulk-keep';
import type { ClarificationQuestionItem } from '@/types/pricing';

const q = (key: string, options: string[], status: ClarificationQuestionItem['status'] = 'OPEN'): ClarificationQuestionItem =>
  ({ id: key, question_key: key, status, suggested_options: options.map((value) => ({ value, label: value })) }) as unknown as ClarificationQuestionItem;

describe('bulkKeepGroup', () => {
  it('gom các câu cùng loại có lựa chọn giữ lại, không lẫn loại khác', () => {
    const a = q('VAL:SINGLE_PRICE_CELL:S1:I64', ['ACK_VAL_OK', 'DROP_PRICE_CELL']);
    const b = q('VAL:SINGLE_PRICE_CELL:S2:D5', ['ACK_VAL_OK', 'DROP_PRICE_CELL']);
    const other = q('VAL:OTHER_CHECK:S1:A1', ['ACK_VAL_OK']);
    const unread = q('UNREAD_CELLS:S1', ['ACK_UNREAD_OK']);
    const group = bulkKeepGroup(a, [a, b, other, unread]);
    expect(group?.optionValue).toBe('ACK_VAL_OK');
    expect(group?.questions.map((x) => x.id)).toEqual([a.id, b.id]);
  });

  it('không gom khi chỉ còn một câu hoặc câu không có lựa chọn giữ lại', () => {
    const a = q('SHEET_VAT:S1', ['VAT_INCLUDED']);
    const b = q('UNREAD_CELLS:S1', ['ACK_UNREAD_OK']);
    expect(bulkKeepGroup(a, [a])).toBeNull();
    expect(bulkKeepGroup(b, [b])).toBeNull();
  });
});
