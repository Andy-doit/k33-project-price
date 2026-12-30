import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

// Dữ liệu tự tạo (TEST): NCC_TEST đang dùng bản 2, bản 3 còn chờ duyệt; đại lý khác cũng có bảng chờ duyệt
const services = {
  regions: ['USA'],
  services_by_region: { USA: [{ service_code: 'SVC_TEST', service_name: 'Dịch vụ TEST', partner_id: 'NCC_TEST', dest_zone: 'ZONE 1', currency: 'VND' }] },
};
const batch = (id: string, partner_id: string, version_number: number, batch_status: string, effective_from: string | null = null) => ({
  id, batch_code: id, partner_id, partner_name: partner_id, version_number, batch_status, effective_from,
  total_rows_extracted: 1, valid_rows_count: 1, warning_rows_count: 0, file_sha256: 'x', received_at: '2026-12-30 08:00:00', source_filename: `${id}.xlsx`,
});

function open(batches: unknown[]) {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/auth/me')) return new Response(JSON.stringify({ user: { id: 'o1', username: 'ops', role: 'OPS', sees_cost: true } }));
    if (url.includes('/rates/regions')) return new Response(JSON.stringify(services));
    if (url.endsWith('/intake/batches')) return new Response(JSON.stringify(batches));
    return new Response('[]');
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>
        <QuoteSimulatorTab onNotify={() => undefined} />
      </Theme>
    </QueryClientProvider>,
  );
}

describe('góp ý v1 F-007: Tính giá nhanh nói khi đại lý còn bảng chưa áp dụng', () => {
  it('đại lý của dịch vụ đang chọn có bản chờ duyệt: nhắc và cho tính thử bản đó; đại lý khác không nhắc', async () => {
    open([
      batch('b2', 'NCC_TEST', 2, 'ACTIVE'),
      batch('b3', 'NCC_TEST', 3, 'PENDING_REVIEW'),
      batch('x9', 'NCC_KHAC', 9, 'PENDING_REVIEW'),
    ]);
    const note = await screen.findByText(/Đại lý này còn bảng giá chưa áp dụng/);
    expect(note.textContent).toContain('bản 3');
    expect(note.textContent).toContain('Giá ở đây đang tính theo bảng đang áp dụng');
    expect(note.textContent).not.toContain('bản 9');
    fireEvent.click(screen.getByRole('button', { name: 'Tính thử bản 3' }));
    expect(await screen.findByText(/BẢN NHÁP: bảng giá chưa áp dụng/)).toBeTruthy();
  });

  it('bản đã duyệt chờ hiệu lực: ghi ngày hiệu lực', async () => {
    open([batch('b2', 'NCC_TEST', 2, 'ACTIVE'), batch('b3', 'NCC_TEST', 3, 'SCHEDULED', '2099-03-01')]);
    const note = await screen.findByText(/Đại lý này còn bảng giá chưa áp dụng/);
    expect(note.textContent).toContain('bản 3 (Chờ hiệu lực từ 01/03/2099)');
    expect(note.textContent).not.toContain('Chờ hiệu lực, hiệu lực');
  });

  it('không có bảng chưa áp dụng thì không nhắc', async () => {
    open([batch('b2', 'NCC_TEST', 2, 'ACTIVE')]);
    await screen.findAllByText('Dịch vụ TEST');
    expect(screen.queryByText(/Đại lý này còn bảng giá chưa áp dụng/)).toBeNull();
  });
});
