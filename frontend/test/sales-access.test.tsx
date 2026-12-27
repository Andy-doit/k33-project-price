import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { UsersScreen } from '@/components/features/admin/UsersScreen';
import { CompareQuotesTab } from '@/components/features/CompareQuotesTab';
import { CustomersScreen } from '@/components/features/CustomersScreen';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  // Radix Select cần mấy hàm trình duyệt mà jsdom không có
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
});

/** Chọn một mục trong ô chọn (Radix Select) bằng bàn phím, như người dùng */
async function pick(label: string, optionName: RegExp) {
  fireEvent.keyDown(await screen.findByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: optionName }), { key: 'Enter' });
}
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
    const input = (await screen.findByRole('textbox', { name: /Nhập % biên lãi/ })) as HTMLInputElement;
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

describe('khách hàng', () => {
  const customer = (id: string, name: string) => ({
    id, code: id.toUpperCase(), name, contact_name: null, phone: null, email: null, note: null,
    sales_user_id: 's1', sales_name: 'Sales 1', active: true, created_at: '2026-12-20T00:00:00Z',
  });
  const option = {
    option_ref: 'REF-1', service_name: 'UPS', dest_zone: 'ZONE 1', region: 'USA', currency: 'VND', chargeable_weight_kg: 5,
    markup_percent: 12, sell_price: 1000000, fuel_status: 'INCLUDED', vat_note: null, is_quotable: true, unquotable_reason: null,
    assumptions: [], export_block_reason: null, customer_message: 'Báo giá', price_list_valid_to: null, origin: null,
  };

  it('chọn khách: áp mức lời của khách, so sánh và lưu phiếu theo khách của lần so sánh', async () => {
    const sent = stub((url) => {
      if (url.endsWith('/auth/me')) return saleMe;
      if (url.endsWith('/quotes/regions')) return ['USA'];
      if (url.includes('/api/v1/customers')) return [customer('kh1', 'An Bình'), customer('kh2', 'Bình Minh')];
      if (url.endsWith('/pricing-policies')) {
        return [
          { id: 'p1', customer_id: null, region: null, markup_percent: 20, note: null, updated_by: 'a', updated_at: '2026-12-20T00:00:00Z' },
          { id: 'p2', customer_id: 'kh1', region: null, markup_percent: 12, note: null, updated_by: 'a', updated_at: '2026-12-20T00:00:00Z' },
        ];
      }
      if (url.endsWith('/quotes/compare')) return { target_date: '2026-12-20', matched_zones: [], markup_percent: 12, total_options: 1, options: [option] };
      if (url.endsWith('/quotes/simulate')) return { snapshot_code: 'QT-1', sell_price: 1000000, is_quotable: true };
      return [];
    });
    wrap(<CompareQuotesTab onNotify={() => undefined} />);
    await pick('Khách hàng:', /An Bình/);
    expect(await screen.findByText(/Mức lời tối thiểu theo chính sách: 12%/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'So sánh giá' })[0]);
    expect(await screen.findByText(/An Bình \(KH1\)/)).toBeTruthy();
    expect((sent.find((r) => r.url.endsWith('/quotes/compare'))!.body as Record<string, unknown>).customer_id).toBe('kh1');

    // Đổi khách sau khi so sánh: phiếu vẫn theo khách của giá đang hiện, và có nhắc so sánh lại
    await pick('Khách hàng:', /Bình Minh/);
    expect(await screen.findByText(/bạn vừa đổi khách/)).toBeTruthy();
    fireEvent.click((await screen.findAllByRole('button', { name: /Tạo phiếu/ }))[0]);
    await waitFor(() => expect(sent.some((r) => r.url.endsWith('/quotes/simulate'))).toBe(true));
    expect((sent.find((r) => r.url.endsWith('/quotes/simulate'))!.body as Record<string, unknown>).customer_id).toBe('kh1');
  });

  it('Sales thấy khách của mình nhưng không có ô giao khách hay nút khóa', async () => {
    stub((url) => {
      if (url.endsWith('/auth/me')) return saleMe;
      if (url.includes('/api/v1/customers')) return [customer('kh1', 'An Bình')];
      if (url.includes('/api/v1/users')) throw new Error('Sales không được gọi danh sách tài khoản');
      return [];
    });
    wrap(<CustomersScreen onNotify={() => undefined} />);
    expect(await screen.findByText('An Bình')).toBeTruthy();
    expect(screen.getByText('Sales 1')).toBeTruthy();
    expect(screen.queryByLabelText('Sales phụ trách An Bình')).toBeNull();
    expect(screen.queryByRole('button', { name: /Khóa/ })).toBeNull();
  });
});

