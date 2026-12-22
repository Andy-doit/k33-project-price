import { describe, expect, it } from 'vitest';
import { cellColumn } from '@/components/blocks/PriceMatrix';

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
