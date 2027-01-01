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

async function pick(label: string, optionName: RegExp) {
  fireEvent.keyDown(await screen.findByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: optionName }), { key: 'Enter' });
}

// Dữ liệu tự tạo
const goods = (code: string, name: string, unit: string) => ({
  id: code, partner_id: 'P1', commodity_code: code, commodity_name_vi: name, target_region: 'USA',
  surcharge_amount: 20000, surcharge_unit: unit, currency: 'VND', rule_status: 'ACTIVE', source_sheet_name: 'TEST', source_row_index: 1, notes: null,
});

describe('So sánh giá: loại hàng tính theo món / chai / cái', () => {
  it('hiện ô số lượng, chưa nhập thì không gửi, nhập rồi thì gửi kèm số lượng', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const notices: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = (b: unknown) => new Response(JSON.stringify(b));
      if (url.endsWith('/auth/me')) return body({ user: { id: 'o1', username: 'ops1', display_name: 'Ops 1', role: 'OPS', role_label: 'Ops', sees_cost: true } });
      if (url.endsWith('/quotes/regions')) return body(['USA']);
      if (url.includes('/catalog/surcharges/commodities')) return body([goods('KG_FEE', 'Phụ thu pin', 'PER_KG'), goods('ITEM_FEE', 'Phụ thu chai rượu', 'PER_ITEM')]);
      if (url.endsWith('/quotes/compare')) {
        sent.push(JSON.parse(String(init?.body)));
        return body({ target_date: '2026-12-31', matched_zones: [], markup_percent: 20, total_options: 0, options: [] });
      }
      return body([]);
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme><CompareQuotesTab onNotify={(n) => notices.push(n.message)} /></Theme>
      </QueryClientProvider>,
    );
    const compare = () => fireEvent.click(Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'So sánh giá')!);
    const countBox = () => screen.queryByLabelText(/Số lượng món \/ chai \/ cái/);

    await pick('Loại hàng & phụ thu:', /Phụ thu pin/);
    expect(countBox()).toBeNull();

    await pick('Loại hàng & phụ thu:', /Phụ thu chai rượu/);
    await waitFor(() => expect(countBox()).not.toBeNull());
    compare();
    await waitFor(() => expect(notices.some((m) => m.includes('nhập số lượng'))).toBe(true));
    expect(sent).toHaveLength(0);

    fireEvent.change(countBox()!, { target: { value: '3' } });
    compare();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ commodity_code: 'ITEM_FEE', item_count: 3 });

    // Đổi về loại hàng theo kg thì không gửi số lượng nữa
    await pick('Loại hàng & phụ thu:', /Phụ thu pin/);
    compare();
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].commodity_code).toBe('KG_FEE');
    expect(sent[1]).not.toHaveProperty('item_count');
  });

  it('Sales không xem giá vốn (danh sách không có đơn vị) vẫn thấy ô số lượng nhờ cờ needs_item_count', async () => {
    const sales = (code: string, name: string, needs: boolean) => ({
      partner_id: '', commodity_code: code, commodity_name_vi: name, surcharge_amount: 0, surcharge_unit: '', needs_item_count: needs,
    });
    vi.stubGlobal('fetch', async (url: string) => {
      const body = (b: unknown) => new Response(JSON.stringify(b));
      if (url.endsWith('/auth/me')) return body({ user: { id: 's1', username: 'sale1', display_name: 'Sale 1', role: 'SALES', role_label: 'Sales', sees_cost: false } });
      if (url.endsWith('/quotes/regions')) return body(['USA']);
      if (url.includes('/catalog/surcharges/commodities')) return body([sales('KG_FEE', 'Phụ thu pin', false), sales('ITEM_FEE', 'Phụ thu chai rượu', true)]);
      return body([]);
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme><CompareQuotesTab onNotify={() => undefined} /></Theme>
      </QueryClientProvider>,
    );
    const countBox = () => screen.queryByLabelText(/Số lượng món \/ chai \/ cái/);
    await pick('Loại hàng & phụ thu:', /Phụ thu pin/);
    expect(countBox()).toBeNull();
    await pick('Loại hàng & phụ thu:', /Phụ thu chai rượu/);
    await waitFor(() => expect(countBox()).not.toBeNull());
  });
});

