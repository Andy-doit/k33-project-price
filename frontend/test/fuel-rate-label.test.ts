import { describe, expect, it } from 'vitest';
import { formatFuelRate } from '@/lib/labels';

describe('nhãn PPXD ở Bảng giá đang dùng', () => {
  it('F105: chưa gồm thì ghi mức % đã cộng (kiểu Việt), thiếu % thì nói thiếu', () => {
    expect(formatFuelRate('EXCL', 10)).toBe('PPXD +10%');
    expect(formatFuelRate('EXCL', 8.5)).toBe('PPXD +8,5%');
    expect(formatFuelRate('EXCL', null)).toBe('Thiếu % PPXD');
    expect(formatFuelRate('INCLUDED', null)).toBe('Đã gồm PPXD');
    expect(formatFuelRate('UNKNOWN', null)).toBe('Chưa rõ PPXD');
  });
});
