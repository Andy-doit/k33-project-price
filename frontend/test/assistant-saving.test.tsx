import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { AssistantTab } from '@/components/features/assistant/AssistantTab';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Dữ liệu thử: bảng của file vừa nạp, máy chủ còn đang lưu (INGESTING + saving) hoặc bị đứt thật (INGESTING, không saving)
const state = { status: 'INGESTING', saving: true };
const batch = () => ({
  id: 'B1',
  batch_code: 'TEST-B1',
  version_number: 1,
  batch_status: state.status,
  saving: state.saving,
  partner_name: 'Đại lý thử',
  source_filename: 'TEST-B1.xlsx',
  total_rows_extracted: 0,
  open_question_count: 0,
  ai_warning: null,
});

let assistantCalls = 0;
function stubApi() {
  assistantCalls = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input);
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    if (/\/intake\/batches$/.test(url)) return json([batch()]);
    if (/\/intake\/batches\/B1\/assistant$/.test(url)) {
      assistantCalls += 1;
      return json({ ...batch(), blockers: [], total_items: 0 });
    }
    if (url.includes('/health/readiness')) return json({ ai: { enabled: false } });
    return json([]);
  });
}

const mount = (selected = 'B1') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>
        <AssistantTab selectedBatchId={selected} onSelectBatch={() => undefined} onOpenDetail={() => undefined} onOpenRates={() => undefined} onNotify={() => undefined} />
      </Theme>
    </QueryClientProvider>,
  );

describe('D33 bảng đang lưu sau khi nạp: không báo "bị đứt"', () => {
  it('máy chủ còn đang lưu: báo đang lưu, không có nút đọc lại', async () => {
    Object.assign(state, { status: 'INGESTING', saving: true });
    stubApi();
    mount();
    expect(await screen.findByText('Đang lưu file vừa nạp…')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/tự mở bảng/);
    expect(screen.queryByText(/bị đứt giữa chừng/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Đọc lại' })).toBeNull();
  });

  it('danh sách: bảng đang lưu ghi "Đang lưu…", không ghi "Chưa đọc được"', async () => {
    Object.assign(state, { status: 'INGESTING', saving: true });
    stubApi();
    mount('');
    const card = await screen.findByRole('button', { name: /Đại lý thử/ });
    expect(card.textContent).toMatch(/Đang lưu…/);
    expect(card.textContent).not.toMatch(/Chưa đọc được/);
  });

  it('bị đứt thật (không còn đang lưu): vẫn báo đứt và cho đọc lại', async () => {
    Object.assign(state, { status: 'INGESTING', saving: false });
    stubApi();
    mount();
    expect(await screen.findByText(/bị đứt giữa chừng/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Đọc lại' })).toBeTruthy();
  });

  it('lưu xong: danh sách tự hỏi lại và màn tự mở theo trạng thái mới', async () => {
    Object.assign(state, { status: 'INGESTING', saving: true });
    stubApi();
    mount();
    await screen.findByText('Đang lưu file vừa nạp…');
    const before = assistantCalls;
    Object.assign(state, { status: 'PENDING_REVIEW', saving: false });
    await waitFor(() => expect(screen.queryByText('Đang lưu file vừa nạp…')).toBeNull(), { timeout: 6000 });
    expect(assistantCalls).toBeGreaterThan(before);
  }, 10000);
});
