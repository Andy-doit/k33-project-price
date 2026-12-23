import { describe, expect, it } from 'vitest';
import { formatKg, parseWeightKg, weightText } from '@/lib/weight';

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

describe('formatKg', () => {
  it('viết cân kiểu Việt cho khách đọc', () => {
    expect(formatKg(30.5)).toBe('30,5 kg');
    expect(formatKg(31)).toBe('31 kg');
    expect(formatKg(0.25)).toBe('0,25 kg');
  });
});

describe('F97: số kiểu nghìn (1.200) không đoán', () => {
  it('1.200, 12.500, 1.000.000 là không đọc được; 1200, 1,2, 2.5, 1.25 vẫn đọc', () => {
    for (const bad of ['1.200', '12.500', '1.000.000', ' 2.000 ']) expect(parseWeightKg(bad)).toBeNull();
    expect(parseWeightKg('1200')).toBe(1200);
    expect(parseWeightKg('1,2')).toBe(1.2);
    expect(parseWeightKg('2.5')).toBe(2.5);
    expect(parseWeightKg('1.25')).toBe(1.25);
    expect(parseWeightKg('1,255')).toBe(1.255);
  });
  it('số điền sẵn viết dấu phẩy nên ô đọc lại đúng (1,255 kg không thành số nghìn)', () => {
    expect(weightText(1.255)).toBe('1,255');
    expect(parseWeightKg(weightText(1.255))).toBe(1.255);
    expect(parseWeightKg(weightText(1200))).toBe(1200);
  });
});
