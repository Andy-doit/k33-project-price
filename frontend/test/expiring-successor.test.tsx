import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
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

const table = (successor: unknown) => ({
  batch_id: 'B-OLD',
  batch_code: 'TEST-OLD',
  partner_name: 'Đại lý thử',
  source_filename: 'TEST-2026.xlsx',
  effective_to: '2026-12-31',
  expired: false,
  days_left: 4,
  successor,
});

function stubApi(rows: unknown[]) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input);
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    if (url.includes('/active-tables/expiring')) return json(rows);
    if (url.includes('/health/readiness')) return json({ ai: { enabled: false } });
    return json([]);
  });
}

const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>
        <AssistantTab selectedBatchId="" onSelectBatch={() => undefined} onOpenDetail={() => undefined} onOpenRates={() => undefined} onNotify={() => undefined} />
      </Theme>
    </QueryClientProvider>,
  );

describe('F254 bảng sắp hết hạn đã có bảng hẹn ngày thay', () => {
  it('ghi đã có bảng thay và không bảo xin file mới', async () => {
    stubApi([table({ batch_id: 'B-NEW', batch_code: 'TEST-NEW', effective_from: '2027-01-01', source_filename: 'TEST-2027.xlsx' })]);
    mount();
    expect(await screen.findByText(/đã có bảng thay từ 01\/01\/2027/)).toBeTruthy();
    expect(screen.getByText(/TEST-2027\.xlsx/)).toBeTruthy();
    expect(screen.queryByText('Xin đại lý file mới rồi thả vào ô ở trên.')).toBeNull();
  });

  it('chưa có bảng thay thì vẫn nhắc xin file mới', async () => {
    stubApi([table(null)]);
    mount();
    expect(await screen.findByText('Xin đại lý file mới rồi thả vào ô ở trên.')).toBeTruthy();
    expect(screen.queryByText(/đã có bảng thay/)).toBeNull();
  });
});
