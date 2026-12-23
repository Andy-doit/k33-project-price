import { describe, expect, it } from 'vitest';
import { csvCell } from '@/lib/csv';

describe('csvCell', () => {
  it('chặn chữ bị Excel hiểu là công thức', () => {
    expect(csvCell('=HYPERLINK("http://x.test","bấm")')).toBe('"\'=HYPERLINK(""http://x.test"",""bấm"")"');
    expect(csvCell('+1+1')).toBe('"\'+1+1"');
    expect(csvCell('@SUM(A1)')).toBe('"\'@SUM(A1)"');
    expect(csvCell('-2+3')).toBe('"\'-2+3"');
    expect(csvCell('\t=1')).toBe('"\'\t=1"');
  });

  it('giữ nguyên chữ thường và số, kể cả số âm', () => {
    expect(csvCell('ZONE 1')).toBe('"ZONE 1"');
    expect(csvCell(-5)).toBe('"-5"');
    expect(csvCell('-12.5')).toBe('"-12.5"');
    expect(csvCell(1234)).toBe('"1234"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell('a "b"')).toBe('"a ""b"""');
  });
});
