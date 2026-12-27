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
  it('F75: file trùng mà chọn nhà cung cấp khác thì nói rõ vẫn giữ nhà cung cấp cũ', () => {
    render(
      <UploadJobList
        now={Date.parse('2026-12-11T00:00:05Z')}
        onOpen={vi.fn()}
        jobs={[
          job({ filename: 'trung.xlsx', status: 'DONE', result: { batchId: 'B9', totalRows: 3, isDuplicate: true, partnerIgnored: { requested: 'NCC TEST B', kept: 'NCC TEST A' } } as UploadResponse }),
        ]}
      />,
    );
    expect(screen.getByText(/Bạn chọn "NCC TEST B" nhưng file này đã nạp trước đó cho NCC TEST A, nên vẫn giữ NCC TEST A/)).toBeTruthy();
  });

  it('F134: file trùng với bảng đã hủy / đã duyệt thì nói rõ trạng thái và chỉ "Mở xem", không mời "duyệt"', () => {
    render(
      <UploadJobList
        now={Date.parse('2026-12-11T00:00:05Z')}
        onOpen={vi.fn()}
        jobs={[
          job({ filename: 'huy.xlsx', status: 'DONE', result: { batchId: 'B1', totalRows: 120, isDuplicate: true, batchStatus: 'REJECTED' } as UploadResponse }),
          job({ filename: 'dung.xlsx', status: 'DONE', result: { batchId: 'B2', totalRows: 88, isDuplicate: true, batchStatus: 'ACTIVE' } as UploadResponse }),
          job({ filename: 'cho.xlsx', status: 'DONE', result: { batchId: 'B3', totalRows: 5, isDuplicate: true, batchStatus: 'PENDING_REVIEW' } as UploadResponse }),
        ]}
      />,
    );
    expect(screen.getByText('File đã có sẵn: 120 dòng cước, dùng lại bảng cũ (bảng này đã hủy)')).toBeTruthy();
    expect(screen.getByText('File đã có sẵn: 88 dòng cước, dùng lại bảng cũ (bảng này đã duyệt)')).toBeTruthy();
    expect(screen.getByText('File đã có sẵn: 5 dòng cước, dùng lại bảng cũ (bảng này đang chờ duyệt)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mở xem huy.xlsx' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mở xem dung.xlsx' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mở để duyệt cho.xlsx' })).toBeTruthy();
  });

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

