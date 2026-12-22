import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { PolicyRuleActions, checkNumberReason } from '@/components/features/PolicyRuleActions';

type Rule = Parameters<typeof PolicyRuleActions>[0]['rule'];
const rule = (notes: string) =>
  ({
    id: 'r1', rule_category: 'COMMODITY', commodity_name_vi: 'Hàng thử', commodity_code: 'FEE_1', surcharge_amount: 100000,
    surcharge_unit: 'PER_SHIPMENT', currency: 'VND', rule_status: 'NEED_REVIEW', tiers_json: null, min_surcharge_amount: null, notes,
  }) as unknown as Rule;

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(cleanup);

describe('duyệt một phụ thu có số dễ nhầm', () => {
  it('đọc lý do sau dấu ⚠', () => {
    expect(checkNumberReason('100.000 - 300.000/Kiện ⚠ Cần kiểm số: câu có 2 số tiền')).toBe('câu có 2 số tiền');
    expect(checkNumberReason('100.000/Kg')).toBeNull();
  });

  it('bấm Duyệt chưa sửa gì thì hỏi lại; "Đã đối chiếu, duyệt" mới gửi', async () => {
    const onReview = vi.fn(async () => true);
    render(<Theme><PolicyRuleActions rule={rule('x ⚠ Cần kiểm số: câu có 2 số tiền')} pending={false} onReview={onReview} /></Theme>);
    fireEvent.click(screen.getByText('Duyệt'));
    expect(onReview).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('câu có 2 số tiền');
    fireEvent.click(screen.getByText('Đã đối chiếu, duyệt'));
    await waitFor(() => expect(onReview).toHaveBeenCalledWith('APPROVED', expect.anything()));
  });

  it('"Sửa số" mở ô sửa, không duyệt; dòng không có cờ thì duyệt ngay', async () => {
    const onReview = vi.fn(async () => true);
    const { unmount } = render(<Theme><PolicyRuleActions rule={rule('x ⚠ Cần kiểm số: y')} pending={false} onReview={onReview} /></Theme>);
    fireEvent.click(screen.getByText('Duyệt'));
    fireEvent.click(screen.getByText('Sửa số'));
    expect(onReview).not.toHaveBeenCalled();
    expect(screen.getByText('Sửa xong bấm Duyệt hoặc Giữ lại để lưu.')).toBeTruthy();
    unmount();
    render(<Theme><PolicyRuleActions rule={rule('100.000/Kg')} pending={false} onReview={onReview} /></Theme>);
    fireEvent.click(screen.getByText('Duyệt'));
    await waitFor(() => expect(onReview).toHaveBeenCalledTimes(1));
  });
});
