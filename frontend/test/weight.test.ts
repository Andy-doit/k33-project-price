import { describe, expect, it } from 'vitest';
import { parseWeightKg } from '@/lib/weight';

describe('F38: đọc cân nặng không đoán', () => {
  it('nhận số kiểu Việt Nam và kiểu chấm', () => {
    expect(parseWeightKg('2')).toBe(2);
    expect(parseWeightKg(' 2,5 ')).toBe(2.5);
    expect(parseWeightKg('0.5')).toBe(0.5);
  });
  it('chữ lẫn vào, trống, 0 hoặc âm là sai, không lấy phần số đầu', () => {
    for (const bad of ['', '  ', 'abc', '2abc', '2.5.1', '0', '-1', '1e3', '2 kg']) expect(parseWeightKg(bad)).toBeNull();
  });
});
