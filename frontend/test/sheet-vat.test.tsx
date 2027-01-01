import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { ListTools } from '@/components/features/intake-gate/ListTools';
import type { IntakeGateModel } from '@/components/features/intake-gate/useIntakeGate';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Dữ liệu tự tạo
function renderTools(isBatchLocked = false) {
  const handleBulkUpdate = vi.fn();
  const onNotify = vi.fn();
  const model = {
    statusFilter: 'ALL', setStatusFilter: vi.fn(), selectedSheet: 'AIR X', setSelectedSheet: vi.fn(), setViewMode: vi.fn(),
    showDiff: false, searchTerm: '', setSearchTerm: vi.fn(), reviewView: 'prices', currentBatch: null, isBatchLocked,
    batchSheets: [{ sheetName: 'AIR X', total: 120 }], diffData: null, toolsOpen: true, viewActions: null, showMatrix: true,
    bulkMutation: { isPending: false }, activeStep: 'review', handleBulkUpdate, onNotify,
  } as unknown as IntakeGateModel;
  render(<Theme><ListTools model={model} /></Theme>);
  return { handleBulkUpdate, onNotify };
}

// Không có ConfirmProvider trong test: hộp hỏi rơi về window.confirm
function stubConfirm() {
  const state = { asked: [] as string[], answer: false };
  vi.stubGlobal('confirm', (msg: string) => {
    state.asked.push(msg);
    return state.answer;
  });
  return state;
}

describe('Đổi VAT cả sheet', () => {
  it('hỏi lại kèm số dòng; bấm Thôi thì không đổi, đồng ý thì đổi cả sheet sang Chưa gồm VAT với mức đã gõ', async () => {
    const dialog = stubConfirm();
    const { handleBulkUpdate } = renderTools();
    fireEvent.change(screen.getByLabelText('Mức VAT (%) cho cả sheet'), { target: { value: '10' } });
    const button = screen.getByRole('button', { name: 'Đổi VAT cả sheet' });

    fireEvent.click(button);
    await waitFor(() => expect(dialog.asked).toHaveLength(1));
    expect(dialog.asked[0]).toBe(
      'Đổi VAT 120 dòng của sheet "AIR X" thành CHƯA GỒM VAT 10%?\nGiá báo khách của các dòng này sẽ cộng thêm 10% VAT.',
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(handleBulkUpdate).not.toHaveBeenCalled();

    dialog.answer = true;
    fireEvent.click(button);
    await waitFor(() => expect(handleBulkUpdate).toHaveBeenCalledTimes(1));
    expect(handleBulkUpdate).toHaveBeenCalledWith(undefined, 'AIR X', undefined, 'EXCL', 10);
  });

  it('ô trống hay gõ sai thì báo lỗi, không hỏi, không đổi dòng nào; "8,5" gửi 8,5', async () => {
    const dialog = stubConfirm();
    dialog.answer = true;
    const { handleBulkUpdate, onNotify } = renderTools();
    const input = screen.getByLabelText('Mức VAT (%) cho cả sheet');
    const button = screen.getByRole('button', { name: 'Đổi VAT cả sheet' });

    for (const typed of ['', '8,5,1', 'mười']) {
      fireEvent.change(input, { target: { value: typed } });
      fireEvent.click(button);
    }
    await new Promise((r) => setTimeout(r, 20));
    expect(onNotify).toHaveBeenCalledTimes(3);
    expect(onNotify).toHaveBeenLastCalledWith({
      type: 'error',
      message: 'Gõ mức VAT (%) cho cả sheet, VD: 10 hoặc 8,5. Chưa đổi dòng nào.',
    });
    expect(dialog.asked).toHaveLength(0);
    expect(handleBulkUpdate).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '8,5' } });
    fireEvent.click(button);
    await waitFor(() => expect(handleBulkUpdate).toHaveBeenCalledWith(undefined, 'AIR X', undefined, 'EXCL', 8.5));
    expect(dialog.asked[0]).toMatch(/CHƯA GỒM VAT 8,5%\?/);
  });

  it('bảng đã khóa (đã duyệt) thì không có ô và nút đổi VAT cả sheet', () => {
    renderTools(true);
    expect(screen.queryByLabelText('Mức VAT (%) cho cả sheet')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Đổi VAT cả sheet' })).toBeNull();
  });
});
