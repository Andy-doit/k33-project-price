import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProvenanceModal } from '@/components/blocks/CandidateModals';
import type { CandidateItem } from '@/types/pricing';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('F113 hộp đối chiếu ô gốc ghi đúng loại tiền', () => {
  it('giá EUR hiện "EUR", không hiện "đ"', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ rows: [], source_filename: 'thu.xlsx' }), { status: 200 }));
    const item = {
      id: 'i1', batch_id: 'b1', source_sheet_name: 'SEA THU', source_cell_address: 'B3', source_row_index: 3, source_col_index: 2,
      provenance_type: 'EXCEL_CELL', raw_text_value: '3,5', base_rate: 3.5, baseline_allin_rate: 3.85, currency: 'EUR', rate_unit: 'PER_KG',
      fuel_status: 'EXCL', fuel_rate_percent: 10, rule_violation_reasons: '[]',
    } as unknown as CandidateItem;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <ProvenanceModal item={item} onClose={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/3,5 EUR/)).toBeTruthy();
    expect(screen.getByText(/EUR\/kg/)).toBeTruthy();
    expect(screen.getByText('3,85 EUR')).toBeTruthy();
    expect(screen.queryByText(/3,85 đ|3,5 đ/)).toBeNull();
  });
  it('ghi chú nhảy bậc giá USD có số lẻ vẫn hiện, ghi đúng USD', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ rows: [], source_filename: 'thu.xlsx' }), { status: 200 }));
    const item = {
      id: 'i2', batch_id: 'b1', source_sheet_name: 'AIR THU', source_cell_address: 'C4', source_row_index: 4, source_col_index: 3,
      provenance_type: 'EXCEL_CELL', raw_text_value: '5,5', base_rate: 5.5, baseline_allin_rate: null, currency: 'USD', rate_unit: 'PER_KG',
      fuel_status: 'UNKNOWN', rule_violation_reasons: '[]', footnote_text: 'TEST [TIER_CLIFF:20kg=5.5->21kg=4.25]',
    } as unknown as CandidateItem;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <ProvenanceModal item={item} onClose={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/20kg là 5,5 USD, 21kg là 4,25 USD/)).toBeTruthy();
  });
});