describe('khách của Sales đã khóa (Quản trị)', () => {
  it('ô Sales phụ trách vẫn giữ người cũ nhưng ghi rõ đã khóa, nên giao lại', async () => {
    const adminMe = { user: { id: 'a1', username: 'admin', display_name: 'Quản trị', role: 'ADMIN', role_label: 'Quản trị', sees_cost: true } };
    stub((url) => {
      if (url.endsWith('/auth/me')) return adminMe;
      if (url.includes('/api/v1/customers')) return [{ id: 'kh1', code: 'KH1', name: 'An Bình', contact_name: null, phone: null, email: null, note: null, sales_user_id: 'old', sales_name: 'Sales Cũ', active: true, created_at: '2026-12-20T00:00:00Z' }];
      if (url.includes('/api/v1/users')) return [{ id: 's2', username: 'sale2', display_name: 'Sales Mới', role: 'SALES', active: true, can_see_cost: false }];
      return [];
    });
    wrap(<CustomersScreen onNotify={() => undefined} />);
    const trigger = await screen.findByLabelText('Sales phụ trách An Bình');
    await waitFor(() => expect(trigger.textContent).toBe('Sales Cũ (đã khóa, nên giao lại)'));
  });

  const adminCustomers = (users: () => unknown) =>
    stub((url) => {
      if (url.endsWith('/auth/me')) return { user: { id: 'a1', username: 'admin', display_name: 'Quản trị', role: 'ADMIN', role_label: 'Quản trị', sees_cost: true } };
      if (url.includes('/api/v1/customers')) return [{ id: 'kh1', code: 'KH1', name: 'An Bình', contact_name: null, phone: null, email: null, note: null, sales_user_id: 'old', sales_name: 'Sales Cũ', active: true, created_at: '2026-12-20T00:00:00Z' }];
      if (url.includes('/api/v1/users')) return users();
      return [];
    });

  it('F266: người phụ trách chỉ đổi vai trò (vẫn hoạt động) thì không gọi là đã khóa', async () => {
    adminCustomers(() => [{ id: 'old', username: 'sale-cu', display_name: 'Sales Cũ', role: 'OPS', active: true, can_see_cost: false }]);
    wrap(<CustomersScreen onNotify={() => undefined} />);
    const trigger = await screen.findByLabelText('Sales phụ trách An Bình');
    await waitFor(() => expect(trigger.textContent).toBe('Sales Cũ (không còn là Sales, nên giao lại)'));
  });

  it('F266: chưa tải được danh sách tài khoản thì chỉ ghi tên, không kết luận đã khóa', async () => {
    adminCustomers(() => {
      throw new Error('máy chủ lỗi');
    });
    wrap(<CustomersScreen onNotify={() => undefined} />);
    const trigger = await screen.findByLabelText('Sales phụ trách An Bình');
    await waitFor(() => expect(trigger.textContent).toBe('Sales Cũ'));
    expect(trigger.textContent).not.toMatch(/đã khóa/);
  });
});

