type ReviewState = { rule_status: string; blocks_approval?: boolean };

/** Chưa ai chốt và phải chốt xong mới duyệt được bảng */
export const isRequiredRule = (rule: ReviewState) =>
  rule.rule_status === 'NEED_REVIEW' && rule.blocks_approval !== false;

/** Chưa ai chốt nhưng không chặn duyệt; chưa duyệt thì không dùng tiền để báo giá */
export const isOnDemandRule = (rule: ReviewState) =>
  rule.rule_status === 'NEED_REVIEW' && rule.blocks_approval === false;
