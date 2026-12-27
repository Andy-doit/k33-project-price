import { describe, expect, it } from 'vitest';
import { formatKg, kgNumber } from '@/lib/weight';

describe('F263: cân nặng hiện kiểu Việt ở mọi màn', () => {
  it('dấu phẩy thập phân, dấu chấm hàng nghìn; thiếu số thì "—" thay vì làm vỡ màn', () => {
    expect(kgNumber(0.5)).toBe('0,5');
    expect(kgNumber(1.125)).toBe('1,125');
    expect(kgNumber(1200)).toBe('1.200');
    expect(formatKg(1.5)).toBe('1,5 kg');
    expect(kgNumber(undefined)).toBe('—');
    expect(formatKg(null)).toBe('— kg');
    expect(kgNumber(Number.NaN)).toBe('—');
  });
});
