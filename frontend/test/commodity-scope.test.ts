import { describe, expect, it } from 'vitest';
import { applicableCommodities } from '@/lib/commodity-scope';

const item = (code: string, sheet: string, extra: Record<string, string> = {}) => ({
  partner_id: 'CYL',
  commodity_code: code,
  source_sheet_name: sheet,
  ...extra,
});
const codes = (list: ReturnType<typeof item>[], service: Record<string, string>) =>
  applicableCommodities(list, { partner_id: 'CYL', ...service }).map((c) => c.commodity_code);

describe('loại hàng chọn được', () => {
  it('lấy bảng phụ thu chung và ghi chú của đúng sheet, bỏ ghi chú sheet khác', () => {
    const list = [item('A', 'BẢNG PHỤ THU NZ'), item('B', 'CT MỸ'), item('C', 'CT ÚC')];
    expect(codes(list, { source_sheet_name: 'CT ÚC' })).toEqual(['A', 'C']);
  });
  it('bảng phụ phí của một hãng chỉ áp cho hãng đó', () => {
    const list = [item('A', 'PHỤ PHÍ DHL')];
    expect(codes(list, { source_sheet_name: 'UPS', carrier_code: 'UPS' })).toEqual([]);
    expect(codes(list, { source_sheet_name: 'GIÁ DHL', carrier_code: 'DHL' })).toEqual(['A']);
  });
});

import { dependsOnArea } from '../src/lib/public-quote';

it('báo khi cùng một bảng còn giá cho khu vực khác', () => {
  const auckland = { partner_name: 'A', sheet_name: 'S', dest_zone: 'AUCKLAND' };
  const rest = { ...auckland, dest_zone: 'PHẦN CÒN LẠI' };
  expect(dependsOnArea(auckland, [auckland, rest])).toBe(true);
  expect(dependsOnArea(auckland, [auckland, { ...rest, partner_name: 'B' }])).toBe(false);
});
