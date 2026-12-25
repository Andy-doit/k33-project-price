import { describe, expect, it } from 'vitest';
import { shortFileName } from '@/lib/labels';

describe('D30: tên file dài trong menu chọn bảng giá', () => {
  it('tên ngắn giữ nguyên', () => {
    expect(shortFileName('bang-gia-TEST.xlsx')).toBe('bang-gia-TEST.xlsx');
  });
  it('tên dài cắt giữa, giữ đuôi file, không quá 60 ký tự', () => {
    const name = `${'a'.repeat(2000)}-cuoi.xlsx`;
    const out = shortFileName(name);
    expect(Array.from(out).length).toBe(60);
    expect(out.endsWith('-cuoi.xlsx')).toBe(true);
    expect(out).toContain('…');
  });
  it('không cắt đôi emoji hay chữ có dấu', () => {
    const out = shortFileName(`${'😀'.repeat(100)}.xlsx`);
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(out.endsWith('.xlsx')).toBe(true);
  });
});
