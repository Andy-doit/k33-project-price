import { describe, expect, it } from 'vitest';
import { answeredByText, readingText } from '@/lib/assistant';

const base = { ai_used: false, ai_status: 'MISSING_KEY', ai_sheets: 0, ai_failed_sheets: [], ai_suggested_fees: 0, ai_questions: 0, skill_code: null, skill_summary: null };

describe('dòng "Đọc bởi"', () => {
  it('chưa có key: nói rõ chỉ hệ thống đọc', () => {
    expect(readingText(base)).toEqual(['Đọc bởi: hệ thống (lúc đọc AI đang tắt hoặc chưa có Key nên AI chưa rà ghi chú).']);
  });
  it('có AI: nói AI làm gì, gợi ý chưa vào giá, sheet AI chưa đọc, và skill đã dùng', () => {
    const lines = readingText({ ...base, ai_used: true, ai_status: 'SUCCESS', ai_sheets: 12, ai_suggested_fees: 5, ai_questions: 2, ai_failed_sheets: ['UPS'], skill_code: 'SK-1' });
    expect(lines[0]).toMatch(/hệ thống \+ AI.*12 sheet.*5 phụ phí \(đang giữ, chưa tính vào giá\).*gợi ý 2 điểm nên xem \(không bắt buộc\)/);
    expect(lines[1]).toBe('AI chưa đọc được 1 sheet: UPS.');
    expect(lines[2]).toBe('Đã dùng ghi nhớ của đại lý (SK-1).');
  });
  it('file CSV: không hiện mã nội bộ, không hứa AI rà thêm', () => {
    const lines = readingText({ ...base, ai_status: 'CSV_RULE_ONLY' });
    expect(lines).toEqual(['Đọc bởi: hệ thống. File CSV chỉ có bảng số, không có ghi chú để AI rà.']);
  });
  it('file ảnh/PDF: nói rõ giá do AI đọc, không nói "giá do hệ thống đọc"', () => {
    const lines = readingText({ ...base, ingestion_mode: 'AI_VISION', ai_used: true, ai_status: 'SUCCESS' });
    expect(lines[0]).toMatch(/^Đọc bởi: AI \(file ảnh\/PDF\)\. Giá do AI đọc/);
    expect(lines.join(' ')).not.toMatch(/Giá do hệ thống đọc/);
  });
});

describe('nhãn "AI gợi ý"', () => {
  it('chỉ gắn cho câu AI nêu, không gắn cho câu hệ thống cùng nhóm', async () => {
    const { isAiQuestion } = await import('@/lib/assistant');
    expect(isAiQuestion({ question_key: 'AI_AUDIT:vat-ups' })).toBe(true);
    expect(isAiQuestion({ question_key: 'UNREAD_CELLS:UPS' })).toBe(false);
    expect(isAiQuestion({ question_key: 'BATCH_FOREIGN_CURRENCY' })).toBe(false);
  });
});

describe('answeredByText', () => {
  it('không hiện mã nội bộ SYSTEM_EXTRACTOR cho người dùng', () => {
    // F309: câu tỷ giá chung / việc đã làm ở màn chi tiết cũng do hệ thống ghi, không phải đọc từ file
    expect(answeredByText('SYSTEM_EXTRACTOR')).toBe('hệ thống tự ghi');
    expect(answeredByText('Ops (demo)')).toBe('Ops (demo)');
    expect(answeredByText(null)).toBe('');
  });
});
