import { describe, expect, it } from 'vitest';
import { exportBlockReason, exportInputOf, missingForFinalPrice } from '@/lib/export-gate';

describe('cửa xuất báo giá', () => {
  it('chặn phiếu nháp và phiếu đang khóa', () => {
    expect(exportBlockReason({ is_preview: true, is_quotable: true })).toMatch(/chưa duyệt/);
    expect(exportBlockReason({ is_quotable: false })).toMatch(/khóa/);
    expect(exportBlockReason({ is_quotable: true })).toBeNull();
  });

  it('chặn gửi khách khi chưa kiểm được vùng xa, ở cả bảng so sánh lẫn bản lưu', () => {
    const line = (status: string) => ({ is_quotable: true, breakdown: [{ code: 'SURCHARGE_REMOTE_CHECK', status }] });
    expect(exportBlockReason(line('UNKNOWN'))).toMatch(/vùng xa/);
    expect(exportBlockReason(line('INCLUDED'))).toBeNull();
    expect(exportBlockReason({ is_quotable: true, assumptions: [{ code: 'REMOTE_AREA_UNCHECKED' }] })).toMatch(/vùng xa/);
  });

  it('thiếu địa chỉ hay kích thước thì còn là tạm tính', () => {
    expect(missingForFinalPrice(exportInputOf({ countryHint: 'Australia' }))).toEqual(['mã bưu chính', 'kích thước kiện']);
    expect(
      missingForFinalPrice(exportInputOf({ countryHint: 'AU', destinationZip: '3000', lengthCm: 1, widthCm: 1, heightCm: 1 })),
    ).toEqual([]);
  });
});

describe('cửa xuất báo giá: cảnh báo mới', () => {
  it('chặn khi cân nặng đúng mốc giữa hai mức giá hoặc còn khoản chưa gồm chưa tính', () => {
    expect(exportBlockReason({ is_quotable: true, assumptions: [{ code: 'WEIGHT_BOUNDARY_AMBIGUOUS' }] })).toMatch(/mốc/);
    expect(exportBlockReason({ is_quotable: true, assumptions: [{ code: 'MANDATORY_FEE_NOT_CHARGED' }] })).toMatch(/chưa gồm/);
  });
});

describe('phí biến động chưa cộng', () => {
  it('chặn gửi khách ở cả bảng so sánh và bản lưu', () => {
    expect(exportBlockReason({ is_quotable: true, assumptions: [{ code: 'FLUCTUATION_FEE_NOT_INCLUDED' }] })).toMatch(/biến động/);
    expect(exportBlockReason({ is_quotable: true, breakdown: [{ code: 'FLUCTUATION_FEE', status: 'UNKNOWN' }] })).toMatch(/biến động/);
    expect(exportBlockReason({ is_quotable: true, assumptions: [{ code: 'TRUCKING_FEE_NOT_INCLUDED' }] })).toMatch(/giao nhận/);
  });
});
