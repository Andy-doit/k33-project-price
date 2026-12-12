/**
 * Khoản phụ phí chưa có người nào chốt (Duyệt hoặc HOLD).
 * Hệ thống không được tự duyệt thay: chỉ dòng thuần thông tin (bản đồ ZIP, ghi chú không có tiền)
 * mới được kích hoạt mà không cần người xem, và khi đó cũng không ghi tên người duyệt.
 */
const INFO_ONLY_CATEGORIES = ['ZIP_ZONE_MAP', 'CONDITION_NOTE'];

export function isInfoOnlyRule(rule: { ruleCategory: string; surchargeAmount: number; tiersJson?: string | null }): boolean {
  return INFO_ONLY_CATEGORIES.includes(rule.ruleCategory) && rule.surchargeAmount === 0 && !rule.tiersJson;
}

export function isUnreviewedRule(rule: {
  ruleStatus: string;
  verifiedBy: string | null;
  ruleCategory: string;
  surchargeAmount: number;
  tiersJson?: string | null;
}): boolean {
  if (rule.ruleStatus === 'NEED_REVIEW') return true;
  if (rule.ruleStatus === 'HOLD' || isInfoOnlyRule(rule)) return false;
  if (rule.ruleStatus === 'PENDING_REVIEW') return true;
  return (rule.ruleStatus === 'APPROVED' || rule.ruleStatus === 'ACTIVE') && !rule.verifiedBy;
}

const NOT_INFO_ONLY = {
  NOT: { ruleCategory: { in: INFO_ONLY_CATEGORIES }, surchargeAmount: 0, tiersJson: null },
};

/** Cùng điều kiện với isUnreviewedRule, dạng lọc Prisma */
export const UNREVIEWED_RULE_FILTERS = [
  { ruleStatus: 'NEED_REVIEW' },
  { ruleStatus: 'PENDING_REVIEW', ...NOT_INFO_ONLY },
  { ruleStatus: { in: ['APPROVED', 'ACTIVE'] }, verifiedBy: null, ...NOT_INFO_ONLY },
];

/**
 * Khoản "duyệt khi cần": không tự cộng vào mọi báo giá (chỉ khi chọn đúng loại hàng, hoặc chỉ để nhắc),
 * nên không chặn chốt duyệt. Chưa duyệt thì vẫn KHÔNG được dùng tiền của nó để báo giá.
 */
const OPTIONAL_CATEGORIES = ['COMMODITY', 'IMPORT_SURCHARGE', 'CONDITION_NOTE', 'EXEMPTION', 'LIMIT'];

export function isOptionalRule(rule: { ruleCategory: string; chargeScope: string }): boolean {
  if (rule.ruleCategory === 'UNSUPPORTED_RULE') return rule.chargeScope !== 'MANDATORY_BASELINE';
  return OPTIONAL_CATEGORIES.includes(rule.ruleCategory);
}

/** Khoản chưa ai chốt VÀ phải chốt xong mới duyệt được bảng */
export function blocksApproval(rule: Parameters<typeof isUnreviewedRule>[0] & { chargeScope: string }): boolean {
  return isUnreviewedRule(rule) && !isOptionalRule(rule);
}

export const OPTIONAL_RULE_FILTERS = [
  { ruleCategory: { in: OPTIONAL_CATEGORIES } },
  { ruleCategory: 'UNSUPPORTED_RULE', chargeScope: { not: 'MANDATORY_BASELINE' } },
];

/** Dòng thuần thông tin: được kích hoạt cùng bảng mà không cần người xem */
export const INFO_ONLY_FILTER = { ruleCategory: { in: INFO_ONLY_CATEGORIES }, surchargeAmount: 0, tiersJson: null };

/**
 * Ghi chú nói rõ là tùy chọn, hoặc chỉ là yêu cầu đóng pallet cho kiện quá khổ: không phải phí bắt buộc
 * của mọi lô, nên không được khoá báo giá cả sheet. Có "chưa bao gồm" thì còn phí chưa tính, giữ nguyên.
 */
export function isConditionalNote(text: string): boolean {
  const t = text.normalize('NFC');
  if (/chưa\s*bao\s*gồm/i.test(t)) return false;
  return (
    /không\s*bắt\s*buộc/i.test(t) ||
    (/đóng\s*(?:chân\s*)?pallet/i.test(t) && /(?:vượt|trên)\s*(?:trên\s*)?\d+\s*(?:kg|cm|m)/i.test(t))
  );
}
