import { describe, expect, it } from 'vitest';
import { groupIdenticalRules, hasTiers, placesOf } from '@/lib/group-rules';

type Rule = Parameters<typeof groupIdenticalRules>[0][number];
const rule = (over: Partial<Rule>): Rule => ({
  id: 'a', rule_category: 'COMMODITY', commodity_name_vi: 'Yến thô', surcharge_amount: 300000,
  surcharge_unit: 'PER_KG', currency: 'VND', notes: 'Ô E1: 300,000 VND/kg', source_sheet_name: 'LOG_AU',
  source_row_index: 1, ...over,
} as Rule);

describe('gộp khoản phụ thu giống nhau', () => {
  it('cùng nội dung ở hai sheet thì gộp, ghi đủ chỗ xuất hiện', () => {
    const groups = groupIdenticalRules([
      rule({}),
      rule({ id: 'b', notes: 'Ô E104: 300,000 VND/kg', source_sheet_name: 'LOG_US', source_row_index: 104 }),
    ]);
    expect(groups).toHaveLength(1);
    expect(placesOf(groups[0])).toBe('LOG_AU dòng 1 · LOG_US dòng 104');
  });

  it('khác số tiền hoặc khác câu gốc thì không gộp', () => {
    const groups = groupIdenticalRules([
      rule({}),
      rule({ id: 'b', surcharge_amount: 30000 }),
      rule({ id: 'c', notes: 'Ô E1: 300,000 VND/kg (sau đóng gói)' }),
    ]);
    expect(groups).toHaveLength(3);
  });
});

describe('nhãn bậc giá', () => {
  it('dịch vụ được miễn không bị hiểu là có bậc giá', () => {
    expect(hasTiers('{"exemptServices":["LOG_AU02"]}')).toBe(false);
    expect(hasTiers('{"weightTiers":[]}')).toBe(true);
  });
});
