import { describe, expect, it } from 'vitest';
import { noteText, noteWithTags } from '@/lib/note-tags';

const RAW = 'Ô B6 · Sheet TEST [PRICE_FLOOR:1000|PREV:B5] [VAT_COND:TEST] [CONF:INFERRED_AI] [UNSUPPORTED_RULE]';

describe('F257: sửa ghi chú ô giá không làm mất thẻ máy', () => {
  it('ô sửa chỉ hiện phần chữ', () => {
    expect(noteText(RAW)).toBe('Ô B6 · Sheet TEST');
    expect(noteText(null)).toBe('');
    expect(noteText('Dòng 1\nDòng 2 [CONF:FROM_FILE]')).toBe('Dòng 1\nDòng 2');
  });

  it('không sửa gì thì gửi lại đúng ghi chú cũ (không sinh nhật ký thừa)', () => {
    expect(noteWithTags(noteText(RAW), RAW)).toBe(RAW);
    expect(noteWithTags('  Ô B6 · Sheet TEST  ', RAW)).toBe(RAW);
  });

  it('sửa chữ thì giữ đủ thẻ theo thứ tự cũ; xoá hết chữ vẫn giữ thẻ', () => {
    expect(noteWithTags('Đã hỏi đại lý TEST', RAW)).toBe(
      'Đã hỏi đại lý TEST [PRICE_FLOOR:1000|PREV:B5] [VAT_COND:TEST] [CONF:INFERRED_AI] [UNSUPPORTED_RULE]',
    );
    expect(noteWithTags('', RAW)).toBe('[PRICE_FLOOR:1000|PREV:B5] [VAT_COND:TEST] [CONF:INFERRED_AI] [UNSUPPORTED_RULE]');
    expect(noteWithTags('Ghi chú TEST', null)).toBe('Ghi chú TEST');
  });
});

describe('F258: lịch sử sửa ô không hiện mã thô', () => {
  it('mã PPXD/VAT thành chữ, ghi chú bỏ thẻ máy, trống thì (rỗng)', async () => {
    const { formatEditValue } = await import('@/lib/labels');
    expect(formatEditValue('fuel_status', 'EXCL')).toBe('Chưa gồm PPXD');
    expect(formatEditValue('vat_status', 'UNKNOWN')).toBe('Chưa rõ VAT');
    expect(formatEditValue('footnote_text', RAW)).toBe('Ô B6 · Sheet TEST');
    expect(formatEditValue('footnote_text', '[CONF:FROM_FILE]')).toBe('(rỗng)');
    expect(formatEditValue('base_rate', null)).toBe('(rỗng)');
    expect(formatEditValue('fuel_rate_percent', '25')).toBe('25');
  });
});
