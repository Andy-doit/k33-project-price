import { describe, expect, it } from 'vitest';
import { parseMoney, parsePercent } from '@/lib/money';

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

describe('parsePercent', () => {
  it('F93: đọc "8,5" và "8.5" là 8,5%, không thành 85 hay 8', () => {
    expect(parsePercent('8,5')).toBe(8.5);
    expect(parsePercent(' 8.5 ')).toBe(8.5);
    expect(parsePercent('18')).toBe(18);
    expect(parsePercent('0')).toBe(0);
  });
  it('chữ lẫn vào hoặc trống thì trả null, không cắt lấy phần đầu', () => {
    expect(parsePercent('')).toBeNull();
    expect(parsePercent('8,5,1')).toBeNull();
    expect(parsePercent('8%')).toBeNull();
    expect(parsePercent('-5')).toBeNull();
  });
});
