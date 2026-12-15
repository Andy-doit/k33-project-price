/**
 * Ghi chú "giá tạm tính" trên phiếu. Việc chặn gửi khách do máy chủ quyết định
 * (backend/src/domain/export-gate.ts), giao diện chỉ hiển thị lý do máy chủ trả về.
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
