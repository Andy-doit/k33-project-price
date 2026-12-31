import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

// Dữ liệu tự tạo
const services = {
  regions: ['USA'],
  services_by_region: {
    USA: [{ service_code: 'SVC_TEST', service_name: 'Dịch vụ TEST', partner_id: 'NCC_TEST', dest_zone: 'ZONE 1', currency: 'VND', source_sheet_name: 'Ảnh · TEST' }],
  },
};
const commodities = [{ partner_id: 'NCC_TEST', commodity_code: 'IMG_TEST_1', commodity_name_vi: 'Phụ thu hàng pin',
  surcharge_amount: 50000, surcharge_unit: 'PER_KG', currency: 'VND', source_sheet_name: 'Ảnh · TEST' }];

describe('Tính giá nhanh: ô chọn loại hàng & phụ thu', () => {
  it('ghi tên trang tính một lần, không lặp lại ở cuối', async () => {
    let fetched = false;
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/auth/me')) return new Response(JSON.stringify({ user: { id: 'o1', username: 'ops', role: 'OPS', sees_cost: true } }));
      if (url.includes('/rates/regions')) return new Response(JSON.stringify(services));
      if (url.includes('/catalog/surcharges/commodities')) {
        fetched = true;
        return new Response(JSON.stringify(commodities));
      }
      return new Response('[]');
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme>
          <QuoteSimulatorTab onNotify={() => undefined} prefill={{ region: 'USA', serviceCode: 'SVC_TEST', weightKg: 2 }} />
        </Theme>
      </QueryClientProvider>,
    );
    const trigger = await screen.findByRole('combobox', { name: 'Loại hàng & phụ thu:', hidden: true });
    // Chờ danh sách loại hàng tải xong rồi mới mở ô chọn
    await waitFor(() => expect(fetched).toBe(true));
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const option = await screen.findByRole('option', { name: /Phụ thu hàng pin/ });
    expect(option.textContent?.replace(/\s+/g, ' ').trim()).toBe('[NCC_TEST] Phụ thu hàng pin — Ảnh · TEST (+50.000đ/kg)');
  });
});
