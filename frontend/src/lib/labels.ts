type BatchDates = { effective_from?: string | null; effective_to?: string | null };

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * Trạng thái bảng giá. Bảng ACTIVE nhưng đã qua ngày hết hạn (hoặc chưa tới ngày hiệu lực) thì
 * hệ thống không dùng để báo giá, nên không được ghi "Đang áp dụng". So ngày theo UTC như server.
 */
export function formatBatchStatus(status: string, dates?: BatchDates, today = new Date().toISOString().slice(0, 10)): string {
  if (status === 'ACTIVE' && dates?.effective_to && dates.effective_to.slice(0, 10) < today) {
    return `Hết hạn từ ${ddmm(dates.effective_to.slice(0, 10))}, không dùng báo giá`;
  }
  if (status === 'ACTIVE' && dates?.effective_from && dates.effective_from.slice(0, 10) > today) {
    return `Chờ hiệu lực từ ${ddmm(dates.effective_from.slice(0, 10))}`;
  }
  switch (status) {
    case 'ACTIVE':
      return 'Đang áp dụng (P0)';
    case 'APPROVED':
      return 'Đã duyệt (Chờ kích hoạt)';
    case 'SCHEDULED':
      return 'Chờ hiệu lực';
    case 'PENDING_REVIEW':
      return 'Chờ duyệt';
    case 'INGESTING':
      return 'Nạp dở, cần đọc lại';
    case 'AI_UNAVAILABLE':
      return 'Chờ AI đọc lại';
    case 'SUPERSEDED':
      return 'Đã thay thế';
    case 'REJECTED':
      return 'Đã hủy';
    default:
      return status;
  }
}

export function formatVatStatus(status?: string | null): string {
  switch (status) {
    case 'INCLUDED':
      return 'Đã gồm VAT';
    case 'EXCL':
      return 'Chưa gồm VAT';
    case 'UNKNOWN':
      return 'Chưa rõ VAT';
    default:
      return 'Chưa rõ VAT';
  }
}

export function formatIngestionMode(mode?: string): string {
  switch (mode) {
    case 'HYBRID_EXCEL_AI':
      return 'AI Hybrid (Code số chuẩn + AI rà sheet & ghi chú)';
    case 'AI_VISION':
      return 'AI Vision OCR';
    case 'RULE_ONLY_NO_AI':
      return 'Hệ thống tự bóc (Quy tắc · Không AI)';
    case 'AI_UNAVAILABLE':
      return 'Thiếu AI / Lỗi AI';
    default:
      return 'Quy tắc chuẩn';
  }
}

export function formatFuelStatus(status: string): string {
  switch (status) {
    case 'INCLUDED':
      return 'Đã gồm PPXD';
    case 'EXCL':
      return 'Chưa gồm PPXD';
    case 'UNKNOWN':
      return 'Chưa rõ PPXD';
    default:
      return status;
  }
}

export function formatRuleStatus(status: string): string {
  switch (status) {
    case 'VALID':
      return 'Đạt';
    case 'WARNING':
      return 'Cần kiểm tra';
    case 'ERROR':
      return 'Lỗi';
    default:
      return status;
  }
}

export function formatRegionName(region: string): string {
  switch (region) {
    case 'ALL':
      return 'Tất cả tuyến';
    case 'MULTI_ZONE':
      return 'Đa vùng (Zone)';
    case 'CANADA':
      return 'Canada';
    case 'USA':
      return 'Mỹ (USA)';
    case 'AU':
      return 'Úc (AU)';
    case 'UK':
      return 'Anh (UK)';
    case 'EU':
      return 'Châu Âu (EU)';
    case 'NZ':
      return 'New Zealand';
    default:
      return region;
  }
}
