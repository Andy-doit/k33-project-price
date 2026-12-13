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

interface ExportableQuote {
  is_preview?: boolean;
  is_quotable: boolean;
  /** Bản lưu: dòng kiểm tra vùng xa còn UNKNOWN. Bảng so sánh: giả định REMOTE_AREA_UNCHECKED. */
  breakdown?: Array<{ code?: string; status?: string }>;
  assumptions?: Array<{ code: string }>;
}

export function exportBlockReason(quote: ExportableQuote): string | null {
  if (quote.is_preview) return 'Bảng giá chưa duyệt nên chưa gửi khách được.';
  if (!quote.is_quotable) return 'Giá đang bị khóa nên chưa gửi khách được.';
  const remoteUnchecked =
    quote.assumptions?.some((a) => a.code === 'REMOTE_AREA_UNCHECKED') ||
    quote.breakdown?.some((b) => b.code === 'SURCHARGE_REMOTE_CHECK' && b.status === 'UNKNOWN');
  if (remoteUnchecked) return 'Chưa kiểm được phụ phí vùng xa nên chưa gửi khách được.';
  if (quote.assumptions?.some((a) => a.code === 'WEIGHT_BOUNDARY_AMBIGUOUS')) {
    return 'Cân nặng đúng mốc giữa hai mức giá mà file không nói thuộc mức nào nên chưa gửi khách được.';
  }
  if (quote.assumptions?.some((a) => a.code === 'MANDATORY_FEE_NOT_CHARGED')) {
    return 'File ghi khoản phí chưa gồm trong giá mà hệ thống chưa tính được nên chưa gửi khách được.';
  }
  const fluctuationMissing =
    quote.assumptions?.some((a) => a.code === 'FLUCTUATION_FEE_NOT_INCLUDED') ||
    quote.breakdown?.some((b) => b.code === 'FLUCTUATION_FEE' && b.status === 'UNKNOWN');
  if (fluctuationMissing) return 'Giá chưa cộng phụ phí biến động/cao điểm nên chưa gửi khách được.';
  const truckingMissing =
    quote.assumptions?.some((a) => a.code === 'TRUCKING_FEE_NOT_INCLUDED') ||
    quote.breakdown?.some((b) => b.code === 'TRUCKING_FEE' && b.status === 'UNKNOWN');
  if (truckingMissing) return 'Giá chưa cộng phí trucking, giao nhận nội địa nên chưa gửi khách được.';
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
