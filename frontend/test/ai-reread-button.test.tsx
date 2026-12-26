import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { AiRereadButton } from '@/components/features/assistant/AiRereadButton';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Dữ liệu thử: một bảng Excel TEST nạp lúc chưa có AI
let calls = 0;
function setup(opts: { ai: { configured: boolean; enabled: boolean }; aiUsed?: boolean; file?: string; confirm?: boolean }) {
  calls = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    if (/\/reparse$/.test(url) && init?.method === 'POST') {
      calls += 1;
      const used = opts.aiUsed ?? true;
      return json({ status: 'SUCCESS', batchId: 'B1', ingestionMode: used ? 'HYBRID_EXCEL_AI' : 'RULE_ONLY_NO_AI', aiUsed: used, aiWarning: used ? null : 'TEST key bị từ chối.', message: 'TEST', carriedEdits: 2, skippedEdits: [] });
    }
    if (/\/system\/ai-config$/.test(url)) return json({ ...opts.ai, provider: 'openai', providers: [] });
    return json([]);
  });
  vi.stubGlobal('confirm', () => opts.confirm ?? true);
  const notices: { type: string; message: string }[] = [];
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>
        <AiRereadButton batchId="B1" fileName={opts.file ?? 'TEST-B1.xlsx'} onNotify={(n) => notices.push(n)} />
      </Theme>
    </QueryClientProvider>,
  );
  return notices;
}

describe('Màn hội thoại: Excel nạp lúc chưa có AI có nút đọc lại bằng AI', () => {
  it('chưa có key: không có nút, chỉ chỗ lưu key', async () => {
    setup({ ai: { configured: false, enabled: true } });
    expect(await screen.findByText(/lưu AI Key ở mục "Cài đặt AI"/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Đọc lại bằng AI' })).toBeNull();
  });

  it('AI đang tắt: chỉ chỗ bật AI', async () => {
    setup({ ai: { configured: true, enabled: false } });
    expect(await screen.findByText(/bật AI ở mục "Cài đặt AI"/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Đọc lại bằng AI' })).toBeNull();
  });

  it('có key: bấm, xác nhận, đọc lại một lần, báo giữ chỗ đã sửa', async () => {
    const notices = setup({ ai: { configured: true, enabled: true } });
    fireEvent.click(await screen.findByRole('button', { name: 'Đọc lại bằng AI' }));
    await waitFor(() => expect(notices).toHaveLength(1));
    expect(calls).toBe(1);
    expect(notices[0]).toMatchObject({ type: 'success', message: 'AI đã đọc lại file, giữ 2 chỗ đã sửa / đã duyệt.' });
  });

  it('AI vẫn không chạy (aiUsed = false): báo lỗi kèm lý do', async () => {
    const notices = setup({ ai: { configured: true, enabled: true }, aiUsed: false });
    fireEvent.click(await screen.findByRole('button', { name: 'Đọc lại bằng AI' }));
    await waitFor(() => expect(notices).toHaveLength(1));
    expect(notices[0]).toMatchObject({ type: 'error', message: 'TEST key bị từ chối.' });
  });

  it('bấm Huỷ: không đọc lại', async () => {
    setup({ ai: { configured: true, enabled: true }, confirm: false });
    fireEvent.click(await screen.findByRole('button', { name: 'Đọc lại bằng AI' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toBe(0);
  });

  it('file CSV: không hiện gì (CSV không qua AI)', async () => {
    setup({ ai: { configured: true, enabled: true }, file: 'TEST-B1.csv' });
    await new Promise((r) => setTimeout(r, 100));
    expect(document.body.textContent).not.toMatch(/Đọc lại bằng AI|Cài đặt AI/);
  });
});
