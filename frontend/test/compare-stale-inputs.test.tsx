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

// Dữ liệu tự tạo
const option = {
  option_ref: 'REF-1', service_name: 'TEST', dest_zone: 'TEST ZONE', region: 'USA', currency: 'VND', chargeable_weight_kg: 5,
  markup_percent: 20, sell_price: 100000, fuel_status: 'INCLUDED', vat_note: null, is_quotable: true, unquotable_reason: null,
  assumptions: [], export_block_reason: null, customer_message: 'TEST', price_list_valid_to: null, origin: null,
};

describe('So sánh giá: đổi thông số sau khi so sánh', () => {
  it('báo giá đang hiện là của lần trước; so sánh lại thì hết báo', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const body = (b: unknown) => new Response(JSON.stringify(b));
      if (url.endsWith('/auth/me')) return body({ user: { id: 's1', username: 'sale1', display_name: 'Sales 1', role: 'SALES', role_label: 'Sales', sees_cost: false } });
      if (url.endsWith('/quotes/regions')) return body(['USA']);
      if (url.endsWith('/pricing-policies')) return body([{ id: 'p1', customer_id: null, region: null, markup_percent: 20, note: null, updated_by: 'a', updated_at: '2026-12-20T00:00:00Z' }]);
      if (url.endsWith('/quotes/compare')) return body({ target_date: '2026-12-20', matched_zones: [], markup_percent: 20, total_options: 1, options: [option] });
      return body([]);
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme><CompareQuotesTab onNotify={() => undefined} /></Theme>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/Mức lời tối thiểu theo chính sách: 20%/)).toBeTruthy();
    const compare = () => fireEvent.click(Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'So sánh giá')!);
    compare();
    await waitFor(() => expect((document.body.textContent ?? '').includes('Giá cho:')).toBe(true));
    const note = () => (document.body.textContent ?? '').includes('bạn vừa đổi thông số');
    expect(note()).toBe(false);
    fireEvent.change(screen.getByLabelText('Trọng lượng (kg):'), { target: { value: '7' } });
    expect(note()).toBe(true);
    compare();
    await waitFor(() => expect(note()).toBe(false));
  });
});
