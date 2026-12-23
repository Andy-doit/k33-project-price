import { describe, expect, it } from 'vitest';
import { summaryState } from '@/components/features/assistant/AssistantTab';

const active = { batch_status: 'ACTIVE', ready_to_approve: false, blockers: [], effective_from: null, effective_to: null };

describe('F46: bảng đang dùng mà còn sheet khóa báo giá', () => {
  it('không nói cả bảng đang dùng để báo giá khi còn sheet khóa', () => {
    const st = summaryState(active, '', ['AIR B']);
    expect(st.tone).toBe('warn');
    expect(st.text).toMatch(/trừ sheet AIR B/);
  });
  it('mọi sheet đều khóa thì nói thẳng là chưa báo giá được', () => {
    const st = summaryState({ ...active, sheet_count: 1 }, '', ['AIR B']);
    expect(st.text).toMatch(/chưa báo giá được: sheet AIR B/);
    expect(summaryState({ ...active, sheet_count: 2 }, '', ['AIR B']).text).toMatch(/trừ sheet AIR B/);
  });

  it('không còn sheet khóa thì giữ câu cũ', () => {
    expect(summaryState(active, '', []).text).toBe('Bảng giá này đang được dùng để báo giá.');
  });
});
