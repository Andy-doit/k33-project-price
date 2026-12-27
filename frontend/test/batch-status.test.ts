import { describe, expect, it } from 'vitest';
import { formatBatchStatus } from '@/lib/labels';
import { publicOptionTitle } from '@/lib/public-quote';

describe('nhãn trạng thái bảng giá', () => {
  const today = '2026-12-15';
  it('bảng đã hết hạn không được ghi "Đang áp dụng"', () => {
    expect(formatBatchStatus('ACTIVE', { effective_to: '2026-12-14' }, today)).toBe('Hết hạn từ 14/12/2026, không dùng báo giá');
    expect(formatBatchStatus('ACTIVE', { effective_from: '2026-12-20' }, today)).toBe('Chờ hiệu lực từ 20/12/2026');
    expect(formatBatchStatus('ACTIVE', { effective_from: '2026-12-01', effective_to: '2026-12-15' }, today)).toBe('Đang áp dụng');
    expect(formatBatchStatus('ACTIVE')).toBe('Đang áp dụng');
  });
});

describe('tên phương án cho khách', () => {
  it('ghi hình thức giao, không in chữ trong file đại lý', () => {
    expect(publicOptionTitle(['KHO - KHO (VND/KG)', 'THAILAND - TRUCK'])).toBe('Chuyển phát quốc tế · Kho đến kho');
    expect(publicOptionTitle(['BANGKOK (GIAO TẬN NƠI)'])).toBe('Chuyển phát quốc tế · Giao tận nơi');
    expect(publicOptionTitle(['DHL EXPRESS', 'TẠP HÓA'])).toBe('DHL');
    expect(publicOptionTitle(['MỸ PHẨM', 'MALAYSIA - AIR'])).toBe('Chuyển phát quốc tế · Mỹ phẩm');
    expect(publicOptionTitle(['TẠP HÓA-THỰC PHẨM'])).toBe('Chuyển phát quốc tế · Tạp hóa, Thực phẩm');
    expect(publicOptionTitle(['HÀNG CÓ PIN'])).toBe('Chuyển phát quốc tế · Hàng có pin');
    expect(publicOptionTitle(['SPINNING'])).toBe('Chuyển phát quốc tế');
  });
});

describe('Kiểm duyệt (chi tiết): "Đọc bởi" cùng cách gọi với Trợ lý bảng giá', () => {
  it('không còn chữ kỹ thuật (Hybrid, OCR, Code số chuẩn)', async () => {
    const { formatIngestionMode } = await import('@/lib/labels');
    expect(formatIngestionMode('HYBRID_EXCEL_AI')).toBe('hệ thống + AI (giá do hệ thống đọc, AI rà ghi chú)');
    expect(formatIngestionMode('AI_VISION')).toBe('AI (file ảnh/PDF)');
    expect(formatIngestionMode('RULE_ONLY_NO_AI')).toBe('hệ thống (quy tắc, không dùng AI)');
    expect(formatIngestionMode(undefined)).toBe('hệ thống');
  });
});
