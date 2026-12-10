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
