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
  regions: ['USA'],
  services_by_region: { USA: [{ service_code: 'SVC_TEST', service_name: 'Dịch vụ TEST', partner_id: 'NCC_TEST', dest_zone: 'ZONE 1', currency: 'VND' }] },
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
  await screen.findByText('Tỷ giá quy đổi FX:');
}

describe('F242: chỉ người sửa giá thấy nút chỉnh tỷ giá', () => {
  it('Sales xem giá vốn: thấy tỷ giá, không có nút Cập nhật tỷ giá', async () => {
    await open('SALES');
    await screen.findByText(/1 USD = 25\.000 đ/);
    expect(screen.queryByText('Cập nhật tỷ giá')).toBeNull();
  });
  it('Ops: có nút Cập nhật tỷ giá', async () => {
    await open('OPS');
    await waitFor(() => expect(screen.getByText('Cập nhật tỷ giá')).toBeTruthy());
  });
});
