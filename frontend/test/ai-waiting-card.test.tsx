import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

// Dữ liệu thử: 2 ảnh nạp lúc chưa có AI, 1 ảnh còn đang lưu, 1 bảng Excel đang chờ duyệt
type Status = { status: string; saving?: boolean };
let rows: Record<string, Status> = {};
let ai = { configured: true, enabled: true };
let reparseCalls: string[] = [];
let aiConfigServed = 0;
/** Kết quả máy chủ trả cho từng lần đọc lại: 'ok' | 'still' (AI vẫn chưa đọc được) | 'error' (HTTP 500) */
let outcome: Record<string, 'ok' | 'still' | 'error'> = {};

const batch = (id: string) => ({
  id,
  batch_code: `TEST-${id}`,
  version_number: 1,
  batch_status: rows[id].status,
  saving: rows[id].saving ?? false,
  partner_name: `Đại lý thử ${id}`,
  source_filename: `TEST-${id}.jpg`,
  total_rows_extracted: 0,
  open_question_count: 0,
  ai_warning: null,
});

function stubApi() {
  reparseCalls = [];
  aiConfigServed = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const re = url.match(/\/intake\/batches\/([^/]+)\/reparse$/);
    if (re && init?.method === 'POST') {
      const id = re[1];
      reparseCalls.push(id);
      const o = outcome[id] ?? 'ok';
      if (o === 'error') return json({ message: 'TEST lỗi máy chủ' }, 500);
      if (o === 'ok') rows[id] = { status: 'PENDING_REVIEW' };
      return json({
        status: 'ok',
        isDuplicate: false,
        batchId: id,
        batchCode: `TEST-${id}`,
        batchStatus: rows[id].status,
        ingestionMode: o === 'still' ? 'AI_UNAVAILABLE' : 'AI',
        aiWarning: o === 'still' ? 'TEST key bị từ chối.' : null,
        totalRows: o === 'ok' ? 3 : 0,
        validRows: 0,
        warningRows: 0,
      });
    }
    if (/\/intake\/batches$/.test(url)) return json(Object.keys(rows).map(batch));
    if (url.includes('/system/ai-config')) {
      aiConfigServed += 1;
      return json({ ...ai, provider: 'openai', providers: [], model: 'TEST', maskedKey: null, source: 'NONE', lastStatus: 'UNKNOWN', lastErrorMessage: null, lastCheckedAt: null, fallbackModeLabel: '' });
    }
    if (url.includes('/health/readiness')) return json({ ai: { enabled: ai.enabled } });
    return json([]);
  });
}

function setup(opts: { ai?: typeof ai; outcome?: typeof outcome; confirm?: boolean } = {}) {
  rows = {
    A1: { status: 'AI_UNAVAILABLE' },
    A2: { status: 'AI_UNAVAILABLE' },
    A3: { status: 'AI_UNAVAILABLE', saving: true },
    X1: { status: 'PENDING_REVIEW' },
  };
  ai = opts.ai ?? { configured: true, enabled: true };
  outcome = opts.outcome ?? {};
  stubApi();
  vi.stubGlobal('confirm', () => opts.confirm ?? true);
  const notices: { type: string; message: string }[] = [];
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>
        <AssistantTab selectedBatchId="" onSelectBatch={() => undefined} onOpenDetail={() => undefined} onOpenRates={() => undefined} onNotify={(n) => notices.push(n)} />
      </Theme>
    </QueryClientProvider>,
  );
  return notices;
}

/** Chờ danh sách bảng và cấu hình AI đều đã tải, để "không có nút" là kết luận thật chứ không phải chưa tải xong */
async function loaded() {
  await screen.findByText(/Đại lý thử A1/);
  await waitFor(() => expect(aiConfigServed).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 50));
}

const bulkButton = () => screen.queryByRole('button', { name: /^Cho AI đọc cả/ });

describe('Ảnh/PDF nạp lúc chưa có AI: nút cho AI đọc cả loạt', () => {
  it('AI đang tắt: không hiện nút (bấm cũng không đọc được)', async () => {
    setup({ ai: { configured: true, enabled: false } });
    await loaded();
    expect(screen.getByText(/AI đang tắt: ảnh và PDF chưa đọc được/)).toBeTruthy();
    expect(bulkButton()).toBeNull();
  });

  it('chưa có key: không hiện nút', async () => {
    setup({ ai: { configured: false, enabled: true } });
    await loaded();
    expect(bulkButton()).toBeNull();
  });

  it('AI sẵn sàng: đọc lần lượt 2 ảnh chờ (bỏ ảnh đang lưu và bảng Excel), báo kết quả và đưa tiêu điểm tới dòng kết quả', async () => {
    const notices = setup();
    const btn = await waitFor(() => {
      const b = bulkButton();
      expect(b).toBeTruthy();
      return b!;
    });
    expect(btn.textContent).toBe('Cho AI đọc cả 2 file');
    fireEvent.click(btn);
    const done = await screen.findByText(/AI đã đọc 2\/2 file\./);
    expect(reparseCalls).toEqual(['A1', 'A2']);
    expect(done.closest('[role="status"]')).toBeTruthy();
    expect(document.activeElement).toBe(done);
    expect(notices.at(-1)).toMatchObject({ type: 'success' });
    // Đọc xong thì hết file chờ: nút biến mất, dòng kết quả vẫn còn
    await waitFor(() => expect(bulkButton()).toBeNull());
    expect(screen.getByText(/AI đã đọc 2\/2 file\./)).toBeTruthy();
  });

  it('AI vẫn chưa đọc được file đầu (key bị từ chối): dừng, không gửi tiếp file sau', async () => {
    const notices = setup({ outcome: { A1: 'still' } });
    const btn = await waitFor(() => {
      const b = bulkButton();
      expect(b).toBeTruthy();
      return b!;
    });
    fireEvent.click(btn);
    await screen.findByText(/AI đã đọc 0\/2 file\./);
    expect(reparseCalls).toEqual(['A1']);
    expect(screen.getByText(/TEST-A1\.jpg: TEST key bị từ chối\..*Cài đặt AI/)).toBeTruthy();
    expect(notices.at(-1)).toMatchObject({ type: 'error' });
  });

  it('một file lỗi máy chủ: vẫn đọc file sau, báo file lỗi', async () => {
    setup({ outcome: { A1: 'error' } });
    const btn = await waitFor(() => {
      const b = bulkButton();
      expect(b).toBeTruthy();
      return b!;
    });
    fireEvent.click(btn);
    await screen.findByText(/AI đã đọc 1\/2 file\./);
    expect(reparseCalls).toEqual(['A1', 'A2']);
    expect(screen.getByText(/^TEST-A1\.jpg: /)).toBeTruthy();
  });

  it('bấm Huỷ ở hộp xác nhận: không gửi gì', async () => {
    setup({ confirm: false });
    const btn = await waitFor(() => {
      const b = bulkButton();
      expect(b).toBeTruthy();
      return b!;
    });
    fireEvent.click(btn);
    await new Promise((r) => setTimeout(r, 50));
    expect(reparseCalls).toEqual([]);
    expect(bulkButton()?.textContent).toBe('Cho AI đọc cả 2 file');
  });
});
