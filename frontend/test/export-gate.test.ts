import { describe, expect, it } from 'vitest';
import { exportInputOf, missingForFinalPrice } from '@/lib/export-gate';

describe('ghi chú giá tạm tính', () => {
  it('thiếu địa chỉ hay kích thước thì còn là tạm tính', () => {
    expect(missingForFinalPrice(exportInputOf({ countryHint: 'Australia' }))).toEqual(['mã bưu chính', 'kích thước kiện']);
    expect(
      missingForFinalPrice(exportInputOf({ countryHint: 'AU', destinationZip: '3000', lengthCm: 1, widthCm: 1, heightCm: 1 })),
    ).toEqual([]);
  });
});
