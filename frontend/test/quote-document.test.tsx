import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { NotificationBell } from '@/components/blocks/NotificationBell';
import { QuoteDocumentScreen } from '@/components/features/admin/QuoteDocumentScreen';
import { QuoteSnapshotsTab } from '@/components/features/QuoteSnapshotsTab';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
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

const DOC = {
  company_name: 'Công ty Thử', address: 'Số thử', phone: '0900 000 000', email: '', website: '', tax_code: '',
  logo_data_url: 'data:image/png;base64,iVBORw0KGgo=', terms: 'Thanh toán trong 7 ngày\nHàng cấm không nhận',
};

describe('chuông thông báo', () => {
  const items = [
    { id: 'expired:b1:2026-12-19', level: 'danger', title: 'Bảng giá A đã hết hạn ngày 19/12/2026', detail: 'Các tuyến đang tạm khóa.', nav: 'assistant', batch_id: 'b1' },
    { id: 'pending:b4:2', level: 'warn', title: 'File x.xlsx còn 2 câu phải trả lời', detail: 'Trả lời xong mới duyệt.', nav: 'assistant', batch_id: 'b4' },
  ];

  it('số đỏ là việc mới; mở chuông thì hết số, bấm một việc thì mở đúng màn', async () => {
    stub((url) => (url.endsWith('/notifications') ? items : []));
    const opened = vi.fn();
    wrap(<NotificationBell username="ops1" onOpenItem={opened} />);
    const bell = await screen.findByRole('button', { name: 'Thông báo, 2 việc mới' });
    fireEvent.click(bell);
    const popup = await screen.findByText('Việc cần để ý');
    expect(screen.getByRole('button', { name: 'Thông báo' })).toBeTruthy();
    fireEvent.click(within(popup.parentElement as HTMLElement).getByRole('button', { name: /còn 2 câu/ }));
    expect(opened).toHaveBeenCalledWith(expect.objectContaining({ batch_id: 'b4', nav: 'assistant' }));
    expect(JSON.parse(window.localStorage.getItem('k33.seen-notices.ops1') ?? '[]')).toEqual(items.map((i) => i.id));
  });

  it('không có việc gì thì nói rõ', async () => {
    stub(() => []);
    wrap(<NotificationBell username="sale1" onOpenItem={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thông báo' }));
    expect(await screen.findByText('Không có việc gì cần để ý lúc này.')).toBeTruthy();
  });
});

describe('mẫu phiếu báo giá', () => {
  it('Quản trị sửa ô, xem trước đổi theo, lưu gửi đủ thông tin; chọn ảnh SVG bị từ chối', async () => {
    const sent = stub((url, init) => (url.endsWith('/settings/quote-document') ? (init?.method === 'PUT' ? JSON.parse(String(init.body)) : DOC) : []));
    wrap(<QuoteDocumentScreen onNotify={() => undefined} />);
    const phone = await screen.findByLabelText('Điện thoại');
    await waitFor(() => expect((phone as HTMLInputElement).value).toBe('0900 000 000'));
    expect(screen.getByRole('button', { name: 'Lưu' })).toHaveProperty('disabled', true);
    fireEvent.change(phone, { target: { value: '0911 111 111' } });
    expect(await screen.findByText(/ĐT: 0911 111 111/)).toBeTruthy();
    expect(screen.getByText('Hàng cấm không nhận')).toBeTruthy();

    const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });
    fireEvent.change(screen.getByLabelText('Logo'), { target: { files: [svg] } });
    expect(await screen.findByText('Chỉ nhận ảnh PNG, JPG hoặc WebP.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(sent.some((r) => r.method === 'PUT')).toBe(true));
    expect(sent.find((r) => r.method === 'PUT')!.body).toEqual({ ...DOC, phone: '0911 111 111' });
  });
});

describe('phiếu in', () => {
  it('in logo, thông tin công ty, người lập và điều khoản; mở từ màn khách thì lọc sẵn theo khách', async () => {
    const snap = {
      id: 's1', snapshot_code: 'QT-1', is_preview: false, partner_id: null, service_code: null, region: 'USA', actual_weight_kg: 5, chargeable_weight_kg: 5,
      level1_raw_rate: null, level2_baseline: null, level3_final: 756000, is_quotable: true, p0_handoff_id: null, customer_id: 'c1', customer_name: 'Khách Thử',
      created_by: 'sale1', created_by_name: 'Nguyễn Thử', currency: 'VND', unquotable_reason: null, request_payload: {}, breakdown: [], export_block_reason: null,
      customer_view: { service_name: 'Chuyển phát nhanh', delivery_time: null, destination_country: 'Mỹ', origin: null, valid_until: '2026-12-27', lines: [], extra_costs_possible: false, area_note: null },
      created_at: '2026-12-20 10:00:00',
    };
    const sent = stub((url) => {
      if (url.endsWith('/settings/quote-document')) return DOC;
      if (url.includes('/quotes/snapshots')) return [snap];
      if (url.includes('/customers')) return [{ id: 'c1', code: 'KH0001', name: 'Khách Thử', active: true }];
      return [];
    });
    wrap(<QuoteSnapshotsTab initialCustomerId="c1" onConsumedInitialCustomer={() => undefined} />);
    await waitFor(() => expect(sent.some((r) => r.url.includes('/quotes/snapshots') && r.url.includes('customer_id=c1'))).toBe(true));
    expect(await screen.findByText('bởi Nguyễn Thử')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Xem & In PDF/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByAltText('Logo Công ty Thử')).toBeTruthy();
    expect(within(dialog).getByText(/Số thử · ĐT: 0900 000 000/)).toBeTruthy();
    expect(within(dialog).getByText(/Người lập: Nguyễn Thử/)).toBeTruthy();
    expect(within(dialog).getByText('Thanh toán trong 7 ngày')).toBeTruthy();
  });

  it('F297: phiếu in ghi VAT theo dòng VAT đã tính, không theo tick "Xuất hóa đơn VAT"', async () => {
    const snap = (vat_included: boolean | undefined) => ({
      id: 's1', snapshot_code: 'QT-1', is_preview: false, partner_id: null, service_code: null, region: 'USA', actual_weight_kg: 5, chargeable_weight_kg: 5,
      level1_raw_rate: null, level2_baseline: null, level3_final: 756000, is_quotable: true, p0_handoff_id: null, customer_id: null, customer_name: 'Khách Thử',
      created_by: 'sale1', created_by_name: null, currency: 'VND', unquotable_reason: null, request_payload: { requireVat: false }, breakdown: [], export_block_reason: null,
      customer_view: { service_name: 'TEST', delivery_time: null, destination_country: 'Mỹ', origin: null, valid_until: '2026-12-27', lines: [], extra_costs_possible: false, area_note: null, vat_included },
      created_at: '2026-12-20 10:00:00',
    });
    for (const [vat, label] of [[true, 'Tổng cước (đã gồm VAT)'], [undefined, 'Tổng cước (chưa gồm VAT)']] as const) {
      stub((url) => {
        if (url.endsWith('/settings/quote-document')) return DOC;
        if (url.includes('/quotes/snapshots')) return [snap(vat)];
        return [];
      });
      const { unmount } = wrap(<QuoteSnapshotsTab />);
      fireEvent.click(await screen.findByRole('button', { name: /Xem & In PDF/ }));
      expect(within(await screen.findByRole('dialog')).getByText(label)).toBeTruthy();
      unmount();
    }
  });
});

describe('F231: lịch sử báo giá chỉ hiện 50 phiếu mới nhất', () => {
  const row = (i: number) => ({
    id: `s${i}`, snapshot_code: `QT-${i}`, region: 'ALL', service_code: 'X', partner_id: 'P', chargeable_weight: 1, level3_final: 1000, is_quotable: true,
    customer_id: null, customer_name: null, created_by: 'sale1', created_by_name: null, currency: 'VND', request_payload: {}, breakdown: [],
    export_block_reason: null, created_at: '2026-12-20 10:00:00',
  });
  it('đủ 50 phiếu thì nói rõ còn phiếu cũ hơn và cách tìm; ít hơn thì không', async () => {
    stub((url) => (url.includes('/quotes/snapshots') ? Array.from({ length: 50 }, (_, i) => row(i)) : []));
    wrap(<QuoteSnapshotsTab />);
    expect(await screen.findByText(/Đang hiện 50 phiếu mới nhất\. Phiếu cũ hơn vẫn được lưu/)).toBeTruthy();
    cleanup();
    stub((url) => (url.includes('/quotes/snapshots') ? Array.from({ length: 49 }, (_, i) => row(i)) : []));
    wrap(<QuoteSnapshotsTab />);
    expect(await screen.findByText('QT-48')).toBeTruthy();
    expect(screen.queryByText(/Đang hiện 50 phiếu mới nhất/)).toBeNull();
  });
});

describe('link gửi khách', () => {
  it('tạo link thì hiện link đầy đủ một lần; danh sách cho biết khách đã mở chưa và thu hồi được', async () => {
    const { QuoteSharePanel } = await import('@/components/blocks/QuoteSharePanel');
    let shares = [{ id: 'sh1', snapshot_code: 'QT-1', created_by: 'sale1', created_at: '2026-12-20T03:00:00Z', expires_at: '2099-01-01T00:00:00Z', revoked: false, view_count: 2, last_viewed_at: '2026-12-20T04:00:00Z' }];
    const sent = stub((url, init) => {
      if (url.endsWith('/revoke')) {
        shares = [];
        return { id: 'sh1', snapshot_code: 'QT-1', revoked: true };
      }
      if (url.endsWith('/shares') && init?.method === 'POST') return { ...shares[0], id: 'sh2', token: 'TOKEN_abc123' };
      if (url.endsWith('/shares')) return shares;
      return [];
    });
    wrap(<QuoteSharePanel code="QT-1" />);
    expect(await screen.findByText(/khách đã mở 2 lần/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tạo link' }));
    const link = (await screen.findByLabelText('Link báo giá')) as HTMLInputElement;
    expect(link.value).toBe(`${window.location.origin}/q/TOKEN_abc123`);
    fireEvent.click(screen.getAllByRole('button', { name: 'Thu hồi' })[0]);
    await waitFor(() => expect(sent.some((r) => r.url === '/api/v1/quotes/shares/sh1/revoke' && r.method === 'POST')).toBe(true));
  });

  it('F111: trình duyệt chặn chép link thì nói rõ và chỉ cách chép tay', async () => {
    const { QuoteSharePanel } = await import('@/components/blocks/QuoteSharePanel');
    stub((url, init) => {
      if (url.endsWith('/shares') && init?.method === 'POST') return { id: 'sh3', snapshot_code: 'QT-1', created_by: 'sale1', created_at: '2026-12-20T03:00:00Z', expires_at: '2099-01-01T00:00:00Z', revoked: false, view_count: 0, last_viewed_at: null, token: 'TOKEN_f111' };
      return [];
    });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('denied')) } });
    wrap(<QuoteSharePanel code="QT-1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tạo link' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Chép link' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Chưa chép được.*Ctrl\+C/);
  });

  it('trang khách: in đúng phiếu gửi khách; link hỏng thì nói rõ', async () => {
    const { PublicQuote } = await import('@/components/features/PublicQuote');
    stub(() => ({
      snapshot_code: 'QT-9', created_at: '2026-12-20 10:00:00', customer_name: 'Khách Thử', prepared_by: 'Nguyễn Thử', currency: 'VND', chargeable_weight_kg: 5,
      total: 756000, vat_included: true, shipment: { country: 'Mỹ', destination_zip: null, length_cm: null, width_cm: null, height_cm: null },
      customer_view: { service_name: 'Chuyển phát nhanh', delivery_time: '5–7 ngày', area_note: null, destination_country: 'Mỹ', origin: null, valid_until: '2026-12-27', extra_costs_possible: true, lines: [{ label: 'Cước vận chuyển trọn gói', amount: 756000, note: null }] },
      document: DOC, link_expires_at: '2026-12-27T16:59:59Z',
    }));
    wrap(<PublicQuote token="tok" />);
    expect(await screen.findByText('Khách Thử')).toBeTruthy();
    expect(screen.getByText(/Người lập: Nguyễn Thử/)).toBeTruthy();
    expect(screen.getAllByText('756.000 đ').length).toBe(2);
    expect(screen.getByText(/GIÁ TẠM TÍNH: có thể thay đổi sau khi có mã bưu chính, kích thước kiện/)).toBeTruthy();
    expect(screen.getByText('Thanh toán trong 7 ngày')).toBeTruthy();
    cleanup();

    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ message: 'Link báo giá không còn mở được.' }), { status: 404 }));
    wrap(<PublicQuote token="old" />);
    expect((await screen.findByRole('alert')).textContent).toContain('Link báo giá không còn mở được.');
  });

  it('R113: trang khách đang mở thì trình đọc màn hình được báo', async () => {
    const { PublicQuote } = await import('@/components/features/PublicQuote');
    vi.stubGlobal('fetch', () => new Promise<Response>(() => undefined));
    wrap(<PublicQuote token="slow" />);
    expect(screen.getByRole('status').textContent).toBe('Đang mở báo giá…');
  });
});
