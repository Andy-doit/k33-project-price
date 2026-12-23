import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { QuoteResultPanel } from '@/components/features/QuoteResultPanel';
import { formatConfidence, formatQuoteStatus } from '@/lib/labels';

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
