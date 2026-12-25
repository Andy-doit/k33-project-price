import React, { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { AssistantTab } from '@/components/features/assistant/AssistantTab';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Dữ liệu thử: một bảng chưa đọc được (màn hội thoại gọn nhất) và một bảng đang chờ
const batch = (id: string, partner: string) => ({
  id,
  batch_code: `TEST-${id}`,
  version_number: 1,
  batch_status: 'AI_UNAVAILABLE',
  partner_name: partner,
  source_filename: `TEST-${id}.jpg`,
  total_rows_extracted: 0,
  open_question_count: 0,
  ai_warning: null,
});

function stubApi(list: ReturnType<typeof batch>[]) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input);
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    if (/\/intake\/batches$/.test(url)) return json(list);
    const m = /\/intake\/batches\/([^/]+)\/assistant$/.exec(url);
    if (m) {
      const b = list.find((x) => x.id === m[1]) ?? batch(m[1], 'Đại lý thử');
      return json({ ...b, blockers: [], total_items: 0 });
    }
    if (url.includes('/health/readiness')) return json({ ai: { enabled: false } });
    return json([]);
  });
}

function Harness({ start = '' }: { start?: string }) {
  const [selected, setSelected] = useState(start);
  return (
    <AssistantTab
      selectedBatchId={selected}
      onSelectBatch={setSelected}
      onOpenDetail={() => undefined}
      onOpenRates={() => undefined}
      onNotify={() => undefined}
    />
  );
}

const mount = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>{ui}</Theme>
    </QueryClientProvider>,
  );

describe('Trợ lý: focus khi mở bảng và khi về danh sách (FOCUS-4)', () => {
  it('mở bảng từ danh sách: focus tới tên đại lý; về danh sách: focus lại đúng dòng vừa mở', async () => {
    stubApi([batch('B1', 'Đại lý thử A'), batch('B2', 'Đại lý thử B')]);
    mount(<Harness />);
    const row = await screen.findByRole('button', { name: /Đại lý thử B/ });
    row.focus();
    fireEvent.click(row);

    const title = await screen.findByRole('heading', { name: 'Đại lý thử B' });
    await waitFor(() => expect(document.activeElement).toBe(title));

    fireEvent.click(screen.getByRole('button', { name: 'Về danh sách' }));
    const back = await screen.findByRole('button', { name: /Đại lý thử B/ });
    await waitFor(() => expect(document.activeElement).toBe(back));
  });

  it('bảng vừa xem không còn trong danh sách chờ: focus tiêu đề danh sách, không rơi về đầu trang', async () => {
    stubApi([batch('B1', 'Đại lý thử A')]);
    mount(<Harness start="B9" />);
    await screen.findByRole('heading', { name: 'Đại lý thử' });
    fireEvent.click(screen.getByRole('button', { name: 'Về danh sách' }));
    const heading = await screen.findByRole('heading', { name: 'Bảng giá đang chờ duyệt' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });
});
