import { describe, expect, it } from 'vitest';
import { formatPlainDate, formatStoredUtc } from '@/lib/datetime';
import { perStepLabel } from '@/lib/labels';

describe('giờ trên phiếu báo giá', () => {
  it('giờ UTC máy chủ lưu được đổi sang giờ Việt Nam', () => {
    expect(formatStoredUtc('2026-12-15 10:55:51')).toBe('15/12/2026 17:55');
    expect(formatStoredUtc('2026-12-15 18:30:00')).toBe('16/12/2026 01:30');
  });
  it('F292: giờ đã ghi múi (ISO có Z hay +07:00) cũng đổi sang giờ Việt Nam, không hiện chuỗi thô', () => {
    expect(formatStoredUtc('2026-12-27T05:27:36.464Z')).toBe('27/12/2026 12:27');
    expect(formatStoredUtc('2026-12-27T12:27:36+07:00')).toBe('27/12/2026 12:27');
    expect(formatStoredUtc('2026-12-27T05:27:36')).toBe('27/12/2026 12:27');
  });
  it('chuỗi lạ giữ nguyên, ngày lịch đổi sang dd/mm/yyyy', () => {
    expect(formatStoredUtc('không rõ')).toBe('không rõ');
    expect(formatPlainDate('2026-12-22')).toBe('22/12/2026');
  });
});

describe('nhãn giá cộng thêm theo nấc', () => {
  it('ghi đúng cỡ nấc của file, dòng cũ không có cỡ nấc thì 0,5 kg như máy tính', () => {
    expect(perStepLabel(1)).toBe('mỗi 1 kg thêm');
    expect(perStepLabel(0.5)).toBe('mỗi 0,5 kg thêm');
    expect(perStepLabel(null)).toBe('mỗi 0,5 kg thêm');
  });
});
