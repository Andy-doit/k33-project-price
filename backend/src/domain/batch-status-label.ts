/** Tên trạng thái bảng giá (và quy tắc phụ phí) bằng lời người dùng, để thông báo lỗi không lộ mã nội bộ (APPROVED, ACTIVE...). */
const LABELS: Record<string, string> = {
  ACTIVE: 'Đang áp dụng',
  APPROVED: 'Đã duyệt, chờ kích hoạt',
  SCHEDULED: 'Chờ hiệu lực',
  PENDING_REVIEW: 'Chờ duyệt',
  INGESTING: 'Nạp dở, cần đọc lại',
  AI_UNAVAILABLE: 'Chờ AI đọc lại',
  SUPERSEDED: 'Đã thay thế',
  REJECTED: 'Đã hủy',
  // Trạng thái của từng quy tắc phụ phí
  HOLD: 'Giữ lại',
  NEED_REVIEW: 'Cần kiểm',
};

export function batchStatusLabel(status: string | null | undefined): string {
  if (!status) return 'chưa rõ';
  return `"${LABELS[status] ?? status}"`;
}
