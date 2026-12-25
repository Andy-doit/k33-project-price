import { describe, expect, it } from 'vitest';
import { cellColumn, money } from '@/components/blocks/PriceMatrix';

describe('địa chỉ ô trong khung bảng giá', () => {
  it('kiểu Excel A1: tách chữ cột, số cột, số hàng', () => {
    expect(cellColumn('B5')).toEqual({ letters: 'B', number: 2, row: 5 });
    expect(cellColumn('AA12')).toEqual({ letters: 'AA', number: 27, row: 12 });
  });
  it('kiểu CSV R2C3: là cột C hàng 2, không phải "cột R"', () => {
    expect(cellColumn('R2C3')).toEqual({ letters: 'C', number: 3, row: 2 });
    expect(cellColumn('R10C28')).toEqual({ letters: 'AB', number: 28, row: 10 });
  });
  it('địa chỉ lạ: không đoán', () => {
    expect(cellColumn('')).toEqual({ letters: '', number: 0, row: 0 });
  });
});

describe('định dạng giá trong ô (PERF: không dựng Intl.NumberFormat mỗi ô)', () => {
  const values = [0, 1, 999, 1234567.891, -25000.5, 12.345, 0.005, 1e9];
  it('kết quả giống hệt toLocaleString vi-VN: đồng không số lẻ, ngoại tệ tối đa 2 số lẻ', () => {
    for (const v of values) {
      expect(money(v, 'VND')).toBe(v.toLocaleString('vi-VN', { maximumFractionDigits: 0 }));
      expect(money(v)).toBe(v.toLocaleString('vi-VN', { maximumFractionDigits: 0 }));
      expect(money(v, 'USD')).toBe(v.toLocaleString('vi-VN', { maximumFractionDigits: 2 }));
    }
    expect(money(1234567.891, 'VND')).toBe('1.234.568');
    expect(money(12.345, 'USD')).toBe('12,35');
  });
  it('20.000 ô định dạng xong dưới 200 ms (mỗi ô dựng formatter mới thì cỡ 600 ms)', () => {
    const t0 = performance.now();
    for (let i = 0; i < 20000; i++) money(i * 137.5, i % 2 ? 'USD' : 'VND');
    expect(performance.now() - t0).toBeLessThan(200);
  });
});
