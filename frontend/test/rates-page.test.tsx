import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RatesMatrixTab } from '@/components/features/RatesMatrixTab';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const rate = (i: number) => ({
  id: `r${i}`, partner_id: 'TEST', partner_name: 'Đại lý TEST', service_code: 'S', service_name: 'Dịch vụ TEST', region: 'USA',
  dest_zone: `ZONE ${i}`, weight_kg: i, rate_unit: 'PER_SHIPMENT', currency: 'VND', base_rate: 1000 * i, fuel_status: 'INCLUDED',
  vat_status: 'INCLUDED', unit_allin: 1000 * i, allin_lock_reason: null, provenance: { sheet_name: 'TEST', cell_address: `B${i}` },
});

function stubApi(total: number, hold?: (url: string) => Promise<void> | undefined) {
  const urls: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    await hold?.(url);
    const params = new URL(url, 'http://x').searchParams;
    const body = url.includes('/rates/export')
      ? { items: Array.from({ length: total }, (_, i) => rate(i + 1)), total }
      : {
          items: Array.from({ length: Math.max(0, Math.min(100, total - Number(params.get('offset')))) }, (_, i) => rate(Number(params.get('offset')) + i + 1)),
          total, offset: Number(params.get('offset')), limit: 100, local_count: 3, regions: ['USA', 'EUROPE'],
        };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  return urls;
}

const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>
        <RatesMatrixTab />
      </Theme>
    </QueryClientProvider>,
  );

describe('D12 bảng giá đang dùng chia trang ở máy chủ', () => {
  it('chỉ tải một trang 100 dòng, không tải mọi giá; số dòng, tuyến, phí nội địa lấy từ máy chủ', async () => {
    const urls = stubApi(250);
    mount();
    expect(await screen.findByText(/\/ 250 dòng giá/)).toBeTruthy();
    expect(urls.filter((u) => u.includes('/rates/')).every((u) => u.includes('/api/v1/rates/page?'))).toBe(true);
    expect(urls.some((u) => /max_weight=10000/.test(u))).toBe(false);
    expect(screen.getByText(/3 dòng phí giao nội địa/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Mỹ|USA/ }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    await waitFor(() => expect(urls.some((u) => u.includes('offset=100'))).toBe(true));
    expect(await screen.findByText(/Trang 2\/3/)).toBeTruthy();
  }, 20000);

  it('gõ chữ tìm: chờ gõ xong mới hỏi máy chủ một lần, về trang 1', async () => {
    const urls = stubApi(250);
    mount();
    await screen.findByText(/\/ 250 dòng giá/, undefined, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    await screen.findByText(/Trang 2\/3/, undefined, { timeout: 5000 });
    const box = screen.getByRole('textbox', { name: 'Tìm trong bảng giá' });
    fireEvent.change(box, { target: { value: 'z' } });
    fireEvent.change(box, { target: { value: 'zo' } });
    fireEvent.change(box, { target: { value: 'zone' } });
    await waitFor(() => expect(urls.some((u) => u.includes('q=zone'))).toBe(true), { timeout: 5000 });
    expect(urls.filter((u) => /q=zo(&|$)|q=z(&|$)/.test(u))).toHaveLength(0);
    expect(urls.find((u) => u.includes('q=zone'))).toContain('offset=0');
  }, 20000);

  it('không có dòng khớp chữ tìm thì nói rõ là không khớp, không bảo chưa có bảng giá', async () => {
    stubApi(0);
    mount();
    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm trong bảng giá' }), { target: { value: 'không có' } });
    expect(await screen.findByText(/Không có dòng giá nào khớp "không có"/)).toBeTruthy();
  });

  it('Xuất CSV lấy đủ mọi dòng đã lọc qua API xuất, không chỉ trang đang xem', async () => {
    const urls = stubApi(250);
    let csv = '';
    const OrigBlob = Blob;
    vi.stubGlobal('Blob', class extends OrigBlob {
      constructor(parts: BlobPart[], opts?: BlobPropertyBag) {
        super(parts, opts);
        csv = parts.map(String).join('');
      }
    });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
    mount();
    await screen.findByText(/\/ 250 dòng giá/);
    fireEvent.click(screen.getByRole('button', { name: /Xuất Excel/ }));
    await waitFor(() => expect(csv).not.toBe(''));
    expect(urls.some((u) => u.includes('/api/v1/rates/export?'))).toBe(true);
    expect(csv.trim().split('\n')).toHaveLength(251);
  });

  it('FOCUS-4: bấm Trang sau bằng bàn phím, nút không bị khoá lúc đang tải nên tiêu điểm không rơi về đầu trang', async () => {
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const urls = stubApi(250, (url) => (url.includes('offset=100') ? gate : undefined));
    mount();
    const next = await screen.findByRole('button', { name: 'Trang sau' });
    next.focus();
    fireEvent.click(next);
    await waitFor(() => expect(urls.some((u) => u.includes('offset=100'))).toBe(true));
    expect((next as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(next);
    release();
    expect(await screen.findByText(/Trang 2\/3/)).toBeTruthy();
    expect(document.activeElement).toBe(next);
    // Bấm ngay sau khi mở màn: không bị kéo về trang 1 khi hết thời gian chờ gõ chữ tìm
    await new Promise((r) => setTimeout(r, 500));
    expect(screen.getByText(/Trang 2\/3/)).toBeTruthy();
    expect(urls.filter((u) => u.includes('offset=0&')).length).toBe(1);
  });

  it('A11Y-1: nút lọc tuyến báo đang chọn bằng aria-pressed, không chỉ bằng màu', async () => {
    stubApi(250);
    mount();
    expect(await screen.findByRole('button', { name: 'Tất cả tuyến', pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Mỹ/ }));
    expect(await screen.findByRole('button', { name: /Mỹ/, pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tất cả tuyến', pressed: false })).toBeTruthy();
  });
});
