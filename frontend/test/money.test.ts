import { describe, expect, it } from 'vitest';
import { parseMoney } from '@/lib/money';

describe('đọc số tiền gõ tay', () => {
  it('dấu chấm hay phẩy ngăn hàng nghìn không biến 25.000 thành 25', () => {
    expect(parseMoney('25.000')).toBe(25000);
    expect(parseMoney('25,000')).toBe(25000);
    expect(parseMoney('1.234.567')).toBe(1234567);
    expect(parseMoney(' 350 000 ')).toBe(350000);
  });
  it('số lẻ vẫn đọc được, chữ thì không', () => {
    expect(parseMoney('5,5')).toBe(5.5);
    expect(parseMoney('5.5')).toBe(5.5);
    expect(parseMoney('25000')).toBe(25000);
    expect(parseMoney('25k')).toBeNaN();
    expect(parseMoney('-5')).toBeNaN();
  });
});
