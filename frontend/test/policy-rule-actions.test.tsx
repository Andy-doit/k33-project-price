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

describe('sửa số tiền phụ thu', () => {
  const editAndApprove = async (amount: string, min?: string) => {
    const onReview = vi.fn(async () => true);
    render(<Theme><PolicyRuleActions rule={rule('100.000/Kg')} pending={false} onReview={onReview} /></Theme>);
    fireEvent.click(screen.getByText('Sửa'));
    fireEvent.change(screen.getByLabelText('Số tiền — Hàng thử'), { target: { value: amount } });
    if (min !== undefined) fireEvent.change(screen.getByLabelText('Mức tối thiểu — Hàng thử'), { target: { value: min } });
    fireEvent.click(screen.getByText('Duyệt'));
    return onReview;
  };

  it('F95: gõ "120.000" (ô gợi ý viết kiểu Việt) là một trăm hai mươi nghìn, không phải 120', async () => {
    const onReview = await editAndApprove('120.000', '50.000');
    await waitFor(() => expect(onReview).toHaveBeenCalledTimes(1));
    expect(onReview).toHaveBeenCalledWith('APPROVED', expect.objectContaining({ surcharge_amount: 120000, min_surcharge_amount: 50000 }));
  });

  it('F95: "1,5" là một rưỡi, không thành 15; "800000" giữ nguyên', async () => {
    const a = await editAndApprove('1,5');
    await waitFor(() => expect(a).toHaveBeenCalledTimes(1));
    expect(a).toHaveBeenCalledWith('APPROVED', expect.objectContaining({ surcharge_amount: 1.5 }));
    cleanup();
    const b = await editAndApprove('800000');
    await waitFor(() => expect(b).toHaveBeenCalledTimes(1));
    expect(b).toHaveBeenCalledWith('APPROVED', expect.objectContaining({ surcharge_amount: 800000 }));
  });

  it('F95: số viết sai thì báo lỗi, không duyệt', async () => {
    const onReview = await editAndApprove('12abc');
    expect(await screen.findByText(/Số không hợp lệ/)).toBeTruthy();
    expect(onReview).not.toHaveBeenCalled();
  });
});

describe('F156: sửa phụ thu ngoại tệ', () => {
  it('khoản tính USD: gõ "4.500" chưa rõ 4500 hay 4,5 thì hỏi lại, không duyệt; "4,5" thì gửi 4,5', async () => {
    const usd = { ...rule('4,5 USD/Kg'), currency: 'USD', surcharge_amount: 4 } as unknown as Rule;
    const onReview = vi.fn(async () => true);
    render(<Theme><PolicyRuleActions rule={usd} pending={false} onReview={onReview} /></Theme>);
    fireEvent.click(screen.getByText('Sửa'));
    fireEvent.change(screen.getByLabelText('Số tiền — Hàng thử'), { target: { value: '4.500' } });
    fireEvent.click(screen.getByText('Duyệt'));
    expect(await screen.findByText(/chưa rõ là 4500 hay 4,5 USD/)).toBeTruthy();
    expect(onReview).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Số tiền — Hàng thử'), { target: { value: '4,5' } });
    fireEvent.click(screen.getByText('Duyệt'));
    await waitFor(() => expect(onReview).toHaveBeenCalledWith('APPROVED', expect.objectContaining({ surcharge_amount: 4.5 })));
  });
});

