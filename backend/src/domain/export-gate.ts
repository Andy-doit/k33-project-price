/**
 * Cửa xuất báo giá cho khách, quyết định ở máy chủ. Nội bộ xem được mọi giá; khi trả về lý do
 * ở đây thì máy chủ không dựng nội dung gửi khách (tin nhắn copy, phiếu in).
 */
export interface ExportableQuote {
  is_preview?: boolean;
  is_quotable: boolean;
  /** Bản lưu: dòng kiểm tra còn UNKNOWN. */
  breakdown?: Array<{ code?: string; status?: string }>;
  assumptions?: Array<{ code: string }>;
}

export function exportBlockReason(quote: ExportableQuote): string | null {
  if (quote.is_preview) return 'Bảng giá chưa duyệt nên chưa gửi khách được.';
  if (!quote.is_quotable) return 'Giá đang bị khóa nên chưa gửi khách được.';
  const warned = (code: string) => quote.assumptions?.some((a) => a.code === code) ?? false;
  const unknownLine = (code: string) => quote.breakdown?.some((b) => b.code === code && b.status === 'UNKNOWN') ?? false;

  if (warned('REMOTE_AREA_UNCHECKED') || unknownLine('SURCHARGE_REMOTE_CHECK')) {
    return 'Chưa kiểm được phụ phí vùng xa nên chưa gửi khách được.';
  }
  if (warned('REMOTE_ZIP_PROVISIONAL')) {
    return 'ZIP có nhiều mức phí vùng xa, đang tính giá tạm theo mức cao hơn nên chưa gửi khách được.';
  }
  if (warned('PARALLEL_PRICE_TABLES')) {
    return 'Dịch vụ này đang có nhiều bảng giá dùng song song nên chưa biết lấy giá nào, chưa gửi khách được.';
  }
  if (warned('WEIGHT_BOUNDARY_AMBIGUOUS')) {
    return 'Cân nặng đúng mốc giữa hai mức giá mà file không nói thuộc mức nào nên chưa gửi khách được.';
  }
  if (warned('MANDATORY_FEE_NOT_CHARGED')) {
    return 'File ghi khoản phí chưa gồm trong giá mà hệ thống chưa tính được nên chưa gửi khách được.';
  }
  if (warned('FLUCTUATION_FEE_NOT_INCLUDED') || unknownLine('FLUCTUATION_FEE')) {
    return 'Giá chưa cộng phụ phí biến động/cao điểm nên chưa gửi khách được.';
  }
  if (warned('TRUCKING_FEE_NOT_INCLUDED') || unknownLine('TRUCKING_FEE')) {
    return 'Giá chưa cộng phí trucking, giao nhận nội địa nên chưa gửi khách được.';
  }
  return null;
}
