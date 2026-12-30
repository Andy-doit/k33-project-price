// Khoá an toàn của màn duyệt: còn việc thì chưa được đưa giá vào dùng; bảng đã khoá thì không sửa nữa.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { IntakeGateTab } from '@/components/features/IntakeGateTab';

type Scenario = { status: string; blockers: number; feeStatus?: string } | null;

function stubApi(scenario: Scenario) {
  const writes: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') writes.push(`${init.method} ${url} ${init.body ?? ''}`);
    const path = url.split('?')[0];
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (!scenario) return json([]);
    if (path.endsWith('/intake/batches'))
      return json([{ id: 'b1', batch_code: 'THU-001', version_number: 1, batch_status: scenario.status,
        total_rows_extracted: 0, valid_rows_count: 0, warning_rows_count: 0, partner_name: 'NCC thử',
        filename: 'thu.xlsx', created_at: '2026-01-01T00:00:00Z' }]);
    if (path.endsWith('/summary'))
      return json({ batch_id: 'b1', batch_code: 'THU-001', batch_status: scenario.status, effective_from: null,
        effective_note: null, country_zones_count: 0,
        // Bảng có dòng giá thì bước 1 mới hiện (bảng rỗng không có việc ở bước 1)
        variant_breakdown: [{ service_group: 'AIR', sheet_name: 'S1', rows_count: 1 }], validator_findings: [],
        surcharge_rules: [], policies: [],
        mandatory_surcharges: scenario.feeStatus ? [{ id: 'r1', rule_status: scenario.feeStatus }] : [] });
    if (path.endsWith('/clarifications'))
      return json({ batch_id: 'b1', batch_code: 'THU-001', batch_status: scenario.status, partner_id: 'p',
        partner_name: 'NCC thử', applied_skill: null,
        questions: Array.from({ length: scenario.blockers }, (_, i) => ({ id: `q${i}`, question_key: `VAL:${i}`,
          status: 'OPEN', severity: 'BLOCKER', category: 'AI_NOTE', target_sheet: null, suggested_options: [] })),
        summary: { total: scenario.blockers, open: scenario.blockers, blocker_open: scenario.blockers,
          answered: 0, auto_resolved: 0, ready_to_approve: scenario.blockers === 0 } });
    if (path.endsWith('/items')) return json({ items: [], total: 0 });
    if (path.endsWith('/sheets')) return json([]);
    if (path.endsWith('/replace-preview')) return json({ same: [], other: [] });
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
          onOpenAiConfig={() => {}} onNotify={() => {}} onOpenRates={() => {}} onOpenQuote={() => {}} onOpenAssistant={() => {}} />
      </QueryClientProvider>
    </Theme>,
  );
}