describe('ô cân ở So sánh giá', () => {
  const compareStub = () =>
    stub((url) => {
      if (url.endsWith('/auth/me')) return saleMe;
      if (url.endsWith('/quotes/regions')) return ['USA'];
      if (url.endsWith('/quotes/compare')) return { target_date: '2026-12-20', matched_zones: [], markup_percent: 0, total_options: 0, options: [] };
      return [];
    });

  it('F90: xoá trắng ô rồi gõ "30,5" thì so giá đúng 30,5 kg, không nhảy về 0,5', async () => {
    const sent = compareStub();
    wrap(<CompareQuotesTab onNotify={() => undefined} />);
    const input = (await screen.findByLabelText('Trọng lượng (kg):')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: '30,5' } });
    expect(input.value).toBe('30,5');
    fireEvent.click(screen.getAllByRole('button', { name: 'So sánh giá' })[0]);
    await waitFor(() => expect(sent.some((r) => r.url.endsWith('/quotes/compare'))).toBe(true));
    expect((sent.find((r) => r.url.endsWith('/quotes/compare'))!.body as Record<string, unknown>).weight_kg).toBe(30.5);
  });

  it('F90: ô cân trống thì báo lỗi, không gửi so giá', async () => {
    const sent = compareStub();
    const notes: string[] = [];
    wrap(<CompareQuotesTab onNotify={(n) => notes.push(n.message)} />);
    const input = (await screen.findByLabelText('Trọng lượng (kg):')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'So sánh giá' })[0]);
    await waitFor(() => expect(notes.some((m) => /Trọng lượng/.test(m))).toBe(true));
    expect(sent.some((r) => r.url.endsWith('/quotes/compare'))).toBe(false);
  });

  it('F92: so giá ở 30,5 kg rồi sửa ô thành 50 thì phiếu vẫn lưu theo 30,5 kg đã thấy', async () => {
    const option = {
      option_ref: 'REF-1', service_name: 'Dịch vụ TEST', dest_zone: 'ZONE 1', region: 'USA', currency: 'VND', chargeable_weight_kg: 31,
      markup_percent: 0, sell_price: 1000000, fuel_status: 'INCLUDED', vat_note: null, is_quotable: true, unquotable_reason: null,
      assumptions: [], export_block_reason: null, customer_message: 'Báo giá TEST', price_list_valid_to: null, origin: null,
    };
    const sent = stub((url) => {
      if (url.endsWith('/auth/me')) return saleMe;
      if (url.endsWith('/quotes/regions')) return ['USA'];
      if (url.endsWith('/quotes/compare')) return { target_date: '2026-12-20', matched_zones: [], markup_percent: 0, total_options: 1, options: [option] };
      if (url.endsWith('/quotes/simulate')) return { snapshot_code: 'QT-TEST', sell_price: 1000000, is_quotable: true };
      return [];
    });
    wrap(<CompareQuotesTab onNotify={() => undefined} />);
    const input = (await screen.findByLabelText('Trọng lượng (kg):')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '30,5' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'So sánh giá' })[0]);
    const save = await screen.findAllByRole('button', { name: /Tạo phiếu/ });
    fireEvent.change(input, { target: { value: '50' } });
    fireEvent.click(save[0]);
    await waitFor(() => expect(sent.some((r) => r.url.endsWith('/quotes/simulate'))).toBe(true));
    expect((sent.find((r) => r.url.endsWith('/quotes/simulate'))!.body as Record<string, unknown>).weight_kg).toBe(30.5);
  });
});

