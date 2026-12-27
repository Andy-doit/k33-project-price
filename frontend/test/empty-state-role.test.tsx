import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { RatesMatrixTab } from '@/components/features/RatesMatrixTab';
import { QuoteSimulatorTab } from '@/components/features/QuoteSimulatorTab';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Hệ thống chưa có bảng giá nào đang áp dụng (dữ liệu TEST)
function stubEmpty(role: string) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/auth/me')) return new Response(JSON.stringify({ user: { id: 'u1', username: 'test', role, sees_cost: true } }));
    if (url.includes('/rates/page')) return new Response(JSON.stringify({ items: [], total: 0, offset: 0, limit: 100, local_count: 0, regions: [] }));
    if (url.includes('/rates/regions')) return new Response(JSON.stringify({ regions: [], services_by_region: {} }));
    return new Response('[]');
  });
}

const mount = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>{node}</Theme>
    </QueryClientProvider>,
  );

describe('R124: câu trống khi chưa có bảng chỉ tới màn người đó có', () => {
  it('Bảng giá đang dùng — Sales: nhờ Ops, không nhắc màn Kiểm duyệt', async () => {
    stubEmpty('SALES');
    mount(<RatesMatrixTab />);
    const cell = await screen.findByText(/Chưa có bảng giá đang áp dụng/);
    await waitFor(() => expect(cell.textContent).toContain('Nhờ Ops nạp và duyệt bảng giá.'));
    expect(cell.textContent).not.toContain('Kiểm duyệt');
  });
  it('Bảng giá đang dùng — Ops: tới Trợ lý bảng giá', async () => {
    stubEmpty('OPS');
    mount(<RatesMatrixTab />);
    const cell = await screen.findByText(/Chưa có bảng giá đang áp dụng/);
    await waitFor(() => expect(cell.textContent).toContain('ở Trợ lý bảng giá.'));
  });
  it('Tính giá nhanh — Sales xem giá vốn: nhờ Ops, vẫn gợi ý Nguồn giá', async () => {
    stubEmpty('SALES');
    mount(<QuoteSimulatorTab onNotify={() => undefined} />);
    const box = await screen.findByText(/Chưa có bảng giá nào đang áp dụng/);
    await waitFor(() => expect(box.textContent).toContain('Nhờ Ops nạp và duyệt bảng giá'));
    expect(box.textContent).toContain('Nguồn giá');
    expect(box.textContent).not.toContain('Kiểm duyệt');
  });
  it('Tính giá nhanh — Quản trị: tới Trợ lý bảng giá', async () => {
    stubEmpty('ADMIN');
    mount(<QuoteSimulatorTab onNotify={() => undefined} />);
    const box = await screen.findByText(/Chưa có bảng giá nào đang áp dụng/);
    await waitFor(() => expect(box.textContent).toContain('ở Trợ lý bảng giá'));
  });
});
