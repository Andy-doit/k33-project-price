import { describe, expect, it } from 'vitest';
import { zipSummary } from '@/components/features/intake-gate/SheetInspector';

const group = (sheet: string, zip_count: number, surcharge_amount: number, currency = 'VND') => ({
  source_sheet_name: sheet,
  zone_type: 'REMOTE',
  rule_status: 'HOLD',
  surcharge_amount,
  surcharge_unit: 'PER_SHIPMENT',
  currency,
  zip_count,
});

describe('D17: nhãn danh sách vùng xa của một sheet', () => {
  it('cộng mọi nhóm của sheet và nêu số mức phí, không chỉ lấy nhóm đầu', () => {
    const groups = [group('VX TEST', 7, 150000), group('VX TEST', 700, 250000), group('VX TEST', 22, 300000), group('KHÁC', 5, 1)];
    expect(zipSummary(groups, 'VX TEST')).toBe('729 mã ZIP · 3 mức phí');
  });

  it('một mức phí (dù chia nhiều nhóm) thì ghi rõ mức đó', () => {
    const one = zipSummary([group('VX TEST', 10, 150000), group('VX TEST', 5, 150000)], 'VX TEST');
    expect(one).toMatch(/^15 mã ZIP · /);
    expect(one).not.toMatch(/mức phí/);
  });

  it('báo mã chưa gắn phí, và trả null khi sheet không có danh sách', () => {
    expect(zipSummary([group('VX TEST', 3, 0)], 'VX TEST')).toBe('3 mã ZIP · Chưa gắn phí');
    expect(zipSummary([group('VX TEST', 3, 0), group('VX TEST', 4, 9), group('VX TEST', 2, 8)], 'VX TEST')).toBe(
      '9 mã ZIP · 2 mức phí, có mã chưa gắn phí',
    );
    expect(zipSummary(undefined, 'VX TEST')).toBeNull();
    expect(zipSummary([group('KHÁC', 3, 9)], 'VX TEST')).toBeNull();
  });
});
