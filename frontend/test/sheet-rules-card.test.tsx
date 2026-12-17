import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { SheetRulesCard } from '@/components/features/assistant/SheetRulesCard';
import type { SheetRulesView } from '@/types/pricing';

const step = (id: string, chosen: string | null = null) => ({
  id, kind: 'weight_step', question_vi: 'Trên 20 kg làm tròn thế nào?', context_vi: null, status: chosen ? 'ANSWERED' : 'OPEN',
  answer_raw: null, answered_at: null, chosen_value: chosen,
  options: [
    { label: '1 kg (theo xác nhận trước)', value: 'STEP_1', action: 'SET_WEIGHT_STEP', payload: {}, suggested: true },
    { label: '0,5 kg', value: 'STEP_HALF', action: 'SET_WEIGHT_STEP', payload: {} },
    { label: 'Chưa rõ – hỏi đại lý', value: 'ASK_SUPPLIER', action: 'SET_WEIGHT_STEP', payload: {} },
  ],
});

const view: SheetRulesView = {
  editable: true, total: 2, done: 1, waiting: 0, locked: 1, source_label: 'theo xác nhận trước',
  suggested_answers: [{ question_id: 'q2', selected_option_value: 'STEP_1' }],
  sheets: [
    { sheet: 'AIR A', is_new: false, locked: false, status: 'DONE', open_count: 0, questions: [step('q1', 'STEP_HALF')], copy_from: null },
    {
      sheet: 'AIR B', is_new: true, locked: true, status: 'OPEN', open_count: 1, questions: [step('q2')],
      copy_from: { sheet: 'AIR A', answers: [{ question_id: 'q2', selected_option_value: 'STEP_HALF' }] },
    },
  ],
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup() {
  const writes: Array<{ answers: unknown }> = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      writes.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ answered: 1, failed: [] }), { status: 200 });
    }
    return new Response(JSON.stringify(view), { status: 200 });
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Theme>
        <SheetRulesCard batchId="b1" onNotify={() => undefined} />
      </Theme>
    </QueryClientProvider>,
  );
  return writes;
}

describe('quy tắc tính giá theo sheet', () => {
  it('nút xác nhận gợi ý gửi đúng các câu có gợi ý và báo sheet đang khóa', async () => {
    const writes = setup();
    await screen.findByText('Quy tắc tính giá · 1/2 sheet đã chốt');
    expect(screen.getByText(/1 sheet mới đang khóa báo giá/)).toBeTruthy();
    fireEvent.click(screen.getByText('Xác nhận 1 gợi ý theo xác nhận trước'));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].answers).toEqual(view.suggested_answers);
  });

  it('mở sheet thì chọn sẵn gợi ý; "Giống sheet" chép câu trả lời của sheet đó', async () => {
    const writes = setup();
    fireEvent.click(await screen.findByText('AIR B'));
    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(radios.find((r) => r.checked)?.value).toBe('STEP_1');
    fireEvent.click(screen.getByText('Giống AIR A'));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].answers).toEqual([{ question_id: 'q2', selected_option_value: 'STEP_HALF' }]);
  });

  it('sheet đã chốt mở ra giữ lựa chọn cũ, đổi rồi xác nhận lại được', async () => {
    const writes = setup();
    fireEvent.click(await screen.findByText('AIR A'));
    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(radios.find((r) => r.checked)?.value).toBe('STEP_HALF');
    fireEvent.click(radios.find((r) => r.value === 'STEP_1')!);
    fireEvent.click(screen.getByText('Xác nhận sheet này'));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].answers).toEqual([{ question_id: 'q1', selected_option_value: 'STEP_1' }]);
  });
});
