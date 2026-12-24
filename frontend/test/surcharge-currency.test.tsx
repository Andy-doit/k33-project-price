import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { formatSurcharge } from '@/lib/money';
import { MandatoryFeesCard } from '@/components/blocks/MandatoryFeesCard';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('F115 phụ phí ghi đúng loại tiền (số giả TEST)', () => {
  it('formatSurcharge theo loại tiền và đơn vị', () => {
    expect(formatSurcharge(15, 'PER_SHIPMENT', 'AUD')).toBe('15 AUD/lô');
    expect(formatSurcharge(0.15, 'PER_KG', 'USD')).toBe('0,15 USD/kg');
    expect(formatSurcharge(2000, 'PER_KG', 'VND')).toBe('2.000 đ/kg');
    expect(formatSurcharge(5, 'PERCENT', 'VND')).toBe('5%');
    expect(formatSurcharge(15, 'PER_SHIPMENT', undefined)).toBe('15 (chưa rõ loại tiền)/lô');
  });

  it('thẻ phụ phí bắt buộc không ghi "đ" cho phí USD', async () => {
    const fee = { id: 'f1', partner_id: 'P', partner_name: 'TEST', service_code: null, commodity_code: 'GO_GREEN', commodity_name_vi: 'Phí TEST',
      target_region: 'ALL', surcharge_amount: 15, surcharge_unit: 'PER_SHIPMENT', currency: 'USD', source_sheet_name: null, source_row_index: 2, notes: null };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify([fee]), { status: 200, headers: { 'content-type': 'application/json' } }));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MandatoryFeesCard />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/\+15 USD\/lô/)).toBeTruthy();
    expect(screen.queryByText(/đ\/lô/)).toBeNull();
  });
});