describe('nhãn PPXD ở So sánh giá', () => {
  it('F104: giá bán đã tính PPXD thì không ghi "Chưa gồm PPXD" cạnh giá; bảng bị khóa vẫn ghi theo cước gốc', async () => {
    const base = {
      dest_zone: 'ZONE 1', region: 'USA', currency: 'VND', chargeable_weight_kg: 5, markup_percent: 0, vat_note: null,
      assumptions: [], export_block_reason: null, customer_message: 'Báo giá', price_list_valid_to: null, origin: null,
    };
    const options = [
      { ...base, option_ref: 'R1', service_name: 'Dịch vụ cộng PPXD', sell_price: 1100000, fuel_status: 'EXCL', is_quotable: true, unquotable_reason: null },
      { ...base, option_ref: 'R2', service_name: 'Dịch vụ gồm PPXD', sell_price: 1200000, fuel_status: 'INCLUDED', is_quotable: true, unquotable_reason: null },
      { ...base, option_ref: 'R3', service_name: 'Dịch vụ bị khóa', sell_price: null, fuel_status: 'EXCL', is_quotable: false, unquotable_reason: 'Chưa có % PPXD' },
    ];
    stub((url) => {
      if (url.endsWith('/auth/me')) return saleMe;
      if (url.endsWith('/quotes/regions')) return ['USA'];
      if (url.endsWith('/quotes/compare')) return { target_date: '2026-12-20', matched_zones: [], markup_percent: 0, total_options: 3, options };
      return [];
    });
    wrap(<CompareQuotesTab onNotify={() => undefined} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'So sánh giá' })[0]);
    await screen.findAllByRole('button', { name: /Tạo phiếu/ });
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/PPXD chưa gồm ppxd/i);
    expect(screen.getAllByText('Đã cộng PPXD vào giá').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Đã gồm PPXD').length).toBeGreaterThan(0);
    // Lựa chọn bị khóa: chưa có giá nên vẫn nói đúng tình trạng cước gốc
    expect(screen.getAllByText('Chưa gồm PPXD').length).toBeGreaterThan(0);
  });
});

describe('lý do chưa gửi khách ở So sánh giá', () => {
  it('F147: dịch vụ có 2 bảng giá song song hoặc ZIP tính tạm thì hiện lời cảnh báo ngay trên dòng, không chỉ khóa nút Copy', async () => {
    const base = {
      dest_zone: 'ZONE 1', region: 'USA', currency: 'VND', chargeable_weight_kg: 2, markup_percent: 0, vat_note: null,
      fuel_status: 'INCLUDED', is_quotable: true, unquotable_reason: null, sell_price: 350000,
      customer_message: null, price_list_valid_to: null, origin: null,
    };
    const options = [
      { ...base, option_ref: 'R1', service_name: 'Dịch vụ TEST song song',
        assumptions: [{ code: 'PARALLEL_PRICE_TABLES', messageVi: 'Dịch vụ này đang có 2 bảng giá dùng song song (TEST).', priceImpact: 'UNKNOWN' }],
        export_block_reason: 'Dịch vụ này đang có nhiều bảng giá dùng song song nên chưa biết lấy giá nào, chưa gửi khách được.' },
      { ...base, option_ref: 'R2', service_name: 'Dịch vụ TEST ZIP tạm',
        assumptions: [{ code: 'REMOTE_ZIP_PROVISIONAL', messageVi: 'ZIP TEST có nhiều mức phí vùng xa, đang tính tạm.', priceImpact: 'UNKNOWN' }],
        export_block_reason: 'ZIP có nhiều mức phí vùng xa, đang tính giá tạm theo mức cao hơn nên chưa gửi khách được.' },
    ];
    stub((url) => {
      if (url.endsWith('/auth/me')) return saleMe;
      if (url.endsWith('/quotes/regions')) return ['USA'];
      if (url.endsWith('/quotes/compare')) return { target_date: '2026-12-20', matched_zones: [], markup_percent: 0, total_options: 2, options };
      return [];
    });
    wrap(<CompareQuotesTab onNotify={() => undefined} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'So sánh giá' })[0]);
    await screen.findAllByRole('button', { name: /Tạo phiếu/ });
    expect(screen.getAllByText('Dịch vụ này đang có 2 bảng giá dùng song song (TEST).').length).toBeGreaterThan(0);
    expect(screen.getAllByText('ZIP TEST có nhiều mức phí vùng xa, đang tính tạm.').length).toBeGreaterThan(0);
    for (const b of screen.getAllByRole('button', { name: /Copy/ })) expect((b as HTMLButtonElement).disabled).toBe(true);
  });
});
