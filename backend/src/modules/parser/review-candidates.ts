/**
 * Danh sách người phải duyệt do code lập, không phụ thuộc AI: mỗi câu có số tiền
 * chưa thành quy tắc là một mục gắn đúng ô. Cùng file luôn ra cùng danh sách.
 */
import { analyzeMoneyText } from './money-text';
import { resolveMentionCurrency } from './strategies/excel/money-detect';
import type { ExtractedSurchargeRule } from './strategies/excel-parser.strategy';
import type { UnreadSheet } from './unread-cells';

export function moneyLineRules(
  unreadCells: UnreadSheet[],
  partnerId: string,
): { rules: ExtractedSurchargeRule[]; remaining: UnreadSheet[] } {
  const rules: ExtractedSurchargeRule[] = [];
  const remaining: UnreadSheet[] = [];
  for (const sheet of unreadCells) {
    if (sheet.kind !== 'TEXT') {
      remaining.push(sheet);
      continue;
    }
    sheet.sample.forEach((cell, index) => {
      const money = analyzeMoneyText(cell.value).amounts.filter((m) => m.hasExplicitUnit);
      const first = money[0];
      const several = new Set(money.map((m) => m.value)).size > 1;
      const slug = sheet.sheetName.replace(/[^A-Za-z0-9]/g, '_').toUpperCase().slice(0, 12);
      rules.push({
        partnerId,
        ruleCategory: 'CONDITION_NOTE',
        chargeScope: 'SHIPMENT_CONDITIONAL',
        targetRegion: 'MULTI_ZONE',
        commodityCode: `LINE_${slug}_${cell.cellAddress}_${index}`.slice(0, 36),
        // Tên lấy từ chính câu trong file để người duyệt đọc được, không phải mã nội bộ
        commodityNameVi: cell.value.replace(/^[^\p{L}\d]+/u, '').slice(0, 60),
        ruleStatusOverride: 'NEED_REVIEW',
        surchargeAmount: first?.value ?? 0,
        surchargeUnit: /\/\s*kg\b/i.test(cell.value) ? 'PER_KG' : 'PER_SHIPMENT',
        // Cùng cách hiểu ký hiệu tiền với các phụ phí khác ("$" là USD, "A$" là AUD): mã "$" thô không quy đổi được,
        // lại sinh câu hỏi tỷ giá "$" không trả lời được
        currency: first?.currency ? resolveMentionCurrency(first, money, cell.value) : 'VND',
        sourceSheetName: sheet.sheetName,
        sourceRowIndex: Number(cell.cellAddress.match(/\d+/)?.[0] ?? 0),
        notes: `Ô ${cell.cellAddress}: ${cell.value}${several ? ' ⚠ Câu có nhiều số tiền, mở file kiểm tra.' : ''}`,
      });
    });
    // Phần vượt quá số câu giữ làm mẫu vẫn phải được báo, không để biến mất
    const rest = sheet.count - sheet.sample.length;
    if (rest > 0) remaining.push({ ...sheet, count: rest, sample: [] });
  }
  return { rules, remaining };
}
