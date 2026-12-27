import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { CustomerPortal } from '@/components/features/CustomerPortal';
import { RequestsScreen } from '@/components/features/RequestsScreen';
import { CompareQuotesTab } from '@/components/features/CompareQuotesTab';
import type { QuoteRequest } from '@/hooks/useQuoteRequests';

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

function stub(handler: (url: string, init?: RequestInit) => unknown) {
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

const REQ: QuoteRequest = {
  id: 'r1', code: 'YC261220-ABC123', customer_id: 'c1', customer_name: 'Khách Thử', customer_code: 'KH0001', created_by: 'khach1',
  country: 'Mỹ', destination_zip: '90001', weight_kg: 5, length_cm: 30, width_cm: 20, height_cm: 10, package_count: 2, goods: 'Quần áo', note: 'Cần gấp',
  status: 'OPEN', snapshot_code: null, handled_by: null, handled_at: null, close_reason: null, created_at: '2026-12-20T03:00:00Z',
};
const customerMe = { id: 'u9', username: 'khach1', display_name: 'Anh Khách', role: 'CUSTOMER' as const, role_label: 'Khách hàng', sees_cost: false, customer_id: 'c1' };

describe('cổng khách', () => {
  it('gửi yêu cầu đủ thông tin; kích thước thiếu một ô thì chưa cho gửi', async () => {
    const sent = stub((url, init) => {
      if (url.endsWith('/portal/requests') && init?.method === 'POST') return { ...REQ, code: 'YC261220-NEW001' };
      if (url.endsWith('/portal/summary')) return { customer: { name: 'Khách Thử', code: 'KH0001', active: true }, sales_name: 'Sales 1', requests: [] };
      return [];
    });
    wrap(<CustomerPortal me={customerMe} onLogout={() => undefined} />);
    expect(await screen.findByText(/Nhân viên phụ trách: Sales 1/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Nước nhận *'), { target: { value: ' Mỹ ' } });
    fireEvent.change(screen.getByLabelText('Cân nặng (kg) *'), { target: { value: '5,5' } });
    fireEvent.change(screen.getByLabelText('Dài (cm)'), { target: { value: '30' } });
    const button = screen.getByRole('button', { name: /Gửi yêu cầu/ });
    expect(button).toHaveProperty('disabled', true);
    expect(screen.getByText('Nhập đủ dài, rộng, cao hoặc để trống cả ba.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Rộng (cm)'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Cao (cm)'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Loại hàng'), { target: { value: 'Quần áo' } });
    fireEvent.click(button);
    expect(await screen.findByText(/Đã gửi yêu cầu YC261220-NEW001/)).toBeTruthy();
    expect(sent.find((r) => r.method === 'POST')!.body).toEqual({ country: 'Mỹ', weight_kg: 5.5, length_cm: 30, width_cm: 20, height_cm: 10, goods: 'Quần áo' });
  });

  it('F159 số kiện và kích thước đọc như ô cân: "1.000" kiện, "1.200" cm hay "50cm" không bị đọc sai hay bỏ im lặng', async () => {
    const sent = stub((url, init) => {
      if (url.endsWith('/portal/requests') && init?.method === 'POST') return { ...REQ, code: 'YC261220-NEW002' };
      if (url.endsWith('/portal/summary')) return { customer: { name: 'Khách Thử', code: 'KH0001', active: true }, sales_name: null, requests: [] };
      return [];
    });
    wrap(<CustomerPortal me={customerMe} onLogout={() => undefined} />);
    const packages = await screen.findByLabelText('Số kiện');
    fireEvent.change(screen.getByLabelText('Nước nhận *'), { target: { value: 'Mỹ' } });
    fireEvent.change(screen.getByLabelText('Cân nặng (kg) *'), { target: { value: '5' } });
    const button = screen.getByRole('button', { name: /Gửi yêu cầu/ });
    for (const bad of ['1.000', '2,5', 'abc', '0', '1001']) {
      fireEvent.change(packages, { target: { value: bad } });
      expect(button).toHaveProperty('disabled', true);
      expect(screen.getByText(/Số kiện là số nguyên từ 1 đến 1000/)).toBeTruthy();
      expect(packages.getAttribute('aria-invalid')).toBe('true');
    }
    fireEvent.change(packages, { target: { value: '1000' } });
    expect(screen.queryByText(/Số kiện là số nguyên từ 1 đến 1000/)).toBeNull();
    for (const [l, w, h] of [['50cm', '40cm', '30cm'], ['1.200', '40', '30']]) {
      fireEvent.change(screen.getByLabelText('Dài (cm)'), { target: { value: l } });
      fireEvent.change(screen.getByLabelText('Rộng (cm)'), { target: { value: w } });
      fireEvent.change(screen.getByLabelText('Cao (cm)'), { target: { value: h } });
      expect(button).toHaveProperty('disabled', true);
      const error = screen.getByText(/Kích thước gõ số/);
      const lengthBox = screen.getByLabelText('Dài (cm)');
      expect(lengthBox.getAttribute('aria-invalid')).toBe('true');
      expect(lengthBox.getAttribute('aria-describedby')).toBe(error.id);
    }
    fireEvent.change(screen.getByLabelText('Dài (cm)'), { target: { value: '120,5' } });
    expect(screen.queryByText(/Kích thước gõ số/)).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByText(/Đã gửi yêu cầu YC261220-NEW002/)).toBeTruthy();
    expect(sent.find((r) => r.method === 'POST')!.body).toEqual({ country: 'Mỹ', weight_kg: 5, length_cm: 120.5, width_cm: 40, height_cm: 30, package_count: 1000 });
  });

  it('cân nặng gõ sai (âm, 0, chữ) thì báo ngay cạnh ô, không chỉ khóa nút', async () => {
    stub((url) => (url.endsWith('/portal/summary') ? { customer: { name: 'Khách Thử', code: 'KH0001', active: true }, sales_name: null, requests: [] } : []));
    wrap(<CustomerPortal me={customerMe} onLogout={() => undefined} />);
    const weight = await screen.findByLabelText('Cân nặng (kg) *');
    fireEvent.change(screen.getByLabelText('Nước nhận *'), { target: { value: 'Mỹ' } });
    // F97: 1.200 là một nghìn hai trăm hay một phẩy hai? Không đoán, bắt viết lại
    for (const bad of ['-3', '0', 'abc', '1.200', '12.500', '0,05']) {
      fireEvent.change(weight, { target: { value: bad } });
      expect(screen.getByText(/Cân nặng phải là số từ 0,1 kg trở lên/)).toBeTruthy();
      expect(weight.getAttribute('aria-invalid')).toBe('true');
    }
    fireEvent.change(weight, { target: { value: '' } });
    expect(screen.queryByText(/Cân nặng phải là số từ 0,1 kg trở lên/)).toBeNull();
    fireEvent.change(weight, { target: { value: '2,5' } });
    expect(screen.queryByText(/Cân nặng phải là số từ 0,1 kg trở lên/)).toBeNull();
    expect(screen.getByRole('button', { name: /Gửi yêu cầu/ })).toHaveProperty('disabled', false);
  });

  it('yêu cầu đã có báo giá thì mở xem được; yêu cầu đã đóng hiện lý do', async () => {
    stub((url) => {
      if (url.endsWith('/portal/summary')) {
        return {
          customer: { name: 'Khách Thử', code: 'KH0001', active: true }, sales_name: null,
          requests: [{ ...REQ, status: 'QUOTED', snapshot_code: 'QT-9' }, { ...REQ, id: 'r2', code: 'YC261220-CLOSED', status: 'CLOSED', close_reason: 'Chưa có tuyến' }],
        };
      }
      if (url.endsWith('/portal/quotes/QT-9')) {
        return {
          snapshot_code: 'QT-9', created_at: '2026-12-20 10:00:00', customer_name: 'Khách Thử', prepared_by: 'Sales 1', currency: 'VND', chargeable_weight_kg: 5,
          total: 756000, vat_included: true, shipment: { country: 'Mỹ', destination_zip: '90001', length_cm: 30, width_cm: 20, height_cm: 10 },
          customer_view: { service_name: 'Chuyển phát nhanh', delivery_time: null, area_note: null, destination_country: 'Mỹ', origin: null, valid_until: null, extra_costs_possible: false, lines: [] },
          document: { company_name: 'K33', address: '', phone: '', email: '', website: '', tax_code: '', logo_data_url: '', terms: '' }, link_expires_at: null,
        };
      }
      return [];
    });
    wrap(<CustomerPortal me={customerMe} onLogout={() => undefined} />);
    expect(await screen.findByText('Lý do: Chưa có tuyến')).toBeTruthy();
    // Khách thấy lại số kiện đã gửi, như Sales thấy
    expect(screen.getAllByText((_, el) => el?.textContent === 'Đi Mỹ · 5 kg · 2 kiện · Quần áo').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Xem báo giá' }));
    expect(await screen.findByText('756.000 đ')).toBeTruthy();
    expect(screen.queryByText(/Link này mở được/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Quay lại/ }));
    expect(await screen.findByText('Yêu cầu của bạn')).toBeTruthy();
  });

  it('F221: đang tải danh sách và đang mở báo giá thì trình đọc màn hình được báo', async () => {
    const statusTexts = () => screen.queryAllByRole('status').map((e) => e.textContent);
    vi.stubGlobal('fetch', () => new Promise<Response>(() => undefined));
    wrap(<CustomerPortal me={customerMe} onLogout={() => undefined} />);
    expect(statusTexts()).toContain('Đang tải…');
    cleanup();
    vi.unstubAllGlobals();

    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/portal/summary')) {
        return new Response(JSON.stringify({ customer: { name: 'Khách Thử', code: 'KH0001', active: true }, sales_name: null, requests: [{ ...REQ, status: 'QUOTED', snapshot_code: 'QT-9' }] }));
      }
      return new Promise<Response>(() => undefined);
    });
    wrap(<CustomerPortal me={customerMe} onLogout={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Xem báo giá' }));
    expect(statusTexts()).toContain('Đang mở báo giá…');
  });
});

describe('hộp yêu cầu của Sales', () => {
  it('kích thước lẻ viết kiểu Việt: 30,5×20×10 cm', async () => {
    stub((url) => (url.includes('/quote-requests') ? [{ ...REQ, length_cm: 30.5 }] : []));
    wrap(<RequestsScreen onNotify={() => undefined} onQuote={() => undefined} onOpenSnapshot={() => undefined} />);
    expect(await screen.findByText(/30,5×20×10 cm/)).toBeTruthy();
  });

  it('bấm Báo giá chuyển yêu cầu đi; đóng phải ghi lý do', async () => {
    const sent = stub((url) => (url.includes('/quote-requests') ? [REQ] : []));
    const onQuote = vi.fn();
    wrap(<RequestsScreen onNotify={() => undefined} onQuote={onQuote} onOpenSnapshot={() => undefined} />);
    expect(await screen.findByText('Đi Mỹ')).toBeTruthy();
    expect(screen.getByText(/2 kiện · 30×20×10 cm · mã bưu chính 90001/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Báo giá/ }));
    expect(onQuote).toHaveBeenCalledWith(REQ);

    fireEvent.click(screen.getByRole('button', { name: `Đóng yêu cầu ${REQ.code}` }));
    const confirm = await screen.findByRole('button', { name: 'Đóng yêu cầu' });
    expect(confirm).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Lý do (khách sẽ thấy)'), { target: { value: 'Chưa có tuyến' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(sent.some((r) => r.url === '/api/v1/quote-requests/r1/close')).toBe(true));
    expect(sent.find((r) => r.url === '/api/v1/quote-requests/r1/close')!.body).toEqual({ reason: 'Chưa có tuyến' });
  });

  it('So sánh giá mở từ yêu cầu: điền sẵn, lưu phiếu gửi kèm mã yêu cầu và báo đã gửi khách', async () => {
    const option = {
      option_ref: 'REF-1', service_name: 'UPS', dest_zone: 'ZONE 1', region: 'USA', currency: 'VND', chargeable_weight_kg: 5, markup_percent: 20,
      sell_price: 900000, fuel_status: 'INCLUDED', vat_note: null, is_quotable: true, unquotable_reason: null, assumptions: [], export_block_reason: null,
      customer_message: 'Báo giá', price_list_valid_to: null, origin: null,
    };
    const sent = stub((url) => {
      if (url.endsWith('/auth/me')) return { user: { ...customerMe, id: 's1', username: 'sale1', role: 'SALES', sees_cost: false, customer_id: null } };
      if (url.includes('/customers')) return [{ id: 'c1', code: 'KH0001', name: 'Khách Thử', active: true }];
      if (url.endsWith('/quotes/compare')) return { target_date: '2026-12-20', matched_zones: [], markup_percent: 20, total_options: 1, options: [option] };
      if (url.endsWith('/quotes/simulate')) return { snapshot_code: 'QT-77', sell_price: 900000, is_quotable: true };
      if (url.includes('/quote-requests?status=QUOTED')) return [{ ...REQ, status: 'QUOTED', snapshot_code: 'QT-77' }];
      return [];
    });
    const notices: string[] = [];
    const left = vi.fn();
    wrap(<CompareQuotesTab fromRequest={REQ} onLeaveRequest={left} onNotify={(n) => notices.push(n.message)} />);
    expect(await screen.findByText(/Đang báo giá cho yêu cầu/)).toBeTruthy();
    expect((screen.getByLabelText('Nước nhận:') as HTMLInputElement).value).toBe('Mỹ');
    fireEvent.click(screen.getAllByRole('button', { name: 'So sánh giá' })[0]);
    await waitFor(() => expect(sent.some((r) => r.url.endsWith('/quotes/compare'))).toBe(true));
    expect(sent.find((r) => r.url.endsWith('/quotes/compare'))!.body).toMatchObject({ customer_id: 'c1', weight_kg: 5, length_cm: 30, width_cm: 20, height_cm: 10 });
    fireEvent.click((await screen.findAllByRole('button', { name: /Tạo phiếu/ }))[0]);
    await waitFor(() => expect(left).toHaveBeenCalled());
    expect(sent.find((r) => r.url.endsWith('/quotes/simulate'))!.body).toMatchObject({ option_ref: 'REF-1', customer_id: 'c1', request_id: 'r1', country: 'Mỹ' });
    expect(notices.at(-1)).toContain('gửi cho khách qua cổng khách');
  });

  it('F160 So sánh giá: kích thước điền sẵn 1,25 đọc lại đúng; "1.200" không bị đọc thành 1,2 cm', async () => {
    const sent = stub((url) => {
      if (url.endsWith('/auth/me')) return { user: { ...customerMe, id: 's1', username: 'sale1', role: 'SALES', sees_cost: false, customer_id: null } };
      if (url.includes('/customers')) return [{ id: 'c1', code: 'KH0001', name: 'Khách Thử', active: true }];
      if (url.endsWith('/quotes/compare')) return { target_date: '2026-12-20', matched_zones: [], markup_percent: 20, total_options: 0, options: [] };
      return [];
    });
    wrap(<CompareQuotesTab fromRequest={{ ...REQ, length_cm: 1.25 }} onLeaveRequest={() => undefined} onNotify={() => undefined} />);
    expect(await screen.findByText(/Đang báo giá cho yêu cầu/)).toBeTruthy();
    const length = screen.getByLabelText('Dài (cm)') as HTMLInputElement;
    expect(length.value).toBe('1,25');
    const compare = () => fireEvent.click(screen.getAllByRole('button', { name: 'So sánh giá' })[0]);
    fireEvent.change(length, { target: { value: '1.200' } });
    compare();
    const error = await screen.findByText(/Kích thước gõ số cm/);
    expect(length.getAttribute('aria-invalid')).toBe('true');
    expect(length.getAttribute('aria-describedby')).toBe(error.id);
    expect(sent.some((r) => r.url.endsWith('/quotes/compare'))).toBe(false);
    fireEvent.change(length, { target: { value: '120,5' } });
    compare();
    await waitFor(() => expect(sent.some((r) => r.url.endsWith('/quotes/compare'))).toBe(true));
    expect(sent.find((r) => r.url.endsWith('/quotes/compare'))!.body).toMatchObject({ length_cm: 120.5, width_cm: 20, height_cm: 10 });
  });

  it('F261 So sánh giá: yêu cầu 2000 kiện thì báo lỗi, không tự tính thành 1000 kiện (thiếu phụ phí theo kiện)', async () => {
    const sent = stub((url) => {
      if (url.endsWith('/auth/me')) return { user: { ...customerMe, id: 's1', username: 'sale1', role: 'SALES', sees_cost: false, customer_id: null } };
      if (url.endsWith('/quotes/compare')) return { target_date: '2026-12-20', matched_zones: [], markup_percent: 20, total_options: 0, options: [] };
      return [];
    });
    const notices: string[] = [];
    wrap(<CompareQuotesTab fromRequest={{ ...REQ, package_count: 2000 }} onLeaveRequest={() => undefined} onNotify={(n) => notices.push(n.message)} />);
    expect(await screen.findByText(/Đang báo giá cho yêu cầu/)).toBeTruthy();
    const compare = () => fireEvent.click(screen.getAllByRole('button', { name: 'So sánh giá' })[0]);
    compare();
    await waitFor(() => expect(notices.at(-1)).toMatch(/Số kiện là số nguyên từ 1 đến 1000/));
    expect(sent.some((r) => r.url.endsWith('/quotes/compare'))).toBe(false);
    fireEvent.change(screen.getByLabelText('Số kiện:'), { target: { value: '1000' } });
    compare();
    await waitFor(() => expect(sent.some((r) => r.url.endsWith('/quotes/compare'))).toBe(true));
    expect(sent.find((r) => r.url.endsWith('/quotes/compare'))!.body).toMatchObject({ package_count: 1000 });
  });
});
