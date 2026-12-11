import type { QuoteAssumption } from './models';
import { isInfoOnlyRule } from './rule-review';
import { checkFileLimits, type LimitRule, type Parcel } from './file-limits';

/**
 * Những gì file gốc có mà giá đang báo CHƯA tính tới. Người báo giá phải nhìn thấy,
 * nếu không khoản bị giữ hoặc đọc sót sẽ thành báo giá thấp hơn thực tế.
 */
export interface CoverageContext {
  heldRules: Array<{
    sourceSheetName: string | null;
    commodityNameVi: string | null;
    ruleCategory: string;
    surchargeAmount: number;
    tiersJson: string | null;
  }>;
  priceSheets: string[];
  unread: Array<{ kind?: string; sheetName: string; count: number; sample: Array<{ cellAddress: string }> }>;
  /** Sheet file không ghi hệ số DIM và chưa ai chọn hệ số */
  dimUnknownSheets: string[];
  /** Giới hạn cân/kiện, cân/bill ghi trong file */
  limitRules?: LimitRule[];
}

/** Hệ số nhỏ nhất được phép chọn: cho ra cân quy đổi lớn nhất */
const SMALLEST_DIM_DIVISOR = 4000;
const DEFAULT_DIM_DIVISOR = 5000;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function quoteCoverage(
  context: CoverageContext,
  sheetName: string,
  parcel: Parcel,
  /** Hệ số của dòng giá đang dùng; khác mức mặc định nghĩa là đọc được từ file */
  rateDivisor?: number,
): { assumptions: QuoteAssumption[]; blockReason: string | null } {
  const assumptions: QuoteAssumption[] = [];
  const sourceRef = `Sheet ${sheetName}`;

  // Sheet không chứa giá cước (bảng phụ phí, chính sách) áp chung cho mọi tuyến
  const held = context.heldRules.filter((rule) => {
    const sheet = rule.sourceSheetName;
    if (isInfoOnlyRule(rule)) return false;
    return !sheet || same(sheet, sheetName) || !context.priceSheets.some((price) => same(price, sheet));
  });
  if (held.length > 0) {
    // Chỉ nêu tên ngắn; câu dài trích nguyên từ file thì người báo giá xem ở bảng phụ phí
    const names = [...new Set(held.flatMap((rule) => (rule.commodityNameVi && rule.commodityNameVi.length <= 30 ? [rule.commodityNameVi] : [])))].slice(0, 3);
    assumptions.push({
      code: 'HELD_SURCHARGES_NOT_CHARGED',
      messageVi: `Còn ${held.length} phụ phí/quy tắc đang giữ, CHƯA cộng vào giá${names.length ? ` (ví dụ: ${names.join('; ')})` : ''}`,
      priceImpact: 'RAISES',
      sourceRef,
    });
  }

  // Như phụ phí giữ: số liệu chưa đọc ở sheet không chứa giá cước cũng áp cho mọi tuyến
  const unread = context.unread.filter(
    (u) => u.kind !== 'READBACK' && (same(u.sheetName, sheetName) || !context.priceSheets.some((price) => same(price, u.sheetName))),
  );
  for (const finding of unread) {
    const cells = finding.sample.slice(0, 4).map((c) => c.cellAddress).join(', ');
    assumptions.push({
      code: finding.kind === 'TEXT' ? 'UNREAD_FEE_TEXT' : 'UNREAD_FEE_CELLS',
      messageVi: `${same(finding.sheetName, sheetName) ? 'File' : `Sheet "${finding.sheetName}"`} còn ${finding.count} ${finding.kind === 'TEXT' ? 'câu có số tiền' : 'ô số'} (${cells}) chưa đưa vào giá. Mở file gốc kiểm tra trước khi gửi khách.`,
      priceImpact: 'RAISES',
      sourceRef: `Sheet ${finding.sheetName}`,
    });
  }

  const limits = checkFileLimits(
    (context.limitRules ?? []).filter((rule) => rule.sourceSheetName && same(rule.sourceSheetName, sheetName)),
    parcel,
    rateDivisor || DEFAULT_DIM_DIVISOR,
    sheetName,
  );
  assumptions.push(...limits.assumptions);

  let blockReason = limits.blockReason;
  const divisorRead = rateDivisor !== undefined && rateDivisor !== DEFAULT_DIM_DIVISOR;
  if (!divisorRead && context.dimUnknownSheets.some((sheet) => same(sheet, sheetName))) {
    const { lengthCm, widthCm, heightCm } = parcel;
    if (!lengthCm || !widthCm || !heightCm) {
      assumptions.push({
        code: 'DIM_NOT_CHECKED',
        messageVi: 'Chưa tính cân quy đổi và hệ số DIM của sheet này chưa được xác nhận. Hàng cồng kềnh có thể bị tính cao hơn.',
        priceImpact: 'RAISES',
        sourceRef,
      });
    } else if ((lengthCm * widthCm * heightCm * (parcel.packageCount || 1)) / SMALLEST_DIM_DIVISOR > parcel.weightKg) {
      blockReason = `Kiện cồng kềnh nhưng sheet "${sheetName}" chưa được xác nhận hệ số DIM. Chọn hệ số DIM ở danh sách việc rồi báo giá lại.`;
    }
  }
  return { assumptions, blockReason };
}
