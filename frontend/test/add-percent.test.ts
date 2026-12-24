import { describe, expect, it } from 'vitest';
import { addPercent, moneyDecimals } from '@/lib/money';

describe('F109 addPercent: cộng % không lệch vì số thực', () => {
  it('1.666.650 + 15% = 1.916.648 (không phải 1.916.647)', () => {
    expect(1666650 * (1 + 15 / 100)).toBeLessThan(1916647.5); // cách cũ: lệch ngay dưới .5
    expect(addPercent(1666650, 15)).toBe(1916648);
  });
  it('ngoại tệ giữ 2 số lẻ: 5,5 USD + 10% = 6,05', () => {
    expect(addPercent(5.5, 10, moneyDecimals('USD'))).toBe(6.05);
    expect(addPercent(5.5, 10, moneyDecimals('VND'))).toBe(6);
  });
  it('% lẻ: 100.000 + 8,5% = 108.500', () => {
    expect(addPercent(100000, 8.5)).toBe(108500);
  });
});
