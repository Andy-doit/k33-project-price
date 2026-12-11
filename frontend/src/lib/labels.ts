export function formatBatchStatus(status: string): string {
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