describe('file trùng nội dung lần nạp trước', () => {
  it('danh sách nói "đã có sẵn", không nói "đã đọc xong"', () => {
    render(
      <UploadJobList
        now={Date.parse('2026-12-11T00:00:05Z')}
        onOpen={() => undefined}
        jobs={[job({ filename: 'trung.csv', status: 'DONE', result: { batchId: 'B1', totalRows: 5, isDuplicate: true } as UploadResponse })]}
      />,
    );
    expect(screen.getByText('File đã có sẵn: 5 dòng cước, dùng lại bảng cũ')).toBeTruthy();
  });
  it('ghi chú nêu đại lý của lần nạp trước và bảng đã duyệt hay chưa', async () => {
    const { duplicateNote } = await import('@/components/features/UploadDrawer');
    expect(duplicateNote('Đại lý B', 'ACTIVE')).toMatch(/bảng cũ của Đại lý B \(bảng này đã duyệt\), không tạo bảng mới/);
    expect(duplicateNote('Đại lý B', 'PENDING_REVIEW')).toMatch(/đang chờ duyệt/);
    // F44: bảng cũ đã bị thay hoặc đã hủy thì không được nói "đang chờ duyệt"
    expect(duplicateNote('Đại lý B', 'SUPERSEDED')).toMatch(/đã được thay bằng bảng khác/);
    expect(duplicateNote('Đại lý B', 'REJECTED')).toMatch(/đã hủy/);
    expect(duplicateNote('Đại lý B', 'SUPERSEDED')).not.toMatch(/chờ duyệt/);
  });

  it('ảnh/PDF chưa đọc được vì AI không chạy: không báo "Đã đọc xong", nói rõ cần AI đọc lại', () => {
    render(
      <UploadJobList
        now={Date.parse('2026-12-11T00:00:05Z')}
        onOpen={() => undefined}
        jobs={[job({ filename: 'anh.png', status: 'DONE', result: { batchId: 'B9', totalRows: 0, batchStatus: 'AI_UNAVAILABLE' } as UploadResponse })]}
      />,
    );
    expect(screen.queryByText(/Đã đọc xong/)).toBeNull();
    expect(screen.getByText('Chưa đọc được giá vì AI không chạy được. Mở để cho AI đọc lại.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mở để duyệt anh.png' })).toBeTruthy();
  });

  it('chỉ chọn file CSV thì không nói là gửi nội dung tới AI (CSV luôn do hệ thống đọc)', async () => {
    const { aiShareNote } = await import('@/components/features/UploadDrawer');
    const f = (name: string) => ({ name }) as File;
    expect(aiShareNote([f('a.csv'), f('B.CSV')])).toMatch(/không gửi tới AI/);
    expect(aiShareNote([f('a.csv'), f('b.xlsx')])).toMatch(/được gửi tới nhà cung cấp AI/);
    expect(aiShareNote([])).toMatch(/được gửi tới nhà cung cấp AI/);
  });

  it('F45: AI tắt hoặc chưa có Key thì không hứa gửi AI, không cho chọn model', async () => {
    const { aiWillRead } = await import('@/components/features/UploadDrawer');
    expect(aiWillRead(undefined)).toBe(false);
    expect(aiWillRead({ enabled: true, configured: false })).toBe(false);
    expect(aiWillRead({ enabled: false, configured: true })).toBe(false);
    expect(aiWillRead({ enabled: true, configured: true })).toBe(true);
  });

  it('file nạp trước không bị làm mờ (giữ đủ tương phản chữ)', () => {
    render(
      <UploadJobList
        now={Date.parse('2026-12-11T00:10:00Z')}
        onOpen={vi.fn()}
        jobs={[
          job({ id: 'cu', filename: 'cu.csv', status: 'DONE', created_at: '2026-12-11T00:00:00Z', result: { batchId: 'B0', totalRows: 3 } as UploadResponse }),
          job({ id: 'moi', filename: 'moi.csv', status: 'DONE', created_at: '2026-12-11T00:09:00Z', result: { batchId: 'B1', totalRows: 5 } as UploadResponse }),
        ]}
      />,
    );
    Array.from(document.querySelectorAll("li")).forEach((li) => expect(li.className).not.toMatch(/opacity-/));
  });
});

describe('F287: khung nạp file, lần hỏi nhà cung cấp', () => {
  const ask = job({ id: 'ask', filename: 'gamma.xlsx', file_sha256: 'x', status: 'FAILED', created_at: '2026-12-11T00:00:00Z',
    error: 'Không nhận ra nhà cung cấp từ file. Hãy chọn nhà cung cấp, hoặc chọn "Nhà cung cấp mới" và nhập tên.' });
  it('nói rõ phải chọn lại file sau khi chọn nhà cung cấp', () => {
    render(<UploadJobList now={Date.parse('2026-12-11T00:00:05Z')} onOpen={vi.fn()} jobs={[ask]} />);
    expect(screen.getByText(/nhập tên\. Chọn xong thì chọn lại file này và bấm "Phân tích file"\.$/)).toBeTruthy();
  });
  it('cùng file đã nạp lại xong thì không còn dòng hỏi cũ', () => {
    const redo = job({ id: 'redo', filename: 'gamma.xlsx', file_sha256: 'x', status: 'DONE', created_at: '2026-12-11T00:01:00Z',
      result: { batchId: 'B7', totalRows: 54 } as UploadResponse });
    render(<UploadJobList now={Date.parse('2026-12-11T00:01:05Z')} onOpen={vi.fn()} jobs={[ask, redo]} />);
    expect(screen.getByText('Đã đọc xong: 54 dòng cước')).toBeTruthy();
    expect(screen.queryByText(/Không nhận ra nhà cung cấp/)).toBeNull();
  });
});
