import { analyzeMoneyText, parseVietnameseNumber } from './money-text';

function numbersIn(text: string): Set<number> {
  const { amounts, otherNumbers } = analyzeMoneyText(text);
  return new Set([...amounts.map((a) => a.value), ...otherNumbers.map(parseVietnameseNumber)].map((n) => Math.round(n)));
}

/**
 * Số tiền có trong tài liệu hướng dẫn mà không có trong sheet là số AI chép từ hướng dẫn:
 * bỏ số đó, giữ lại quy tắc để người nhập tự điền.
 */
export function dropAmountsFromGuidance<
  R extends { amount: number | null; condition_summary: string; name_vi: string },
>(rules: R[], guidance: string, sheetText: string): void {
  if (!guidance) return;
  const fromGuidance = numbersIn(guidance);
  const fromSheet = numbersIn(sheetText);
  for (const rule of rules) {
    if (!rule.amount) continue;
    const value = Math.round(rule.amount);
    if (fromGuidance.has(value) && !fromSheet.has(value)) {
      rule.amount = null;
      rule.condition_summary =
        `${rule.condition_summary || rule.name_vi} (bỏ số ${value.toLocaleString('vi-VN')}: chỉ có trong tài liệu hướng dẫn, không có trong file)`.trim();
    }
  }
}
