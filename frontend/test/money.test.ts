import { describe, expect, it } from 'vitest';
import { formatSurchargeWithMin, parseMoney, parsePercent } from '@/lib/money';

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

describe('F156: tiền ngoại tệ gõ tay có một dấu tách và đúng 3 chữ số sau', () => {
  it('"4.500" / "4,125" USD chưa rõ hàng nghìn hay số lẻ thì hỏi lại; gợi ý cách gõ không còn mơ hồ', async () => {
    const { ambiguousForeignAmount } = await import('@/lib/money');
    const ask = ambiguousForeignAmount('4,125', 'USD');
    expect(ask).toMatch(/4125/);
    expect(ask).toMatch(/4,1250/);
    expect(parseMoney('4,1250')).toBe(4.125);
    expect(ambiguousForeignAmount('4,1250', 'USD')).toBeNull();
    expect(ambiguousForeignAmount('4.500', 'EUR')).toMatch(/4,5\b/);
    expect(ambiguousForeignAmount('1.250', 'UNKNOWN')).not.toBeNull();
  });
  it('tiền đồng, số có nhiều dấu tách, hoặc số lẻ khác 3 chữ số thì không hỏi', async () => {
    const { ambiguousForeignAmount } = await import('@/lib/money');
    expect(ambiguousForeignAmount('25.000', 'VND')).toBeNull();
    expect(ambiguousForeignAmount('1.234.567', 'USD')).toBeNull();
    expect(ambiguousForeignAmount('4,5', 'USD')).toBeNull();
    expect(ambiguousForeignAmount('12.50', 'USD')).toBeNull();
    expect(ambiguousForeignAmount('4500', 'USD')).toBeNull();
  });
});

describe('F264: phần trăm viết kiểu Việt Nam', () => {
  it('số lẻ dùng dấu phẩy, số nguyên giữ nguyên, không phải số thì là gạch', async () => {
    const { formatPercent, percentNumber } = await import('@/lib/money');
    expect(formatPercent(12.3)).toBe('12,3%');
    expect(formatPercent(-4.5)).toBe('-4,5%');
    expect(formatPercent(8)).toBe('8%');
    expect(formatPercent(23.125)).toBe('23,125%');
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(undefined)).toBe('—');
    expect(percentNumber(26.25)).toBe('26,25');
  });
});

describe('mức phụ phí kèm mức tối thiểu ở màn duyệt', () => {
  it('file ghi tối thiểu thì dòng tóm tắt ghi cả mức tối thiểu', () => {
    expect(formatSurchargeWithMin(50000, 'PER_KG', 'VND', 300000)).toBe('50.000 đ/kg, tối thiểu 300.000 đ');
    expect(formatSurchargeWithMin(5, 'PER_KG', 'USD', 25)).toBe('5 USD/kg, tối thiểu 25 USD');
  });
  it('không ghi tối thiểu (trống hoặc 0) thì như cũ', () => {
    expect(formatSurchargeWithMin(50000, 'PER_KG', 'VND', null)).toBe('50.000 đ/kg');
    expect(formatSurchargeWithMin(50000, 'PER_KG', 'VND', undefined)).toBe('50.000 đ/kg');
    expect(formatSurchargeWithMin(50000, 'PER_KG', 'VND', 0)).toBe('50.000 đ/kg');
  });
});
