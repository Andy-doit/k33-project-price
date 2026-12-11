/**
 * Cửa xuất báo giá cho khách. Nội bộ xem được mọi giá; gửi khách thì phiếu nháp hoặc
 * đang khóa không được in, thiếu địa chỉ hoặc kích thước thì phải ghi là giá tạm tính.
 */
export interface ExportInput {
  country?: string;
  destinationZip?: string;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
}

export function missingForFinalPrice(input: ExportInput): string[] {
  return [
    !input.country?.trim() && 'nước nhận',
    !input.destinationZip?.trim() && 'mã bưu chính',
    !(input.lengthCm && input.widthCm && input.heightCm) && 'kích thước kiện',
  ].filter((v): v is string => Boolean(v));
}

export function exportBlockReason(quote: { is_preview?: boolean; is_quotable: boolean }): string | null {
  if (quote.is_preview) return 'Bảng giá chưa duyệt nên chưa gửi khách được.';
  if (!quote.is_quotable) return 'Giá đang bị khóa nên chưa gửi khách được.';
  return null;
}

export const estimateNote = (missing: string[]) =>
  `GIÁ TẠM TÍNH: có thể thay đổi sau khi có ${missing.join(', ')}.`;

/** Đọc lại thông tin đã nhập từ bản lưu báo giá. */
export function exportInputOf(payload: Record<string, unknown> | undefined): ExportInput {
  const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
  const size = (v: unknown) => (typeof v === 'number' ? v : undefined);
  return {
    country: text(payload?.countryHint),
    destinationZip: text(payload?.destinationZip),
    lengthCm: size(payload?.lengthCm),
    widthCm: size(payload?.widthCm),
    heightCm: size(payload?.heightCm),
  };
}
