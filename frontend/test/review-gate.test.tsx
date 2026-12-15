// Khoá an toàn của màn duyệt: còn việc thì chưa được đưa giá vào dùng; bảng đã khoá thì không sửa nữa.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { IntakeGateTab } from '@/components/features/IntakeGateTab';

type Scenario = { status: string; blockers: number; feeStatus?: string } | null;

function stubApi(scenario: Scenario) {
  const writes: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') writes.push(`${init.method} ${url}`);
    const path = url.split('?')[0];
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (!scenario) return json([]);
    if (path.endsWith('/intake/batches'))
      return json([{ id: 'b1', batch_code: 'THU-001', version_number: 1, batch_status: scenario.status,
        total_rows_extracted: 0, valid_rows_count: 0, warning_rows_count: 0, partner_name: 'NCC thử',
        filename: 'thu.xlsx', created_at: '2026-01-01T00:00:00Z' }]);
    if (path.endsWith('/summary'))
      return json({ batch_id: 'b1', batch_code: 'THU-001', batch_status: scenario.status, effective_from: null,
        effective_note: null, country_zones_count: 0, variant_breakdown: [], validator_findings: [],
        surcharge_rules: [], policies: [],
        mandatory_surcharges: scenario.feeStatus ? [{ id: 'r1', rule_status: scenario.feeStatus }] : [] });
    if (path.endsWith('/clarifications'))
      return json({ batch_id: 'b1', batch_code: 'THU-001', batch_status: scenario.status, partner_id: 'p',
        partner_name: 'NCC thử', applied_skill: null, questions: [],
        summary: { total: scenario.blockers, open: scenario.blockers, blocker_open: scenario.blockers,
          answered: 0, auto_resolved: 0, ready_to_approve: scenario.blockers === 0 } });
    if (path.endsWith('/items')) return json({ items: [], total: 0 });
    if (path.endsWith('/sheets')) return json([]);
    return json({});
  });
  return writes;
}

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <Theme>
      <QueryClientProvider client={client}>
        <IntakeGateTab selectedBatchId="b1" onSelectBatch={() => {}} onOpenUpload={() => {}}
          onOpenAiConfig={() => {}} onNotify={() => {}} onOpenRates={() => {}} onOpenQuote={() => {}} />
      </QueryClientProvider>
    </Theme>,
  );
}

const stepTab = async (n: 1 | 3) => screen.findByRole('tab', { name: new RegExp(`^${n}\\. `) });
const isDisabled = (el: HTMLElement) => el.hasAttribute('disabled') || el.getAttribute('data-disabled') !== null;

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(cleanup);

describe('màn duyệt bảng giá', () => {
  it('chưa có file nào thì mời nạp bảng giá đầu tiên', async () => {
    stubApi(null);
    open();
    expect(await screen.findByText('Chưa có bảng giá nào được nạp')).toBeTruthy();
  });

  it('mất máy chủ thì báo lỗi, không nói là chưa có bảng giá', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
    open();
    expect(await screen.findByText('Không kết nối được máy chủ')).toBeTruthy();
    expect(screen.queryByText('Chưa có bảng giá nào được nạp')).toBeNull();
  });

  it('còn câu hỏi bắt buộc thì chưa mở được bước "Đưa vào dùng"', async () => {
    const writes = stubApi({ status: 'PENDING_REVIEW', blockers: 2 });
    open();
    await screen.findByRole('tab', { name: /\(2\)/ });
    expect(isDisabled(await stepTab(3))).toBe(true);
    expect(writes).toEqual([]);
  });

  it('còn phụ phí bắt buộc chưa duyệt cũng chặn như câu hỏi', async () => {
    stubApi({ status: 'PENDING_REVIEW', blockers: 0, feeStatus: 'NEED_REVIEW' });
    open();
    await screen.findByRole('tab', { name: /\(1\)/ });
    expect(isDisabled(await stepTab(3))).toBe(true);
  });

  it('xong hết việc thì bước "Đưa vào dùng" mở', async () => {
    stubApi({ status: 'PENDING_REVIEW', blockers: 0, feeStatus: 'APPROVED' });
    open();
    await vi.waitFor(async () => expect(isDisabled(await stepTab(3))).toBe(false));
  });

  it('bảng đang áp dụng thì không còn bước trả lời câu hỏi', async () => {
    stubApi({ status: 'ACTIVE', blockers: 0 });
    open();
    await vi.waitFor(async () => expect(isDisabled(await stepTab(1))).toBe(true));
  });
});
