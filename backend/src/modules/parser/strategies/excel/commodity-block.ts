import { ExtractedSurchargeRule } from './types';
import { analyzeMoneyText } from '../../money-text';
import { detectRegion } from './cells';
import { detectSurchargeCurrency, reviewIfUncertain, resolveMentionCurrency, FEE_RANGE } from './money-detect';

const HEADING = /^[^\p{L}]*phụ\s*thu\s*(?:chi\s*)?(?:hq|hải\s*quan|an\s*ninh)\s*:?\s*$/iu;
const MIN_ENTRIES = 3;

/** Đơn vị đứng sau số tiền; "/tượng", "/tranh" là theo món, "/kiện" nhân số kiện. */
function unitOf(text: string): 'PER_KG' | 'PER_ITEM' | 'PER_PACKAGE' | 'PER_SHIPMENT' {
  const unit = text.toLowerCase().match(/\/\s*(?:1\s*)?(\p{L}+)/u)?.[1];
  if (!unit || ['bill', 'lô', 'lo', 'đơn', 'shipment'].includes(unit)) return 'PER_SHIPMENT';
  if (unit === 'kiện' || unit === 'kien') return 'PER_PACKAGE';
  return unit === 'kg' ? 'PER_KG' : 'PER_ITEM';
}

/**
 * Khối phụ thu theo mặt hàng nằm dưới bảng giá: tiêu đề "Phụ thu chi HQ:", mỗi dòng là
 * tên hàng ở cột tiêu đề và mức phí ở một cột bên phải. Mọi dòng đều chờ người kiểm;
 * dòng không ghi số ("Check case") được giữ ở trạng thái HOLD, không bỏ.
 */
export function extractCommodityBlock(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  sName: string,
  partnerId: string,
): ExtractedSurchargeRule[] {
  const rowNums = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const clean = (value: string | undefined) => (value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const slug = sName.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toUpperCase().slice(0, 20);
  const rules: ExtractedSurchargeRule[] = [];
  const exemptServices = rowNums
    .flatMap((row) => Object.values(grid[row]).map((c) => clean(c.val)))
    .flatMap((v) => v.match(/(\p{Lu}+_\p{Lu}+\d+)\s+không\s+phụ\s*thu\s+thêm\s+phí\s+HQ/u)?.[1] ?? []);

  for (const headerRow of rowNums) {
    const heading = Object.entries(grid[headerRow]).find(([, c]) => HEADING.test(clean(c.val)));
    if (!heading) continue;
    const nameCol = Number(heading[0]);
    const block: ExtractedSurchargeRule[] = [];
    let gap = 0;

    for (let row = headerRow + 1; gap < 2; row += 1) {
      const cells = grid[row] || {};
      const name = clean(cells[nameCol]?.val);
      const feeCol = Object.keys(cells).map(Number).sort((a, b) => a - b)
        .find((col) => col > nameCol && clean(cells[col].val));
      // Đoạn lưu ý hoặc khối phụ thu kế tiếp: khối này đã hết
      if (/^(\*|👉)/u.test(name)) break;
      if (!name) {
        gap += 1;
        continue;
      }
      gap = 0;
      const feeText = feeCol === undefined ? '' : clean(cells[feeCol].val);
      const money = analyzeMoneyText(feeText).amounts;
      const base = {
        partnerId,
        ruleCategory: 'COMMODITY' as const,
        chargeScope: 'SHIPMENT_CONDITIONAL' as const,
        targetRegion: detectRegion(sName.toUpperCase(), ''),
        commodityCode: `HQ_${slug}_${row}`,
        commodityNameVi: name.slice(0, 80),
        ...(exemptServices.length > 0 ? { tiersJson: JSON.stringify({ exemptServices }) } : {}),
        sourceSheetName: sName,
        sourceRowIndex: row,
        notes: (feeCol === undefined
          ? `Ô ${cells[nameCol].ref}: không ghi mức phí`
          : `Ô ${cells[feeCol].ref}: ${feeText}`
        ).slice(0, 1500),
      };
      if (money.length === 0) {
        block.push({ ...base, surchargeAmount: 0, surchargeUnit: 'MANUAL_CHECK_CASE', currency: 'VND', ruleStatusOverride: 'HOLD' });
        continue;
      }
      // Khoảng giá hoặc nhiều mức (an ninh + hải quan): không tự chọn số, giữ để báo giá thủ công
      if (FEE_RANGE.test(feeText) || money.some((m) => m.value !== money[0].value)) {
        block.push({ ...base, surchargeAmount: 0, surchargeUnit: 'MANUAL_CHECK_CASE', currency: 'VND', ruleStatusOverride: 'HOLD' });
        continue;
      }
      const rule: ExtractedSurchargeRule = {
        ...base,
        surchargeAmount: money[0].value,
        surchargeUnit: unitOf(feeText),
        currency: money[0].currency ? resolveMentionCurrency(money[0], money, feeText) : detectSurchargeCurrency(feeText),
        ruleStatusOverride: 'NEED_REVIEW',
      };
      block.push(reviewIfUncertain(rule, feeText));
    }
    if (block.length >= MIN_ENTRIES) rules.push(...block);
  }
  return rules;
}
