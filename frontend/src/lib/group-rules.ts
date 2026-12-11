import type { BatchSummaryResponse } from '@/types/pricing';

type PolicyRule = BatchSummaryResponse['mandatory_surcharges'][number];

/** Câu gốc bỏ địa chỉ ô, để cùng một câu ở nhiều sheet được nhận là giống nhau. */
export const sourceText = (rule: PolicyRule) =>
  (rule.notes || '').replace(/^Ô [A-Z]+\d+:\s*/, '').replace(/ ?\[[A-Z_]+\]/g, '').trim();

/**
 * Gộp các khoản giống hệt nhau (tên, số tiền, đơn vị, tiền tệ, bậc, câu gốc).
 * Khác bất kỳ điểm nào thì để riêng, vì người duyệt chỉ đọc một lần cho cả nhóm.
 */
export function groupIdenticalRules(rules: PolicyRule[]): PolicyRule[][] {
  const groups = new Map<string, PolicyRule[]>();
  for (const rule of rules) {
    const key = JSON.stringify([
      rule.rule_category,
      rule.commodity_name_vi || rule.commodity_code,
      rule.surcharge_amount,
      rule.surcharge_unit,
      rule.currency,
      rule.tiers_json,
      sourceText(rule),
    ]);
    const group = groups.get(key);
    if (group) group.push(rule);
    else groups.set(key, [rule]);
  }
  return Array.from(groups.values());
}

/** Có bậc giá thật; tiersJson còn chứa ghi chú khác như dịch vụ được miễn. */
export const hasTiers = (json?: string | null) => /Tiers"|extraPerPiece|rangeMax/.test(json || '');

/** "LOG_AU dòng 131 · LOG_US dòng 104" */
export const placesOf = (rules: PolicyRule[]) =>
  rules
    .map((r) => `${r.source_sheet_name || 'không rõ'}${r.source_row_index ? ` dòng ${r.source_row_index}` : ''}`)
    .join(' · ');
