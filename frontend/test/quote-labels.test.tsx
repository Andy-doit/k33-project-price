import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { QuoteResultPanel } from '@/components/features/QuoteResultPanel';
import { formatConfidence, formatEditReason, formatQuoteStatus } from '@/lib/labels';

afterEach(cleanup);

describe('F39: màn Tính giá nhanh không hiện mã nội bộ', () => {
  it('đổi trạng thái và nguồn số sang chữ', () => {
    expect(formatQuoteStatus('QUOTABLE')).toBe('Báo giá được');
    expect(formatQuoteStatus('QUOTABLE_WITH_ASSUMPTIONS')).toBe('Báo giá được, có giả định');
    expect(formatQuoteStatus('BLOCKED')).toBe('Tạm khóa');
    expect(formatConfidence('FROM_FILE')).toBe('Theo file');
    expect(formatConfidence('INFERRED_AI')).toBe('AI suy ra');
    expect(formatConfidence('OPS_CONFIRMED')).toBe('Đã xác nhận');
  });

  it('khung kết quả không còn chữ QUOTABLE hay OPS_CONFIRMED', () => {
    const quoteResult = {
      snapshot_code: 'QT-1', quote_status: 'QUOTABLE', confidence: 'OPS_CONFIRMED', currency: 'VND',
      chargeable_weight_kg: 5, level1_raw_rate: 590000, level2_baseline_allin: 590000, level3_final_allin: 590000,
      is_quotable: true, breakdown: [{ code: 'BASE', label_vi: 'Cước cơ bản', amount: 590000, status: 'CHARGED', confidence: 'OPS_CONFIRMED' }],
      assumptions: [], blocking_reasons: [], warnings: [],
    };
    const { container } = render(<Theme><QuoteResultPanel quoteResult={quoteResult as never} /></Theme>);
    expect(container.textContent).not.toMatch(/QUOTABLE|OPS_CONFIRMED/);
    expect(screen.getByText('Báo giá được')).toBeTruthy();
  });
});

describe('F40: địa chỉ ô của file CSV ghi kiểu Excel', () => {
  it('R4C2 thành B4, R10C28 thành AB10; chữ khác giữ nguyên', async () => {
    const { readableCellRefs } = await import('@/lib/cell-ref');
    expect(readableCellRefs('Ô R4C2 (CSV)')).toBe('Ô B4 (CSV)');
    expect(readableCellRefs('Ô R10C28 · Sheet X')).toBe('Ô AB10 · Sheet X');
    expect(readableCellRefs('Ô B7 (Sheet A)')).toBe('Ô B7 (Sheet A)');
  });

  it('khung kết quả hiện ô B4, không hiện R4C2', () => {
    const quoteResult = {
      snapshot_code: 'QT-2', quote_status: 'QUOTABLE', currency: 'VND', chargeable_weight_kg: 2,
      level1_raw_rate: 1, level2_baseline_allin: 1, level3_final_allin: 1, is_quotable: true,
      breakdown: [{ code: 'BASE', label_vi: 'Cước', amount: 1, status: 'CHARGED', source_ref: 'Ô R4C2 (CSV)', notes: 'Ô R4C2 (CSV)' }],
      assumptions: [], blocking_reasons: [], warnings: [],
    };
    const { container } = render(<Theme><QuoteResultPanel quoteResult={quoteResult as never} /></Theme>);
    expect(container.textContent).not.toMatch(/R4C2/);
    expect(container.textContent).toMatch(/Ô B4 \(CSV\)/);
  });
});

describe('F170: lịch sử sửa giá hiện giờ VN và lý do bằng chữ', () => {
  it('đổi lý do máy ghi sẵn sang chữ, giữ nguyên lý do người gõ', () => {
    expect(formatEditReason('Ops Inline Edit')).toBe('Sửa tay một ô');
    expect(formatEditReason('Ops Bulk VAT Verification')).toBe('Xác nhận VAT nhiều dòng');
    expect(formatEditReason('Khách báo giá mới')).toBe('Khách báo giá mới');
    expect(formatEditReason(null)).toBe('Chỉnh sửa thủ công');
  });
});
