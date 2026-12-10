export const RULE_STATUS_LABEL: Record<string, string> = {
  NEED_REVIEW: 'Cần kiểm',
  PENDING_REVIEW: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  HOLD: 'Giữ lại',
  ACTIVE: 'Đang áp dụng',
  SUPERSEDED: 'Đã thay thế',
};

export const RULE_CATEGORY_LABEL: Record<string, string> = {
  MANDATORY_FEE: 'Phụ phí bắt buộc',
  COMMODITY: 'Phụ thu mặt hàng',
  CONDITION_NOTE: 'Điều khoản',
  UNSUPPORTED_RULE: 'Chưa tự tính',
  IMPORT_SURCHARGE: 'Phụ phí nhập',
  EXEMPTION: 'Miễn trừ',
  LIMIT: 'Giới hạn',
  REMOTE_ZIPCODE: 'Vùng xa',
};

export const PAGE_LIMIT = 50;