describe('N64: phí đọc từ ảnh cộng cho mọi lô của bảng', () => {
  const imageRule = (category = 'COMMODITY') =>
    ({ ...(rule('AI đọc từ ảnh') as object), commodity_code: 'IMG_ABCDEF12_123456', rule_category: category }) as unknown as Rule;
  const box = () => screen.getByRole('checkbox', { name: 'Cộng cho mọi lô của bảng này — Hàng thử' });

  it('tích rồi Duyệt thì gửi charge_for ALL_SHIPMENTS; không tích thì không gửi gì về cách cộng', async () => {
    const onReview = vi.fn(async () => true);
    const { unmount } = render(<Theme><PolicyRuleActions rule={imageRule()} pending={false} onReview={onReview} /></Theme>);
    expect(box().getAttribute('aria-checked')).toBe('false');
    fireEvent.click(box());
    fireEvent.click(screen.getByText('Duyệt'));
    await waitFor(() => expect(onReview).toHaveBeenCalledWith('APPROVED', expect.objectContaining({ charge_for: 'ALL_SHIPMENTS' })));
    unmount();
    const plain = vi.fn(async () => true);
    render(<Theme><PolicyRuleActions rule={imageRule()} pending={false} onReview={plain} /></Theme>);
    fireEvent.click(screen.getByText('Duyệt'));
    await waitFor(() => expect(plain).toHaveBeenCalledWith('APPROVED', expect.objectContaining({ charge_for: undefined })));
  });

  it('tích mà bấm Giữ lại thì báo, không gửi; phí đã là phí bắt buộc thì bỏ tích gửi WHEN_SELECTED', async () => {
    const onReview = vi.fn(async () => true);
    const { unmount } = render(<Theme><PolicyRuleActions rule={imageRule()} pending={false} onReview={onReview} /></Theme>);
    fireEvent.click(box());
    fireEvent.click(screen.getByText('Giữ lại'));
    expect(onReview).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('thì bấm Duyệt');
    unmount();
    render(<Theme><PolicyRuleActions rule={imageRule('MANDATORY_FEE')} pending={false} onReview={onReview} /></Theme>);
    expect(box().getAttribute('aria-checked')).toBe('true');
    fireEvent.click(box());
    fireEvent.click(screen.getByText('Duyệt'));
    await waitFor(() => expect(onReview).toHaveBeenCalledWith('APPROVED', expect.objectContaining({ charge_for: 'WHEN_SELECTED' })));
  });

  it('phí đang cộng mọi lô mà bấm Giữ lại (chưa bỏ tích) thì báo, không gửi; bỏ tích rồi Giữ lại thì gửi WHEN_SELECTED', async () => {
    const onReview = vi.fn(async () => true);
    render(<Theme><PolicyRuleActions rule={imageRule('MANDATORY_FEE')} pending={false} onReview={onReview} /></Theme>);
    fireEvent.click(screen.getByText('Giữ lại'));
    expect(onReview).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('khóa báo giá cả bảng');
    fireEvent.click(box());
    fireEvent.click(screen.getByText('Giữ lại'));
    await waitFor(() => expect(onReview).toHaveBeenCalledWith('HOLD', expect.objectContaining({ charge_for: 'WHEN_SELECTED' })));
  });

  it('phí theo món hay theo nấc thì không tích được "cộng mọi lô"', () => {
    const { unmount } = render(
      <Theme><PolicyRuleActions rule={{ ...imageRule(), surcharge_unit: 'PER_ITEM' } as Rule} pending={false} onReview={vi.fn()} /></Theme>,
    );
    expect(box().hasAttribute('disabled') || box().getAttribute('data-disabled') !== null).toBe(true);
    expect(screen.getByText(/Phí theo món \/ chai \/ cái hoặc theo nấc/)).toBeTruthy();
    unmount();
    const ranged = render(<Theme><PolicyRuleActions rule={{ ...imageRule(), tiers_json: JSON.stringify({ rangeMax: 700000 }) } as Rule} pending={false} onReview={vi.fn()} /></Theme>);
    expect(box().hasAttribute('disabled') || box().getAttribute('data-disabled') !== null).toBe(true);
    ranged.unmount();
    render(<Theme><PolicyRuleActions rule={{ ...imageRule(), tiers_json: JSON.stringify({ extraPerPiece: { amount: 20000, unitLabel: 'món' } }) } as Rule} pending={false} onReview={vi.fn()} /></Theme>);
    expect(box().hasAttribute('disabled') || box().getAttribute('data-disabled') !== null).toBe(true);
  });

  it('số dễ nhầm: chỉ tích "cộng mọi lô" chưa sửa số thì vẫn hỏi lại trước khi duyệt', () => {
    const onReview = vi.fn(async () => true);
    render(<Theme><PolicyRuleActions rule={{ ...imageRule(), notes: 'x ⚠ Cần kiểm số: câu có 2 số tiền' } as Rule} pending={false} onReview={onReview} /></Theme>);
    fireEvent.click(box());
    fireEvent.click(screen.getByText('Duyệt'));
    expect(onReview).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('câu có 2 số tiền');
  });

  it('không hiện với phụ thu của file Excel, hay khi bảng đã chốt duyệt', () => {
    const { unmount } = render(<Theme><PolicyRuleActions rule={rule('x')} pending={false} onReview={vi.fn()} /></Theme>);
    expect(screen.queryByRole('checkbox')).toBeNull();
    unmount();
    render(<Theme><PolicyRuleActions rule={imageRule()} pending={false} onReview={vi.fn()} allowChargeChange={false} /></Theme>);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
