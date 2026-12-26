import React from 'react';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { Optional } from '@/components/features/assistant/SheetInterview';
import type { ClarificationQuestionItem } from '@/types/pricing';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(cleanup);

// Dữ liệu thử: 25 điểm nên xem (không bắt buộc)
const q = (i: number): ClarificationQuestionItem => ({
  id: `q${i}`, batch_id: 'b1', question_key: `KEY:q${i}`, category: 'OTHER', severity: 'INFO', target_sheet: 'Sheet A',
  target_cell_or_ref: null, related_rule_id: null, question_vi: `Điểm TEST số ${i}?`, context_vi: null, suggested_options: [],
  status: 'OPEN', answer_raw: null, answer_payload: null, answered_by: null, answered_at: null, save_to_skill: true,
});

// F195: lần bấm "Xem thêm" cuối làm nút biến mất; tiêu điểm phải sang điểm đầu tiên vừa hiện, không rơi về đầu trang
it('bấm "Xem thêm" lần cuối: tiêu điểm sang điểm đầu tiên vừa hiện', () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Theme>
        <Optional batchId="b1" questions={Array.from({ length: 25 }, (_, i) => q(i + 1))} onNotify={() => undefined} />
      </Theme>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Xem 25 điểm nên xem/ }));
  expect(screen.getAllByRole('group')).toHaveLength(20);
  const more = screen.getByRole('button', { name: 'Xem thêm (5)' });
  more.focus();
  fireEvent.click(more);
  expect(screen.getAllByRole('group')).toHaveLength(25);
  expect(screen.queryByRole('button', { name: /Xem thêm/ })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('group', { name: /Điểm TEST số 21\?/ }));
});

it('còn nút "Xem thêm" thì tiêu điểm ở lại nút', () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Theme>
        <Optional batchId="b1" questions={Array.from({ length: 45 }, (_, i) => q(i + 1))} onNotify={() => undefined} />
      </Theme>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Xem 45 điểm nên xem/ }));
  const more = screen.getByRole('button', { name: 'Xem thêm (25)' });
  more.focus();
  fireEvent.click(more);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Xem thêm (5)' }));
});
