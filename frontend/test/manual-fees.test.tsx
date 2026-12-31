import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { CompareQuotesTab } from '@/components/features/CompareQuotesTab';
import { emptyManualFee, readManualFees } from '@/lib/manual-fees';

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

describe('readManualFees', () => {
  const row = (patch: Partial<ReturnType<typeof emptyManualFee>>) => ({ ...emptyManualFee(), ...patch });

  it('bỏ dòng trống hẳn, đọc số kiểu Việt, mặc định theo lô và giữ nguyên số', () => {
    const { fees, error } = readManualFees([row({}), row({ name: '  Phí   Trucking ', amount: '500.000' })]);
    expect(error).toBeNull();
    expect(fees).toEqual([{ name: 'Phí Trucking', amount: 500000, unit: 'PER_SHIPMENT', markup: 'PASS_THROUGH' }]);
  });

  it('dòng gõ dở thì báo lỗi, không lặng lẽ bỏ qua', () => {
    expect(readManualFees([row({ amount: '200000' })]).error).toMatch(/gõ tên phí/);
    expect(readManualFees([row({ name: 'Fumi', amount: '0' })]).error).toMatch(/lớn hơn 0/);
    expect(readManualFees([row({ name: 'Fumi', amount: 'abc' })]).error).toMatch(/lớn hơn 0/);
    expect(readManualFees(Array.from({ length: 11 }, () => row({ name: 'A', amount: '1' }))).error).toMatch(/Tối đa 10/);
  });

  it('nguồn / ghi chú: gửi kèm khi có, bỏ khoảng trắng thừa; chỉ có ghi chú mà thiếu tên phí thì báo lỗi', () => {
    const { fees, error } = readManualFees([row({ name: 'Phí Fumi', amount: '300.000', note: '  Đại lý báo   qua Zalo 31/12 ' }), row({ name: 'Phí Trucking', amount: '1', note: '   ' })]);
    expect(error).toBeNull();
    expect(fees[0]).toEqual({ name: 'Phí Fumi', amount: 300000, unit: 'PER_SHIPMENT', markup: 'PASS_THROUGH', note: 'Đại lý báo qua Zalo 31/12' });
    expect('note' in fees[1]).toBe(false);
    expect(readManualFees([row({ note: 'Đại lý báo qua Zalo' })]).error).toMatch(/gõ tên phí/);
    expect(readManualFees([row({ name: 'Fumi', amount: '1', note: 'x'.repeat(121) })]).error).toMatch(/tối đa 120/);
  });
});

const option = {
  service_code: 'SVC', region: 'USA', service_name: 'TEST', dest_zone: 'TEST ZONE', currency: 'VND', chargeable_weight_kg: 5,
  markup_percent: 20, sell_price: 100000, level3_final_allin: 80000, fuel_status: 'INCLUDED', vat_note: null, is_quotable: true,
  unquotable_reason: null, assumptions: [], export_block_reason: null, customer_message: 'TEST', price_list_valid_to: null, origin: null,
};

const served = { me: false };
function mount(role: 'OPS' | 'SALES', sees_cost: boolean, bodies: Array<Record<string, unknown>>) {
  served.me = false;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = (b: unknown) => new Response(JSON.stringify(b));
    if (url.endsWith('/auth/me')) served.me = true;
    if (url.endsWith('/auth/me')) return body({ user: { id: 'u1', username: 'u1', display_name: 'U 1', role, role_label: role, sees_cost } });
    if (url.endsWith('/quotes/regions')) return body(['USA']);
    if (url.endsWith('/pricing-policies')) return body([{ id: 'p1', customer_id: null, region: null, markup_percent: 20, note: null, updated_by: 'a', updated_at: '2026-12-20T00:00:00Z' }]);
    if (url.endsWith('/quotes/compare')) {
      bodies.push(JSON.parse(String(init?.body)));
      return body({ target_date: '2026-12-20', matched_zones: [], markup_percent: 20, total_options: 1, options: [option] });
    }
    return body([]);
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme><CompareQuotesTab onNotify={() => undefined} /></Theme>
    </QueryClientProvider>,
  );
}

const clickCompare = () => fireEvent.click(Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'So sánh giá')!);

describe('So sánh giá: Phụ phí khác (nhập tay)', () => {
  it('Ops nhập phí thì phí được gửi kèm lần so sánh', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    mount('OPS', true, bodies);
    fireEvent.click(await screen.findByRole('button', { name: /Thêm phí khác/ }));
    fireEvent.change(screen.getByLabelText('Tên phí 1'), { target: { value: 'Phí Trucking' } });
    fireEvent.change(screen.getByLabelText('Số tiền phí 1 (đ)'), { target: { value: '500.000' } });
    fireEvent.change(screen.getByLabelText(/^Nguồn \/ ghi chú phí 1/), { target: { value: 'Đại lý báo qua Zalo 31/12' } });
    clickCompare();
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].manual_fees).toEqual([{ name: 'Phí Trucking', amount: 500000, unit: 'PER_SHIPMENT', markup: 'PASS_THROUGH', note: 'Đại lý báo qua Zalo 31/12' }]);
  });

  it('không nhập phí thì không gửi trường này', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    mount('OPS', true, bodies);
    await screen.findByRole('button', { name: /Thêm phí khác/ });
    clickCompare();
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect('manual_fees' in bodies[0]).toBe(false);
  });

  it('Sales (kể cả được xem giá vốn) không thấy khối nhập phí', async () => {
    for (const seesCost of [false, true]) {
      mount('SALES', seesCost, []);
      // Chờ tải xong tài khoản rồi mới kết luận khối nhập phí không hiện
      await waitFor(() => expect(served.me).toBe(true));
      await new Promise((r) => setTimeout(r, 50));
      expect((await screen.findAllByText(/20%/)).length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: /Thêm phí khác/ })).toBeNull();
      cleanup();
    }
  });
});