const stepTab = async (n: 1 | 3) => screen.findByRole('tab', { name: new RegExp(`^${n}\\. `) });
const isDisabled = (el: HTMLElement) => el.hasAttribute('disabled') || el.getAttribute('data-disabled') !== null;

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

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

  it('còn câu hỏi bắt buộc thì chưa mở được bước "Đưa vào dùng" và chỉ sang Trợ lý', async () => {
    const writes = stubApi({ status: 'PENDING_REVIEW', blockers: 2 });
    open();
    // Câu hỏi trả lời ở Trợ lý: bước 1 chỉ còn nút mở Trợ lý
    await screen.findByRole('button', { name: /Trả lời 2 câu hỏi ở Trợ lý/ });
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

  it('chốt duyệt phải có tên người duyệt và cam kết; tên gửi lên là tên người gõ', async () => {
    const writes = stubApi({ status: 'PENDING_REVIEW', blockers: 0, feeStatus: 'APPROVED' });
    open();
    const tab = await stepTab(3);
    await vi.waitFor(() => expect(isDisabled(tab)).toBe(false));
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    const approve = await screen.findByRole('button', { name: /Chốt duyệt/ });
    expect(isDisabled(approve)).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('Gõ tên của bạn'), { target: { value: 'Lan' } });
    expect(isDisabled(approve)).toBe(true);
    fireEvent.click(screen.getByText('Tôi đã kiểm tra và chịu trách nhiệm về bảng giá này.'));
    await vi.waitFor(() => expect(isDisabled(approve)).toBe(false));
    fireEvent.click(approve);
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));
    await vi.waitFor(() => expect(writes.some((w) => w.includes('/approve'))).toBe(true));
    const sent = writes.find((w) => w.includes('/approve'))!;
    expect(sent).toContain('"reviewer_name":"Lan"');
    expect(sent).not.toContain('Trưởng phòng');
  });

  it('ô "Dùng câu trả lời này cho file sau" bật lại khi chuyển sang bảng khác (mặc định bật cho từng bảng)', async () => {
    stubApi({ status: 'PENDING_REVIEW', blockers: 0, feeStatus: 'APPROVED' });
    const base = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.split('?')[0].endsWith('/intake/batches')) {
        const list = await (await base(url, init)).json();
        return new Response(JSON.stringify([...list, { ...list[0], id: 'b2', batch_code: 'THU-002' }]), { status: 200 });
      }
      return base(url, init);
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = (id: string) => (
      <Theme>
        <QueryClientProvider client={client}>
          <IntakeGateTab selectedBatchId={id} onSelectBatch={() => {}} onOpenUpload={() => {}}
            onOpenAiConfig={() => {}} onNotify={() => {}} onOpenRates={() => {}} onOpenQuote={() => {}} onOpenAssistant={() => {}} />
        </QueryClientProvider>
      </Theme>
    );
    const toStep3 = async () => {
      const tab = await stepTab(3);
      await vi.waitFor(() => expect(isDisabled(tab)).toBe(false));
      fireEvent.mouseDown(tab);
      fireEvent.click(tab);
      return screen.findByRole('checkbox', { name: /Dùng câu trả lời này cho file sau/ });
    };
    const { rerender } = render(view('b1'));
    const first = await toStep3();
    expect(first.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(first);
    await vi.waitFor(() => expect(first.getAttribute('aria-checked')).toBe('false'));
    rerender(view('b2'));
    const second = await toStep3();
    await vi.waitFor(() => expect(second.getAttribute('aria-checked')).toBe('true'));
  });
});

