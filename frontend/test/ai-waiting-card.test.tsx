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

// Dữ liệu thử: 2 ảnh nạp lúc chưa có AI, 1 ảnh còn đang lưu, 1 Excel nạp lúc chưa có AI (đã có giá bằng quy tắc),
// 1 CSV nạp lúc chưa có AI (CSV không qua AI), 1 Excel đã có AI đọc, 1 Excel chưa có AI nhưng đã duyệt xong
type Row = { status: string; saving?: boolean; ext: string; mode?: string; aiStatus?: string };
let rows: Record<string, Row> = {};
let ai = { configured: true, enabled: true };
let reparseCalls: string[] = [];
let aiConfigServed = 0;
let confirmMessages: string[] = [];
/** Kết quả máy chủ trả cho từng lần đọc lại: 'ok' | 'still' (AI vẫn chưa đọc được) | 'error' (HTTP 500) | 'skipped' (đọc xong, 2 chỗ sửa tay không áp lại được) */
let outcome: Record<string, 'ok' | 'still' | 'error' | 'skipped'> = {};

const isImage = (id: string) => !/xlsx|csv/.test(rows[id].ext);
const batch = (id: string) => ({
  id,
  batch_code: `TEST-${id}`,
  version_number: 1,
  batch_status: rows[id].status,
  saving: rows[id].saving ?? false,
  ingestion_mode: rows[id].mode ?? (isImage(id) ? 'AI_UNAVAILABLE' : 'RULE_ONLY_NO_AI'),
  ai_status: rows[id].aiStatus ?? 'MISSING_KEY',
  partner_name: `Đại lý thử ${id}`,
  source_filename: `TEST-${id}.${rows[id].ext}`,
  total_rows_extracted: isImage(id) ? 0 : 10,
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
      const image = isImage(id);
      const read = o !== 'still';
      if (read) rows[id] = { ...rows[id], status: 'PENDING_REVIEW', mode: image ? 'AI_VISION' : 'HYBRID_EXCEL_AI', aiStatus: 'SUCCESS' };
      return json({
        status: read ? 'SUCCESS' : 'AI_UNAVAILABLE',
        isDuplicate: false,
        batchId: id,
        batchCode: `TEST-${id}`,
        batchStatus: rows[id].status,
        ingestionMode: read ? rows[id].mode : image ? 'AI_UNAVAILABLE' : 'RULE_ONLY_NO_AI',
        aiUsed: read,
        aiStatus: read ? 'SUCCESS' : 'INVALID_KEY',
        aiWarning: read ? null : 'TEST key bị từ chối.',
        totalRows: 3,
        validRows: 0,
        warningRows: 0,
        message: 'TEST',
        carriedEdits: 0,
        skippedEdits: o === 'skipped' ? ['TEST giá dòng 1', 'TEST phụ phí 2'] : [],
      });
    }
    if (/\/intake\/batches$/.test(url)) return json(Object.keys(rows).map(batch));
    if (/\/system\/ai-config$/.test(url)) {
      aiConfigServed += 1;
      return json({ ...ai, provider: 'openai', providers: [], model: 'TEST', maskedKey: null, source: 'NONE', lastStatus: 'UNKNOWN', lastErrorMessage: null, lastCheckedAt: null, fallbackModeLabel: '' });
    }
    if (url.includes('/health/readiness')) return json({ ai: { enabled: ai.enabled } });
    return json([]);
  });
}

