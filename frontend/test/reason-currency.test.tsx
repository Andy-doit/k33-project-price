import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { reasonTexts } from '@/components/blocks/PriceMatrix';
import { IntakeTaskBoard } from '@/components/features/IntakeTaskBoard';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Số giả TEST
describe('loại tiền trong lý do cảnh báo và khoản phụ phí', () => {
  it('F125: mức sàn tạm áp ghi theo loại tiền của dòng giá', () => {
    expect(reasonTexts(['PRICE_DROP_FLOOR_4.5'], 'USD')[0]).toContain('sàn 4,5 USD');
    expect(reasonTexts(['PRICE_DROP_FLOOR_125000'], 'VND')[0]).toContain('sàn 125.000 đ');
    expect(reasonTexts('PRICE_DROP_FLOOR_125000')[0]).toContain('sàn 125.000 đ');
  });

  it('F126: khoản tính theo % hiện "2,5%", không hiện như tiền đồng', () => {
    vi.stubGlobal('fetch', async () => new Response('[]', { status: 200 }));
    const rule = {
      id: 'p1', rule_category: 'MANDATORY_FEE', charge_scope: 'MANDATORY_BASELINE', rule_status: 'NEED_REVIEW',
      commodity_name_vi: 'Phí TEST', commodity_code: 'P1', surcharge_amount: 2.5, surcharge_unit: 'PERCENT', currency: 'VND',
      notes: 'Ô A1: TEST', source_sheet_name: 'S', source_row_index: 1,
    } as unknown as Parameters<typeof IntakeTaskBoard>[0]['rules'][number];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <IntakeTaskBoard batchId="b1" rules={[rule]} rulePending={false} onReviewRule={async () => true}
            onContinue={() => undefined} isReparsing={false} onOpenAssistant={() => undefined} onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    expect(screen.getByText('2,5%')).toBeTruthy();
    expect(screen.queryByText(/VND \(PERCENT\)/)).toBeNull();
  });
});
