import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { TopServices } from '@/components/features/TopServices';
import type { CompareQuoteOption } from '@/types/pricing';

afterEach(cleanup);

const option: CompareQuoteOption = {
  partner_id: 'P', partner_name: 'P', service_code: 'S', service_name: 'S', dest_zone: 'ZONE 1', transport_mode: 'SEA',
  region: 'AU', currency: 'VND', chargeable_weight_kg: 30, level1_raw_rate: 1000, level2_baseline_allin: 1000,
  level3_final_allin: 1000, sell_price: 1150, fuel_status: 'INCLUDED', is_quotable: true, unquotable_reason: null, export_block_reason: null, customer_message: null,
};

describe('top dịch vụ trên màn so giá', () => {
  it('tiêu đề nhóm là h2 ngay dưới tiêu đề trang (h1), không nhảy cấp', () => {
    render(<TopServices options={[option]} showInternal={false} />);
    expect(screen.getByRole('heading', { level: 2, name: /Đường biển: 1 dịch vụ rẻ nhất/ })).toBeTruthy();
  });
});
