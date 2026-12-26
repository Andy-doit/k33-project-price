import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { CompareQuotesTab } from '@/components/features/CompareQuotesTab';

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

const TOTAL = 250;
const name = (i: number) => `TEST ZONE ${String(i).padStart(3, '0')}`;
const options = Array.from({ length: TOTAL }, (_, k) => ({
  option_ref: `REF-${k + 1}`, service_name: 'TEST', dest_zone: name(k + 1), region: 'USA', currency: 'VND', chargeable_weight_kg: 5,
  markup_percent: 20, sell_price: 100000 + k * 1000, fuel_status: 'INCLUDED', vat_note: null, is_quotable: true, unquotable_reason: null,
  assumptions: [], export_block_reason: null, customer_message: 'TEST', price_list_valid_to: null, origin: null,
}));

function setup() {
  let compares = 0;
  vi.stubGlobal('fetch', async (url: string) => {
    const body = (b: unknown) => new Response(JSON.stringify(b));
    if (url.endsWith('/auth/me')) return body({ user: { id: 's1', username: 'sale1', display_name: 'Sales 1', role: 'SALES', role_label: 'Sales', sees_cost: false } });
    if (url.endsWith('/quotes/regions')) return body(['USA']);
    if (url.endsWith('/pricing-policies')) return body([{ id: 'p1', customer_id: null, region: null, markup_percent: 20, note: null, updated_by: 'a', updated_at: '2026-12-20T00:00:00Z' }]);
    if (url.endsWith('/quotes/compare')) {
      compares += 1;
      return body({ target_date: '2026-12-20', matched_zones: [], markup_percent: 20, total_options: TOTAL, options });
    }
    return body([]);
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme><CompareQuotesTab onNotify={() => undefined} /></Theme>
    </QueryClientProvider>,
  );
  return { compares: () => compares };
}
// Dò chữ trên cả trang (nhanh hơn queryAllByText với ~500 dòng)
/** Tìm nút theo chữ trên nút (getByRole chậm khi trang có hơn 500 nút "Tạo phiếu") */
const button = (label: string) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === label) ?? null;
const shown = (i: number) => (document.body.textContent ?? '').includes(name(i));

describe('N26/D34: So sánh giá nhiều lựa chọn chỉ vẽ 100 dòng rẻ nhất trước', () => {
  it('hiện 100 dòng, xem thêm từng 100, xem tất cả, thu gọn; tiêu điểm không rơi mất', async () => {
    const api = setup();
    expect(await screen.findByText(/Mức lời tối thiểu theo chính sách: 20%/)).toBeTruthy();
    fireEvent.click(button('So sánh giá')!);
    await waitFor(() => expect(shown(1)).toBe(true));
    expect(shown(100)).toBe(true);
    expect(shown(101)).toBe(false);
    expect(screen.getByText('Đang hiện 100 / 250 lựa chọn, xếp từ rẻ nhất.')).toBeTruthy();

    fireEvent.click(button('Xem thêm 100')!);
    expect(shown(200)).toBe(true);
    expect(shown(201)).toBe(false);
    expect(document.body.textContent).toContain('#200');

    // Lần cuối nút "Xem thêm" biến mất: tiêu điểm sang nút còn lại, không về đầu trang
    fireEvent.click(button('Xem thêm 50')!);
    expect(shown(250)).toBe(true);
    expect(Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.startsWith('Xem thêm'))).toBe(false);
    const toggle = button('Thu gọn về 100 dòng');
    expect(toggle).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(toggle));

    fireEvent.click(toggle!);
    expect(shown(101)).toBe(false);
    expect(document.activeElement).toBe(button('Xem tất cả (250)'));
    fireEvent.click(button('Xem tất cả (250)')!);
    expect(shown(250)).toBe(true);

    // So sánh lại thì về 100 dòng
    fireEvent.click(button('So sánh giá')!);
    await waitFor(() => expect(api.compares()).toBe(2));
    await waitFor(() => expect(shown(101)).toBe(false));
    expect(shown(100)).toBe(true);
  }, 30000);
});
