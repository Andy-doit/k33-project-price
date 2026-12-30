import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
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
});

const wrap = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>{ui}</Theme>
    </QueryClientProvider>,
  );

const GAP = 'Mức cân 10.5kg rơi vào khoảng hở trên bảng giá (10kg – 11kg) của sheet "TEST". Không tự làm tròn lên 11kg — cần hỏi lại nhà cung cấp quy tắc làm tròn.';

/** Phiếu tính thử TEST: bảng chưa duyệt và giá bị khóa vì khoảng hở cân (góp ý v1 F-001) */
const lockedDraft = (over: Record<string, unknown> = {}) => ({
  id: 's1', snapshot_code: 'NHAP-QT-TEST-1', is_preview: true, partner_id: 'TEST_NCC', service_code: 'TEST_SVC', region: 'ZONE',
  actual_weight_kg: 10.5, chargeable_weight_kg: 10.5, level1_raw_rate: 0, level2_baseline: null, level3_final: null, is_quotable: false,
  p0_handoff_id: null, customer_id: null, customer_name: null, created_by: 'admin', created_by_name: null, currency: 'VND',
  unquotable_reason: GAP, request_payload: { countryHint: 'Canada', weightKg: 10.5 }, breakdown: [],
  export_block_reason: 'Bảng giá chưa duyệt nên chưa gửi khách được.', customer_view: null, created_at: '2026-12-30 10:00:00',
  ...over,
});

function stubSnapshots(rows: unknown[]) {
  vi.stubGlobal('fetch', async (url: string) =>
    new Response(JSON.stringify(url.includes('/quotes/snapshots') ? rows : url.endsWith('/settings/quote-document') ? {} : [])),
  );
}

describe('góp ý v1 F-001: phiếu bị khóa nói đúng lý do khóa', () => {
  it('phiếu tính thử bị khóa: danh sách và phiếu đều hiện lý do khoảng hở, không chỉ "chưa duyệt"', async () => {
    stubSnapshots([lockedDraft()]);
    wrap(<QuoteSnapshotsTab />);
    expect(await screen.findByText(`Tạm khóa: ${GAP}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Xem & In PDF/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Giá đang bị khóa')).toBeTruthy();
    expect(within(dialog).getByText(GAP)).toBeTruthy();
    // Vẫn nói bảng chưa duyệt
    expect(within(dialog).getByText('Bảng giá chưa duyệt nên chưa gửi khách được.')).toBeTruthy();
  });

  it('phiếu của bảng đã duyệt mà bị khóa cũng hiện lý do trong phiếu', async () => {
    stubSnapshots([lockedDraft({ snapshot_code: 'QT-TEST-2', is_preview: false, export_block_reason: 'Giá đang bị khóa nên chưa gửi khách được.' })]);
    wrap(<QuoteSnapshotsTab />);
    fireEvent.click(await screen.findByRole('button', { name: /Xem & In PDF/ }));
    expect(within(await screen.findByRole('dialog')).getByText(GAP)).toBeTruthy();
  });

  it('phiếu chạy được thì không có khung "Giá đang bị khóa"', async () => {
    stubSnapshots([lockedDraft({ is_quotable: true, level3_final: 1000000, unquotable_reason: null })]);
    wrap(<QuoteSnapshotsTab />);
    fireEvent.click(await screen.findByRole('button', { name: /Xem & In PDF/ }));
    expect(within(await screen.findByRole('dialog')).queryByText('Giá đang bị khóa')).toBeNull();
  });
});

describe('góp ý v1 S-01: phiếu bị chặn gửi khách ghi nước đã nhập, không ghi tên tuyến', () => {
  it('danh sách và phiếu ghi "Canada"', async () => {
    stubSnapshots([lockedDraft()]);
    wrap(<QuoteSnapshotsTab />);
    expect(await screen.findByText('Canada', { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Xem & In PDF/ }));
    const dialog = await screen.findByRole('dialog');
    const label = within(dialog).getByText('Nước nhận');
    expect(label.nextElementSibling?.textContent).toBe('Canada');
  });
});

describe('góp ý v1 F-004: ô Cấp 3 "Tạm khóa" chỉ tới lý do khóa', () => {
  const locked = {
    level1_raw_rate: 1000000, level2_baseline_allin: 1080000, level3_final_allin: null, fuel_status: 'INCLUDED', is_quotable: false,
    quote_status: 'BLOCKED' as const, unquotable_reason: 'Sheet mới "TEST" chưa chốt quy tắc tính giá. Trả lời các câu "Quy tắc tính giá" của sheet này rồi báo giá.',
    breakdown: [], currency: 'VND',
  };

  it('có nút "Xem lý do khóa"; bấm thì chuyển tới khung lý do, ô giá được mô tả bằng lý do đó', async () => {
    const { QuoteResultPanel } = await import('@/components/features/QuoteResultPanel');
    wrap(<QuoteResultPanel quoteResult={locked as never} />);
    const tileValue = screen.getAllByText('Tạm khóa').find((el) => el.getAttribute('aria-describedby'));
    expect(tileValue).toBeTruthy();
    const box = document.getElementById(tileValue!.getAttribute('aria-describedby')!);
    expect(box?.textContent).toContain('chưa chốt quy tắc tính giá');
    fireEvent.click(screen.getByRole('button', { name: 'Xem lý do khóa' }));
    expect(document.activeElement).toBe(box);
  });

  it('có mức lời mà giá bị khóa: không hiện dòng "Vốn:" trống', async () => {
    const { QuoteResultPanel } = await import('@/components/features/QuoteResultPanel');
    wrap(<QuoteResultPanel quoteResult={{ ...locked, markup_percent: 20, sell_price: null } as never} />);
    expect(screen.queryByText(/Vốn:/)).toBeNull();
  });

  it('giá chạy được thì không có nút', async () => {
    const { QuoteResultPanel } = await import('@/components/features/QuoteResultPanel');
    wrap(<QuoteResultPanel quoteResult={{ ...locked, is_quotable: true, quote_status: 'QUOTABLE', level3_final_allin: 1080000, unquotable_reason: undefined } as never} />);
    expect(screen.queryByRole('button', { name: 'Xem lý do khóa' })).toBeNull();
  });
});
