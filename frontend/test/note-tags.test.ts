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

  it('F291: trả lời câu hỏi ghi "EXCL (8%)" thì đọc đúng trạng thái và %, "null" là (rỗng)', async () => {
    const { formatEditValue, formatEditField } = await import('@/lib/labels');
    expect(formatEditValue('vat_status', 'EXCL (8%)')).toBe('Chưa gồm VAT 8%');
    expect(formatEditValue('vat_status', 'INCLUDED (null%)')).toBe('Đã gồm VAT');
    expect(formatEditValue('vat_status', 'INCLUDED (0%)')).toBe('Đã gồm VAT');
    expect(formatEditValue('vat_status', 'INCLUDED (8%)')).toBe('Đã gồm VAT 8%');
    expect(formatEditValue('vat_status', 'UNKNOWN (null%)')).toBe('Chưa rõ VAT');
    expect(formatEditValue('vat_status', 'null (null%)')).toBe('Chưa rõ VAT');
    expect(formatEditValue('fuel_status', 'EXCL (22.5%)')).toBe('Chưa gồm PPXD 22,5%');
    expect(formatEditValue('fuel_status', 'INCLUDED (null%)')).toBe('Đã gồm PPXD');
    expect(formatEditValue('weight_step', 'null')).toBe('(rỗng)');
    expect(formatEditValue('weight_step', '0.5')).toBe('0.5');
    expect(formatEditField('min_billable_weight')).toBe('Cân tối thiểu');
  });
});

describe('F262: ghi chú phụ phí không hiện mã máy', () => {
  it('bỏ [UNSUPPORTED_RULE] và "· INFERRED_AI"; "Lần trước" đổi đơn vị, trạng thái thành chữ', async () => {
    const { ruleNoteText } = await import('@/lib/labels');
    expect(ruleNoteText('Ô B12 [UNSUPPORTED_RULE]: Phụ thu TEST')).toBe('Ô B12: Phụ thu TEST');
    expect(ruleNoteText('[AI Đọc Sheet · B5 · INFERRED_AI] [AI gợi ý, chưa tính] Phí TEST')).toBe('[AI Đọc Sheet · B5] [AI gợi ý, chưa tính] Phí TEST');
    expect(ruleNoteText('Phí TEST [Lần trước: 20000 PER_SHIPMENT · ACTIVE]')).toBe('Phí TEST [Lần trước: 20.000/lô · Đang áp dụng]');
    expect(ruleNoteText('[Lần trước: 5 PERCENT · HOLD]')).toBe('[Lần trước: 5% · Giữ lại]');
    expect(ruleNoteText(null)).toBe('');
    expect(ruleNoteText('[AI Rà Sheet] Ghi chú TEST')).toBe('[AI Rà Sheet] Ghi chú TEST');
  });
});

describe('F270: chữ viết hoa trong ngoặc không phải thẻ máy', () => {
  it('ô sửa ghi chú giữ "[DDP]" như chữ, chỉ ẩn thẻ máy đã biết', () => {
    const raw = 'Giao [DDP] tận nơi TEST [CONF:INFERRED_AI] [CONFLICT_AI_VAT: Code=EXCL vs AI=INCLUDED]';
    expect(noteText(raw)).toBe('Giao [DDP] tận nơi TEST');
    expect(noteWithTags('Giao [DDP] tận nơi nhanh TEST', raw)).toBe(
      'Giao [DDP] tận nơi nhanh TEST [CONF:INFERRED_AI] [CONFLICT_AI_VAT: Code=EXCL vs AI=INCLUDED]',
    );
  });
  it('ghi chú phụ phí giữ "[USD]" của file, chỉ bỏ [UNSUPPORTED_RULE]', async () => {
    const { ruleNoteText } = await import('@/lib/labels');
    expect(ruleNoteText('Ô B12 [UNSUPPORTED_RULE]: Phụ thu [USD] TEST')).toBe('Ô B12: Phụ thu [USD] TEST');
  });
});
