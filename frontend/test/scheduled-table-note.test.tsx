import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

// Dữ liệu tự tạo (TEST): câu trả lời "Tìm nhanh" không có giá nào, kèm/không kèm bảng chờ hiệu lực
const answer = (scheduled?: Array<{ partner_name: string | null; effective_from: string }>) => ({
  parsed_intent: { parsed_by: 'RULE_FALLBACK', intent_summary: 'TEST đi Mỹ', effective_weight_kg: 5, matched_zones: [] },
  total_candidates: 0,
  total_quotable: 0,
  goods_filter: null,
  ...(scheduled ? { scheduled_tables: scheduled } : {}),
  options: [],
});

const services = {
  regions: ['USA'],
  services_by_region: { USA: [{ service_code: 'SVC_TEST', service_name: 'Dịch vụ TEST', partner_id: 'NCC_TEST', dest_zone: 'ZONE 1', currency: 'VND' }] },
};

async function ask(body: ReturnType<typeof answer>) {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/auth/me')) return new Response(JSON.stringify({ user: { id: 'o1', username: 'ops', role: 'OPS', sees_cost: true } }));
    if (url.includes('/rates/regions')) return new Response(JSON.stringify(services));
    if (url.endsWith('/quotes/smart-query')) return new Response(JSON.stringify(body));
    return new Response('[]');
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>
        <QuoteSimulatorTab onNotify={() => undefined} />
      </Theme>
    </QueryClientProvider>,
  );
  const box = await waitFor(() => {
    const el = document.getElementById('quote-smart-search');
    if (!el) throw new Error('chưa có ô tìm');
    return el as HTMLInputElement;
  });
  fireEvent.change(box, { target: { value: 'TEST đi Mỹ 5kg' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await screen.findByText(/TEST đi Mỹ \(Cân: 5 kg\)/);
}

describe('F232: Tìm nhanh nhắc bảng đã duyệt nhưng chờ hiệu lực', () => {
  it('có bảng chờ phủ ngày gửi: hiện tên đại lý và ngày hiệu lực dd/mm/yyyy', async () => {
    await ask(answer([{ partner_name: 'Đại lý TEST', effective_from: '2099-03-01' }]));
    const note = document.querySelector('[data-scheduled-tables]');
    expect(note?.getAttribute('role')).toBe('note');
    expect(note?.textContent).toContain('Bảng của Đại lý TEST hiệu lực từ 01/03/2099');
    expect(note?.textContent).toContain('chỉ lấy từ bảng đang dùng');
  });

  it('không có bảng chờ (hoặc máy chủ cũ không gửi trường này): không hiện', async () => {
    await ask(answer([]));
    expect(document.querySelector('[data-scheduled-tables]')).toBeNull();
    cleanup();
    await ask(answer());
    expect(document.querySelector('[data-scheduled-tables]')).toBeNull();
  });
});
