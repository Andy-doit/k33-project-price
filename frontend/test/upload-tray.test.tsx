import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { UploadTray } from '@/components/features/UploadTray';
import { trackUpload } from '@/lib/upload-tray';
import type { UploadJob } from '@/types/pricing';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const job = (over: Partial<UploadJob>): UploadJob => ({
  id: 'j', filename: 'bang-gia.xlsx', status: 'DONE', created_at: new Date().toISOString(),
  started_at: null, finished_at: null, error: null, result: null, ...over,
});

const mount = (jobs: UploadJob[], onOpen = vi.fn()) => {
  vi.stubGlobal('fetch', async (url: string) =>
    new Response(JSON.stringify(String(url).includes('/intake/uploads') ? jobs : [])),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Theme>
        <UploadTray onOpen={onOpen} onNotify={() => undefined} />
      </Theme>
    </QueryClientProvider>,
  );
  return onOpen;
};

describe('khung tiến độ đọc file', () => {
  it('hiện file đang đọc ở mọi màn, thu gọn vẫn thấy tiến độ', async () => {
    trackUpload('a');
    mount([job({ id: 'a', status: 'RUNNING', started_at: new Date().toISOString(), filename: 'KANGO.xlsx' }), job({ id: 'b', filename: 'khac.xlsx' })]);
    await screen.findByText('KANGO.xlsx');
    // file 'b' không gửi từ tab này và đã xong: không hiện
    expect(screen.queryByText('khac.xlsx')).toBeNull();
    fireEvent.click(screen.getByLabelText('Thu gọn'));
    expect(screen.getByRole('button', { name: /Đang đọc 1 file/ })).toBeTruthy();
    expect(screen.queryByText('KANGO.xlsx')).toBeNull();
  });

  it('đọc xong có nút Mở, không tự chuyển màn; mở rồi thì file rời khỏi khay', async () => {
    trackUpload('a');
    const onOpen = mount([job({ id: 'a', result: { batchId: 'B1', totalRows: 120 } as never })]);
    await screen.findByText('Xong: 120 giá');
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Mở' }));
    expect(onOpen).toHaveBeenCalledWith('B1');
    expect(screen.queryByText('bang-gia.xlsx')).toBeNull();
  });

  it('đóng thì ẩn file đã xong', async () => {
    trackUpload('d');
    mount([job({ id: 'd', result: { batchId: 'B1', totalRows: 120 } as never })]);
    await screen.findByText('Xong: 120 giá');
    fireEvent.click(screen.getByLabelText('Đóng'));
    expect(screen.queryByText('bang-gia.xlsx')).toBeNull();
  });

  it('file không nhận ra đại lý: hỏi đại lý ngay trong khung', async () => {
    trackUpload('c', new File(['x'], 'anh.jpg', { type: 'image/jpeg' }));
    mount([job({ id: 'c', status: 'FAILED', filename: 'anh.jpg', error: 'Không nhận ra nhà cung cấp từ file. Hãy chọn nhà cung cấp, hoặc ...' })]);
    await screen.findByText(/File này của đại lý nào/);
    expect(screen.getByText('1 file cần chọn đại lý')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Đọc file này' })).toBeTruthy();
  });
});

describe('F81 khay: lý do hỏi lại đại lý lấy đúng câu máy chủ', () => {
  it('tên gần giống / trùng mã không bị báo thành "không nhận ra"', async () => {
    const error = '"NCC Thử B" gần giống nhà cung cấp đã có (NCC Thử). Hãy chọn nhà cung cấp đó, hoặc đặt tên khác hẳn nếu đúng là đơn vị mới.';
    trackUpload('f81', new File(['x'], 'b.xlsx'));
    mount([job({ id: 'f81', status: 'FAILED', filename: 'b.xlsx', error })]);
    // Cùng câu máy chủ, chỉ gọi "nhà cung cấp" là "đại lý" cho khớp thẻ
    await screen.findByText('"NCC Thử B" gần giống đại lý đã có (NCC Thử). Hãy chọn đại lý đó, hoặc đặt tên khác hẳn nếu đúng là đơn vị mới.');
    expect(screen.queryByText(/Không nhận ra đại lý/)).toBeNull();
  });
});

describe('khay: lần hỏi đại lý đã được thay', () => {
  it('ẩn câu hỏi đại lý khi cùng file đã nạp lại sau đó', async () => {
    const { supersededAsk } = await import('@/components/features/UploadTray');
    const ask = { id: 'a', filename: 'b.csv', file_sha256: 'x', status: 'FAILED', created_at: '2026-12-23T00:00:00Z', started_at: null, finished_at: null, error: 'Không nhận ra nhà cung cấp từ file. Hãy chọn nhà cung cấp…', result: null } as const;
    const redo = { ...ask, id: 'b', status: 'DONE', error: null, created_at: '2026-12-23T00:01:00Z' } as const;
    const other = { ...redo, id: 'c', file_sha256: 'y' } as const;
    expect(supersededAsk(ask, [ask, redo])).toBe(true);
    expect(supersededAsk(ask, [ask, other])).toBe(false);
    expect(supersededAsk(ask, [ask, { ...redo, status: 'FAILED' }])).toBe(false);
  });
});