describe('F272: bản chỉnh sửa của cùng một file', () => {
  const batch = (id: string, version: number, status: string, code = `THU-${id}`) => ({
    id, batch_code: code, version_number: version, batch_status: status, total_rows_extracted: 0, valid_rows_count: 0,
    warning_rows_count: 0, partner_name: 'NCC thử', partner_id: 'p', source_filename: 'thu.xlsx', created_at: '2026-01-01T00:00:00Z',
  });
  function stubBatches(list: ReturnType<typeof batch>[], onClone?: () => Response) {
    const writes: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method && init.method !== 'GET') writes.push(`${init.method} ${url}`);
      const path = url.split('?')[0];
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
      if (onClone && path.endsWith('/clone-revision')) return onClone();
      if (path.endsWith('/intake/batches')) return json(list);
      if (path.endsWith('/summary'))
        return json({ batch_id: 'b1', batch_code: 'THU-b1', batch_status: 'ACTIVE', effective_from: null, effective_note: null,
          country_zones_count: 0, variant_breakdown: [{ service_group: 'AIR', sheet_name: 'S1', rows_count: 1 }],
          validator_findings: [], surcharge_rules: [], policies: [], mandatory_surcharges: [] });
      if (path.endsWith('/clarifications'))
        return json({ batch_id: 'b1', batch_code: 'THU-b1', batch_status: 'ACTIVE', partner_id: 'p', partner_name: 'NCC thử',
          applied_skill: null, questions: [], summary: { total: 0, open: 0, blocker_open: 0, answered: 0, auto_resolved: 0, ready_to_approve: true } });
      if (path.endsWith('/items')) return json({ items: [], total: 0 });
      if (path.endsWith('/sheets')) return json([]);
      if (path.endsWith('/replace-preview')) return json({ same: [], other: [] });
      return json({});
    });
    return writes;
  }
  const openWith = (onSelectBatch: (id: string) => void) =>
    render(
      <Theme>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <IntakeGateTab selectedBatchId="b1" onSelectBatch={onSelectBatch} onOpenUpload={() => {}}
            onOpenAiConfig={() => {}} onNotify={() => {}} onOpenRates={() => {}} onOpenQuote={() => {}} onOpenAssistant={() => {}} />
        </QueryClientProvider>
      </Theme>,
    );

  it('đã có bản v2 chờ duyệt thì nút mở bản đó, không tạo thêm bản song song', async () => {
    const writes = stubBatches([batch('b1', 1, 'ACTIVE'), batch('b2', 2, 'PENDING_REVIEW', 'THU-b1-REV2-ABC123')]);
    const selected: string[] = [];
    openWith((id) => selected.push(id));
    const [button] = await screen.findAllByRole('button', { name: 'Mở bản v2 đang sửa' });
    expect(screen.queryByRole('button', { name: /Tạo bản chỉnh sửa/ })).toBeNull();
    fireEvent.click(button);
    expect(selected).toContain('b2');
    expect(writes.filter((w) => w.includes('/clone'))).toEqual([]);
  });

  it('F274: bản nạp mới cùng file đang chờ duyệt không phải bản sửa của bảng này, vẫn tạo bản chỉnh sửa', async () => {
    stubBatches([batch('b1', 1, 'ACTIVE'), batch('b2', 2, 'PENDING_REVIEW', 'THU-b2')]);
    openWith(() => {});
    expect((await screen.findAllByRole('button', { name: 'Tạo bản chỉnh sửa (v3)' })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Mở bản v/ })).toBeNull();
  });

  it('F274: bản sửa AI chưa đọc được vẫn là bản đang sửa; bản sửa đã từ chối thì không', async () => {
    stubBatches([batch('b1', 1, 'ACTIVE'), batch('b2', 2, 'AI_UNAVAILABLE', 'THU-b1-REV2-ABC123')]);
    const first = openWith(() => {});
    expect((await screen.findAllByRole('button', { name: 'Mở bản v2 đang sửa' })).length).toBeGreaterThan(0);
    first.unmount();
    stubBatches([batch('b1', 1, 'ACTIVE'), batch('b2', 2, 'REJECTED', 'THU-b1-REV2-ABC123')]);
    openWith(() => {});
    expect((await screen.findAllByRole('button', { name: 'Tạo bản chỉnh sửa (v3)' })).length).toBeGreaterThan(0);
  });

  it('F274: người khác vừa tạo bản sửa (máy chủ chặn 409) thì tải lại danh sách, nút thành "Mở bản v2 đang sửa"', async () => {
    const list = [batch('b1', 1, 'ACTIVE')];
    stubBatches(list, () => {
      list.push(batch('b2', 2, 'PENDING_REVIEW', 'THU-b1-REV2-ABC123'));
      return new Response(JSON.stringify({ statusCode: 409, message: 'Bảng này đã có bản v2 đang sửa, chưa duyệt.' }), { status: 409 });
    });
    openWith(() => {});
    const [create] = await screen.findAllByRole('button', { name: 'Tạo bản chỉnh sửa (v2)' });
    fireEvent.click(create);
    expect((await screen.findAllByRole('button', { name: 'Mở bản v2 đang sửa' })).length).toBeGreaterThan(0);
  });

  it('chưa có bản đang sửa thì số bản mới là bản lớn nhất của file + 1, như máy chủ đánh số', async () => {
    stubBatches([batch('b1', 1, 'ACTIVE'), batch('b3', 2, 'REJECTED')]);
    openWith(() => {});
    expect((await screen.findAllByRole('button', { name: 'Tạo bản chỉnh sửa (v3)' })).length).toBeGreaterThan(0);
  });
});