describe('So sánh giá: ô chọn loại hàng', () => {
  it('N68: ảnh nhiều bảng cùng mã thì một dòng; hai đại lý trùng mã mà khác tên thì hai dòng và gửi đúng khóa', async () => {
    const row = (partner: string, name: string, sheet: string, key: string) =>
      ({ ...goods('FEE_12', name, 'PER_KG'), id: `${partner}-${sheet}`, partner_id: partner, source_sheet_name: sheet, goods_key: key });
    const sent: Array<Record<string, unknown>> = [];
    let fetched = false;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = (b: unknown) => new Response(JSON.stringify(b));
      if (url.endsWith('/auth/me')) return body({ user: { id: 'o1', username: 'ops1', display_name: 'Ops 1', role: 'OPS', role_label: 'Ops', sees_cost: true } });
      if (url.endsWith('/quotes/regions')) return body(['USA']);
      if (url.includes('/catalog/surcharges/commodities')) {
        fetched = true;
        return body([
          row('P1', 'Phụ thu hàng pin', 'Ảnh · HCM', 'FEE_12~aaaa1111'),
          row('P1', 'Phụ thu hàng pin', 'Ảnh · HN', 'FEE_12~aaaa1111'),
          row('P2', 'Phụ thu thực phẩm', 'BẢNG GIÁ', 'FEE_12~bbbb2222'),
        ]);
      }
      if (url.endsWith('/quotes/compare')) {
        sent.push(JSON.parse(String(init?.body)));
        const option = {
          option_ref: 'REF-1', service_name: 'TEST', dest_zone: 'TEST ZONE', region: 'USA', currency: 'VND', chargeable_weight_kg: 5,
          markup_percent: 20, sell_price: 240000, fuel_status: 'INCLUDED', vat_note: null, is_quotable: true, unquotable_reason: null,
          assumptions: [], export_block_reason: null, customer_message: 'TEST', price_list_valid_to: null, origin: null,
        };
        return body({ target_date: '2026-12-31', matched_zones: [], markup_percent: 20, total_options: 1, options: [option] });
      }
      if (url.endsWith('/quotes/simulate')) {
        sent.push(JSON.parse(String(init?.body)));
        return body({ snapshot_code: 'QT-1', sell_price: 240000, is_quotable: true });
      }
      return body([]);
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme><CompareQuotesTab onNotify={() => undefined} /></Theme>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(fetched).toBe(true));
    fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Loại hàng & phụ thu:' }), { key: 'ArrowDown' });
    const options = await screen.findAllByRole('option', { name: /Phụ thu/ });
    expect(options.map((o) => o.textContent)).toEqual(['Phụ thu hàng pin · Ảnh · HCM, Ảnh · HN', 'Phụ thu thực phẩm · BẢNG GIÁ']);
    expect(errors.mock.calls.some((c) => String(c[0]).includes('same key'))).toBe(false);
    errors.mockRestore();
    fireEvent.keyDown(options[1], { key: 'Enter' });
    fireEvent.click(Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'So sánh giá')!);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ commodity_code: 'FEE_12', commodity_key: 'FEE_12~bbbb2222' });
    // Tạo phiếu từ dòng đã so: phiếu tính đúng loại hàng đã so
    fireEvent.click((await screen.findAllByRole('button', { name: /Tạo phiếu/ }))[0]);
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ option_ref: 'REF-1', commodity_code: 'FEE_12', commodity_key: 'FEE_12~bbbb2222' });
  });

  it('danh sách loại hàng tải lại mà loại đang chọn không còn: về "Hàng thường", báo chọn lại, không gửi khóa cũ thay cho mã', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const notices: string[] = [];
    let key = 'FEE_12~aaaa1111';
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = (b: unknown) => new Response(JSON.stringify(b));
      if (url.endsWith('/auth/me')) return body({ user: { id: 'o1', username: 'ops1', display_name: 'Ops 1', role: 'OPS', role_label: 'Ops', sees_cost: true } });
      if (url.endsWith('/quotes/regions')) return body(['USA']);
      if (url.includes('/catalog/surcharges/commodities')) return body([{ ...goods('FEE_12', 'Phụ thu hàng pin', 'PER_KG'), goods_key: key }]);
      if (url.endsWith('/quotes/compare')) {
        sent.push(JSON.parse(String(init?.body)));
        return body({ target_date: '2026-12-31', matched_zones: [], markup_percent: 20, total_options: 0, options: [] });
      }
      return body([]);
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Theme><CompareQuotesTab onNotify={(n) => notices.push(n.message)} /></Theme>
      </QueryClientProvider>,
    );
    await pick('Loại hàng & phụ thu:', /Phụ thu hàng pin/);
    // Người duyệt sửa tên: khóa đổi, danh sách tải lại
    key = 'FEE_12~cccc3333';
    await client.invalidateQueries({ queryKey: ['commodities'] });
    await waitFor(() => expect(notices.some((m) => m.includes('chọn lại'))).toBe(true));
    fireEvent.click(Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'So sánh giá')!);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].commodity_code).toBe('GENERAL');
    expect(sent[0]).not.toHaveProperty('commodity_key');
  });
});
