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
  services_by_region: { USA: [{ service_code: 'SVC_TEST', service_name: 'Dịch vụ TEST', partner_id: 'NCC_TEST', dest_zone: 'ZONE 1', currency: 'VND' }] },
};
const okResult = { snapshot_code: 'QT-TEST-CU', partner_id: 'NCC_TEST', partner_name: 'NCC TEST', service_code: 'SVC_TEST',
  service_name: 'Dịch vụ TEST', region: 'USA', currency: 'VND', weight_kg: 2, chargeable_weight_kg: 2, level1_raw_rate: 800000,
  level2_baseline_allin: 900000, level3_final_allin: 900000, markup_percent: 20, sell_price: 1080000, fuel_status: 'INCLUDED',
  quote_status: 'QUOTABLE', is_quotable: true, assumptions: [], may_incur: [], breakdown: [], excel_notes: [] };

describe('Tính giá nhanh: lần tính sau bị lỗi', () => {
  it('không để kết quả của lần trước nằm cạnh câu báo lỗi', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/auth/me')) return new Response(JSON.stringify({ user: { id: 'o1', username: 'ops', role: 'OPS', sees_cost: true } }));
      if (url.includes('/rates/regions')) return new Response(JSON.stringify(services));
      if (url.endsWith('/quotes/simulate')) {
        calls += 1;
        return calls === 1
          ? new Response(JSON.stringify(okResult))
          : new Response(JSON.stringify({ message: 'Không có bảng cước đang áp dụng ngày 05/01/2027 cho dịch vụ này.' }), { status: 404 });
      }
      return new Response('[]');
    });
    const notes: string[] = [];
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme>
          <QuoteSimulatorTab onNotify={(n) => notes.push(n.message)} prefill={{ region: 'USA', serviceCode: 'SVC_TEST', weightKg: 2 }} />
        </Theme>
      </QueryClientProvider>,
    );
    const submit = await screen.findByRole('button', { name: /Tính giá & lưu phiếu/ });
    await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(submit);
    expect(await screen.findByText('QT-TEST-CU')).toBeTruthy();
    fireEvent.click(submit);
    await waitFor(() => expect(notes.some((m) => /Không có bảng cước/.test(m))).toBe(true));
    expect(screen.queryByText('QT-TEST-CU')).toBeNull();
  });
});
