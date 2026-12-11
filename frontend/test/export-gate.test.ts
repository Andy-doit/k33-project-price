import { describe, expect, it } from 'vitest';
import { exportBlockReason, exportInputOf, missingForFinalPrice } from '@/lib/export-gate';

describe('cửa xuất báo giá', () => {
  it('chặn phiếu nháp và phiếu đang khóa', () => {
    expect(exportBlockReason({ is_preview: true, is_quotable: true })).toMatch(/chưa duyệt/);
    expect(exportBlockReason({ is_quotable: false })).toMatch(/khóa/);
    expect(exportBlockReason({ is_quotable: true })).toBeNull();
  });

  it('thiếu địa chỉ hay kích thước thì còn là tạm tính', () => {
    expect(missingForFinalPrice(exportInputOf({ countryHint: 'Australia' }))).toEqual(['mã bưu chính', 'kích thước kiện']);
    expect(
      missingForFinalPrice(exportInputOf({ countryHint: 'AU', destinationZip: '3000', lengthCm: 1, widthCm: 1, heightCm: 1 })),
    ).toEqual([]);
  });
});
