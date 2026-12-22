import { describe, expect, it } from 'vitest';
import { quality } from '@/components/blocks/AiRunReport';
import type { AiRunRecord } from '@/types/pricing';

const run = { sheetsRead: 0, sheetsFailed: 0, aiRules: 0, totalRows: 4, blockerFindings: 0, otherFindings: 0 } as AiRunRecord;

describe('tóm tắt lần chạy AI', () => {
  it('file ảnh/PDF: không nói "0 sheet"', () => {
    expect(quality(run, true)).toMatch(/^AI đọc trực tiếp cả file ảnh\/PDF · 0 ghi chú\/phụ phí AI trích ra · 4 dòng giá/);
  });
  it('file Excel: vẫn đếm sheet AI đọc và sheet hỏng', () => {
    expect(quality({ ...run, sheetsRead: 3, sheetsFailed: 1 })).toMatch(/^AI đọc được 3 sheet, hỏng 1 · /);
  });
});
