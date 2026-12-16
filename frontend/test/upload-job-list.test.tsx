import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UploadJobList } from '@/components/features/UploadJobList';
import type { UploadJob, UploadResponse } from '@/types/pricing';

const job = (over: Partial<UploadJob>): UploadJob => ({
  id: over.filename ?? 'a', filename: 'a.xlsx', status: 'QUEUED', created_at: '2026-12-11T00:00:00Z', started_at: null,
  finished_at: null, error: null, result: null, ...over,
});

afterEach(cleanup);

describe('danh sách tiến độ nạp', () => {
  it('nói rõ file nào đang chờ, đang đọc, lỗi và mở được file đã xong', () => {
    const onOpen = vi.fn();
    render(
      <UploadJobList
        now={Date.parse('2026-12-11T00:00:05Z')}
        onOpen={onOpen}
        jobs={[
          job({ filename: 'cho.xlsx' }),
          job({ filename: 'doc.xlsx', status: 'RUNNING', started_at: '2026-12-11T00:00:00Z' }),
          job({ filename: 'loi.xls', status: 'FAILED', error: 'Hãy lưu thành .xlsx' }),
          job({ filename: 'xong.xlsx', status: 'DONE', result: { batchId: 'B1', totalRows: 12 } as UploadResponse }),
        ]}
      />,
    );
    expect(screen.getByText('Đang chờ đến lượt')).toBeTruthy();
    expect(screen.getByText('Đang đọc… 5 giây')).toBeTruthy();
    expect(screen.getByText('Hãy lưu thành .xlsx')).toBeTruthy();
    fireEvent.click(screen.getByText('Mở để duyệt'));
    expect(onOpen).toHaveBeenCalledWith('B1');
  });

  it('file của lần nạp trước chỉ là "Mở lại", file vừa nạp mới là "Mở để duyệt"', () => {
    const onOpen = vi.fn();
    render(
      <UploadJobList
        now={Date.parse('2026-12-11T01:00:00Z')}
        onOpen={onOpen}
        jobs={[
          job({ filename: 'cu.xlsx', status: 'DONE', created_at: '2026-12-11T00:00:00Z', result: { batchId: 'OLD', totalRows: 5 } as UploadResponse }),
          job({ filename: 'moi.jpg', status: 'DONE', created_at: '2026-12-11T00:30:00Z', result: { batchId: 'NEW', totalRows: 34 } as UploadResponse }),
        ]}
      />,
    );
    expect(screen.getAllByText('Mở để duyệt')).toHaveLength(1);
    fireEvent.click(screen.getByText('Mở để duyệt'));
    expect(onOpen).toHaveBeenCalledWith('NEW');
    fireEvent.click(screen.getByText('Mở lại'));
    expect(onOpen).toHaveBeenLastCalledWith('OLD');
  });
});
