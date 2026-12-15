/**
 * Mức VAT giảm 8% (Nghị quyết 204/2025/QH15, Nghị định 174/2025/NĐ-CP) chỉ áp dụng tới hết 31/12/2026.
 * Hàng gửi sau ngày đó mà sheet vẫn ghi 8% thì không tự đổi sang 10%: khóa để Ops xác nhận mức mới
 * (nhà nước có thể gia hạn). Có văn bản gia hạn thì sửa ngày ở đây.
 */
export const REDUCED_VAT_RATE = 8;
export const REDUCED_VAT_UNTIL = '2026-12-31';

export function reducedVatExpired(ratePercent: number | null | undefined, shipDate: string | null | undefined): boolean {
  if (ratePercent !== REDUCED_VAT_RATE || !shipDate) return false;
  return shipDate.slice(0, 10) > REDUCED_VAT_UNTIL;
}

export const REDUCED_VAT_EXPIRED_REASON =
  'VAT 8% là mức giảm tạm thời, chỉ áp dụng tới 31/12/2026. Hàng gửi từ 01/01/2027 cần Ops xác nhận lại mức VAT trước khi báo giá.';