function setup(opts: { ai?: typeof ai; outcome?: typeof outcome; confirm?: boolean; rows?: Record<string, Row> } = {}) {
  rows = opts.rows ?? {
    A1: { status: 'AI_UNAVAILABLE', ext: 'jpg' },
    A2: { status: 'AI_UNAVAILABLE', ext: 'pdf' },
    A3: { status: 'AI_UNAVAILABLE', ext: 'jpg', saving: true },
    E1: { status: 'PENDING_REVIEW', ext: 'xlsx' },
    C1: { status: 'PENDING_REVIEW', ext: 'csv' },
    E2: { status: 'PENDING_REVIEW', ext: 'xlsx', mode: 'HYBRID_EXCEL_AI', aiStatus: 'SUCCESS' },
    E3: { status: 'APPROVED', ext: 'xlsx' },
  };
  ai = opts.ai ?? { configured: true, enabled: true };
  outcome = opts.outcome ?? {};
  confirmMessages = [];
  stubApi();
  vi.stubGlobal('confirm', (message: string) => {
    confirmMessages.push(message);
    return opts.confirm ?? true;
  });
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
const readyButton = () =>
  waitFor(() => {
    const b = bulkButton();
    expect(b).toBeTruthy();
    return b!;
  });

describe('File nạp lúc chưa có AI: nút cho AI đọc cả loạt (ảnh/PDF và Excel)', () => {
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

  it('AI sẵn sàng: đọc lần lượt ảnh/PDF rồi Excel (bỏ ảnh đang lưu, CSV, Excel đã có AI đọc, Excel đã duyệt), báo kết quả và đưa tiêu điểm tới dòng kết quả', async () => {
    const notices = setup();
    const btn = await readyButton();
    expect(btn.textContent).toBe('Cho AI đọc cả 3 file');
    expect(btn.closest('section')!.textContent).toMatch(/3 file nạp lúc chưa có AI \(2 ảnh\/PDF, 1 Excel\)/);
    fireEvent.click(btn);
    const done = await screen.findByText(/AI đã đọc 3\/3 file\./);
    expect(reparseCalls).toEqual(['A1', 'A2', 'E1']);
    // Có Excel: hộp xác nhận nói rõ giữ câu đã trả lời / giá sửa tay khi file ra đúng số cũ
    expect(confirmMessages).toHaveLength(1);
    expect(confirmMessages[0]).toMatch(/Gửi 3 file \(2 ảnh\/PDF, 1 Excel\)/);
    expect(confirmMessages[0]).toMatch(/Câu đã trả lời, giá sửa tay và phụ phí đã duyệt được giữ/);
    expect(done.closest('[role="status"]')).toBeTruthy();
    expect(document.activeElement).toBe(done);
    expect(notices.at(-1)).toMatchObject({ type: 'success' });
    // Đọc xong thì hết file chờ: nút biến mất, dòng kết quả vẫn còn
    await waitFor(() => expect(bulkButton()).toBeNull());
    expect(screen.getByText(/AI đã đọc 3\/3 file\./)).toBeTruthy();
  });

  it('chỉ có ảnh/PDF: hộp xác nhận không nhắc tới Excel', async () => {
    setup({ rows: { A1: { status: 'AI_UNAVAILABLE', ext: 'jpg' } } });
    fireEvent.click(await readyButton());
    await screen.findByText(/AI đã đọc 1\/1 file\./);
    expect(confirmMessages[0]).toMatch(/Gửi 1 file \(1 ảnh\/PDF\)/);
    expect(confirmMessages[0]).not.toMatch(/Excel/);
  });

  it('AI vẫn chưa đọc được file đầu (key bị từ chối): dừng, không gửi tiếp file sau', async () => {
    const notices = setup({ outcome: { A1: 'still' } });
    fireEvent.click(await readyButton());
    await screen.findByText(/AI đã đọc 0\/3 file\./);
    expect(reparseCalls).toEqual(['A1']);
    expect(screen.getByText(/TEST-A1\.jpg: TEST key bị từ chối\..*Cài đặt AI/)).toBeTruthy();
    expect(notices.at(-1)).toMatchObject({ type: 'error' });
  });

  it('Excel đọc lại mà AI vẫn không chạy (aiUsed = false): dừng ở Excel đó', async () => {
    setup({ outcome: { E1: 'still' }, rows: { E1: { status: 'PENDING_REVIEW', ext: 'xlsx' }, E4: { status: 'PENDING_REVIEW', ext: 'xlsx' }, A1: { status: 'AI_UNAVAILABLE', ext: 'jpg' } } });
    fireEvent.click(await readyButton());
    await screen.findByText(/AI đã đọc 1\/3 file\./);
    expect(reparseCalls).toEqual(['A1', 'E1']);
    expect(screen.getByText(/TEST-E1\.xlsx: TEST key bị từ chối\./)).toBeTruthy();
  });

  it('Excel có chỗ sửa tay không áp lại được: đọc xong vẫn báo để sửa lại', async () => {
    const notices = setup({ outcome: { E1: 'skipped' } });
    fireEvent.click(await readyButton());
    await screen.findByText(/AI đã đọc 3\/3 file\./);
    expect(screen.getByText(/TEST-E1\.xlsx: 2 chỗ đã sửa \/ đã duyệt không áp lại được/)).toBeTruthy();
    expect(notices.at(-1)).toMatchObject({ type: 'info' });
  });

  it('một file lỗi máy chủ: vẫn đọc file sau, báo file lỗi', async () => {
    setup({ outcome: { A1: 'error' } });
    fireEvent.click(await readyButton());
    await screen.findByText(/AI đã đọc 2\/3 file\./);
    expect(reparseCalls).toEqual(['A1', 'A2', 'E1']);
    expect(screen.getByText(/^TEST-A1\.jpg: /)).toBeTruthy();
  });

  it('bấm Huỷ ở hộp xác nhận: không gửi gì', async () => {
    setup({ confirm: false });
    fireEvent.click(await readyButton());
    await new Promise((r) => setTimeout(r, 50));
    expect(reparseCalls).toEqual([]);
    expect(bulkButton()?.textContent).toBe('Cho AI đọc cả 3 file');
  });
});
