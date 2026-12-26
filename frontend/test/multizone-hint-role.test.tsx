import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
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

// Dữ liệu tự tạo (TEST)
const services = {
  regions: ['MULTI_ZONE'],
  services_by_region: { MULTI_ZONE: [{ service_code: 'SVC_TEST', service_name: 'Dịch vụ TEST', partner_id: 'NCC_TEST', dest_zone: 'ZONE 1', currency: 'VND' }] },
};

async function open(role: string) {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/auth/me')) return new Response(JSON.stringify({ user: { id: 'u1', username: 'test', role, sees_cost: true } }));
    if (url.includes('/rates/regions')) return new Response(JSON.stringify(services));
    if (url.includes('/fx-rates')) return new Response(JSON.stringify([{ currency: 'USD', rate_to_vnd: 25000 }]));
    return new Response('[]');
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>
        <QuoteSimulatorTab onNotify={() => undefined} />
      </Theme>
    </QueryClientProvider>,
  );
  await screen.findByText(/Chưa biết nước thuộc vùng nào/);
}

describe('F244: gợi ý tuyến đa vùng chỉ tới màn người đó có', () => {
  it('Sales xem giá vốn: chỉ tới So sánh giá, không nhắc màn Phiên bản & vùng giá', async () => {
    await open('SALES');
    const hint = screen.getByText(/Chưa biết nước thuộc vùng nào/).textContent ?? '';
    expect(hint).toContain('So sánh giá');
    expect(hint).not.toContain('Phiên bản');
  });
  it('Ops: có thêm màn Phiên bản & vùng giá', async () => {
    await open('OPS');
    await waitFor(() => expect(screen.getByText(/Chưa biết nước thuộc vùng nào/).textContent).toContain('Phiên bản & vùng giá'));
  });
});
