import { describe, expect, it } from 'vitest';
import { breakdownSourceLine } from '@/lib/cell-ref';

describe('dòng nguồn dưới khoản giá (F253)', () => {
  it('không lặp vị trí ô khi notes mở đầu bằng chính source_ref', () => {
    expect(breakdownSourceLine('Ô D15 (DHL EXPRESS)', 'Ô D15 (DHL EXPRESS)')).toBe('[Ô D15 (DHL EXPRESS)]');
    expect(breakdownSourceLine('Ô D15 (DHL EXPRESS)', 'Ô D15 (DHL EXPRESS) · Áp cân tối thiểu Min 2kg')).toBe(
      '[Ô D15 (DHL EXPRESS)] Áp cân tối thiểu Min 2kg',
    );
  });
  it('giữ nguyên ghi chú khác và đổi R4C2 thành B4', () => {
    expect(breakdownSourceLine('Ô A3 · Sheet DHL EXPRESS', 'Tính 25% trên cước cơ bản')).toBe('[Ô A3 · Sheet DHL EXPRESS] Tính 25% trên cước cơ bản');
    expect(breakdownSourceLine('Ô R15C4 (Bảng cước)', 'Ô R15C4 (Bảng cước)')).toBe('[Ô D15 (Bảng cước)]');
    expect(breakdownSourceLine(null, 'Chỉ có ghi chú')).toBe('Chỉ có ghi chú');
    expect(breakdownSourceLine(undefined, undefined)).toBe('');
  });
});
