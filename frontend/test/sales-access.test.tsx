import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { UsersScreen } from '@/components/features/admin/UsersScreen';
import { CompareQuotesTab } from '@/components/features/CompareQuotesTab';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Handler = (url: string, init?: RequestInit) => unknown;
function stub(handler: Handler) {
  const sent: Array<{ method: string; url: string; body: unknown }> = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    sent.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(handler(url, init) ?? []));
  });
  return sent;
}

const wrap = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>{ui}</Theme>
    </QueryClientProvider>,
  );

const saleMe = { user: { id: 's1', username: 'sale1', display_name: 'Sales 1', role: 'SALES', role_label: 'Kinh doanh (Sales)', sees_cost: false } };

describe('quyền xem giá vốn', () => {
  it('Quản trị bật "Xem giá vốn" cho một Sales thì gửi đúng lệnh', async () => {
    const sent = stub((url) => {
      if (url.endsWith('/auth/me')) return { user: { ...saleMe.user, id: 'a1', role: 'ADMIN', sees_cost: true } };
      if (url.includes('/api/v1/users')) {
        return [{ id: 's1', username: 'sale1', display_name: 'Sales 1', role: 'SALES', can_see_cost: false, active: true, created_at: '2026-12-20T00:00:00Z', last_seen_at: null }];
      }
      return [];
    });
    wrap(<UsersScreen onNotify={() => undefined} />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Cho Sales 1 xem giá vốn' }));
    await waitFor(() => expect(sent.some((r) => r.method === 'PATCH')).toBe(true));
    expect(sent.find((r) => r.method === 'PATCH')).toEqual({ method: 'PATCH', url: '/api/v1/users/s1', body: { can_see_cost: true } });
  });

  it('Sales không xem giá vốn: không có ô "thông tin nội bộ", lưu phiếu bằng mã lựa chọn', async () => {
    const option = {
      option_ref: 'REF-123', service_name: 'UPS', dest_zone: 'ZONE 1', region: 'USA', currency: 'VND', chargeable_weight_kg: 5,
      markup_percent: 20, sell_price: 1200000, fuel_status: 'INCLUDED', vat_note: null, is_quotable: true, unquotable_reason: null,
      assumptions: [], export_block_reason: null, customer_message: 'Báo giá', price_list_valid_to: null, origin: null,
    };
    const sent = stub((url) => {
      if (url.endsWith('/auth/me')) return saleMe;
      if (url.endsWith('/quotes/regions')) return ['USA'];
      if (url.endsWith('/pricing-policies')) return [{ id: 'p1', customer_id: null, region: null, markup_percent: 20, note: null, updated_by: 'a', updated_at: '2026-12-20T00:00:00Z' }];
      if (url.endsWith('/quotes/compare')) return { target_date: '2026-12-20', matched_zones: [], markup_percent: 20, total_options: 1, options: [option] };
      if (url.endsWith('/quotes/simulate')) return { snapshot_code: 'QT-1', sell_price: 1200000, is_quotable: true };
      return [];
    });
    wrap(<CompareQuotesTab onNotify={() => undefined} />);
    expect(await screen.findByText(/Mức lời tối thiểu theo chính sách: 20%/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'So sánh giá' })[0]);
    const save = await screen.findAllByRole('button', { name: /Tạo phiếu/ });
    expect(screen.queryByText(/Hiện thông tin nội bộ/)).toBeNull();
    fireEvent.click(save[0]);
    await waitFor(() => expect(sent.some((r) => r.url.endsWith('/quotes/simulate'))).toBe(true));
    const body = sent.find((r) => r.url.endsWith('/quotes/simulate'))!.body as Record<string, unknown>;
    expect(body.option_ref).toBe('REF-123');
    expect(body.service_code).toBeUndefined();
    expect(sent.some((r) => r.url.includes('/api/v1/rates'))).toBe(false);
  });

  it('chưa chỉnh biên lãi: ô hiện mức chính sách, không gửi 0% lên máy chủ; chỉnh rồi thì gửi đúng số đã chọn', async () => {
    const sent = stub((url) => {
      if (url.endsWith('/auth/me')) return { user: { ...saleMe.user, id: 'o1', role: 'OPS', sees_cost: true } };
      if (url.endsWith('/quotes/regions')) return ['USA'];
      if (url.endsWith('/pricing-policies')) return [{ id: 'p1', customer_id: null, region: null, markup_percent: 15, note: null, updated_by: 'a', updated_at: '2026-12-20T00:00:00Z' }];
      if (url.endsWith('/quotes/compare')) return { target_date: '2026-12-20', matched_zones: [], markup_percent: 15, total_options: 0, options: [] };
      return [];
    });
    wrap(<CompareQuotesTab onNotify={() => undefined} />);
    const input = (await screen.findByRole('spinbutton', { name: /Nhập % biên lãi/ })) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('15'));
    fireEvent.click(screen.getAllByRole('button', { name: 'So sánh giá' })[0]);
    await waitFor(() => expect(sent.some((r) => r.url.endsWith('/quotes/compare'))).toBe(true));
    expect((sent.find((r) => r.url.endsWith('/quotes/compare'))!.body as Record<string, unknown>).markup_percent).toBeUndefined();

    fireEvent.click(screen.getByRole('radio', { name: '+8%' }));
    expect(await screen.findByText(/bạn đang chọn thấp hơn mức này/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'So sánh giá' })[0]);
    await waitFor(() => expect(sent.filter((r) => r.url.endsWith('/quotes/compare')).length).toBe(2));
    expect((sent.filter((r) => r.url.endsWith('/quotes/compare'))[1].body as Record<string, unknown>).markup_percent).toBe(8);
  });
});
