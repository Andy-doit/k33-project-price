import type { QuoteAssumption } from './models';
import { isInfoOnlyRule } from './rule-review';
import { countryFeeNote } from './country-fees';
import { checkFileLimits, type LimitRule, type Parcel } from './file-limits';

/**
 * Những gì file gốc có mà giá đang báo CHƯA tính tới. Người báo giá phải nhìn thấy,
 * nếu không khoản bị giữ hoặc đọc sót sẽ thành báo giá thấp hơn thực tế.
 */
/** Tên lưu ý mà bộ đọc đặt cho sheet có phí biến động nằm ngoài giá. */
export const FLUCTUATION_RULE_NAME = 'Phụ phí biến động/cao điểm chưa cộng vào giá';
export const TRUCKING_RULE_NAME = 'Phí giao, nhận nội địa chưa cộng vào giá';

/** Khoản file để ngoài giá: cảnh báo trên báo giá và khóa gửi khách. */
export const EXCLUDED_FEES = [
  {
    ruleName: FLUCTUATION_RULE_NAME,
    code: 'FLUCTUATION_FEE_NOT_INCLUDED',
    lineCode: 'FLUCTUATION_FEE',
    label: 'Phụ phí biến động, cao điểm',
    message: 'Giá CHƯA gồm phụ phí biến động/cao điểm/môi trường mà file để ngoài. Xem ghi chú của file rồi cộng trước khi báo khách.',
  },
  {
    ruleName: TRUCKING_RULE_NAME,
    code: 'TRUCKING_FEE_NOT_INCLUDED',
    lineCode: 'TRUCKING_FEE',
    label: 'Phí giao, nhận hàng nội địa',
    message: 'Giá CHƯA gồm phí trucking hoặc phí giao, lấy hàng nội địa. Hỏi nhà cung cấp mức phí trước khi báo khách.',
  },
] as const;

export interface CoverageContext {
  heldRules: Array<{
    sourceSheetName: string | null;
    commodityNameVi: string | null;
    ruleCategory: string;
    surchargeAmount: number;
    tiersJson: string | null;
  }>;
  /** Danh sách mã ZIP vùng xa đang giữ, đếm theo sheet (một danh sách có thể có hàng chục nghìn mã) */
  heldRemoteLists?: Array<{ sheet: string | null; region: string | null; count: number }>;
  priceSheets: string[];
  unread: Array<{ kind?: string; region?: string; sheetName: string; count: number; sample: Array<{ cellAddress: string }> }>;
  /** Sheet file không ghi hệ số DIM và chưa ai chọn hệ số */
  dimUnknownSheets: string[];
  /** Giới hạn cân/kiện, cân/bill ghi trong file */
  limitRules?: Array<LimitRule & { commodityNameVi?: string | null; tiersJson?: string | null; serviceCode?: string | null }>;
  /** Sheet mới chưa chốt quy tắc tính giá: khóa báo giá riêng sheet đó */
  ruleLockedSheets?: string[];
  /**
   * Câu AI hỏi mà người duyệt chọn "khóa báo giá tới khi chốt": sheet (null = cả bảng) và câu hỏi.
   * Trả lời lại câu đó bằng lựa chọn khác thì mở.
   */
  answerHolds?: Array<{ sheet: string | null; question: string }>;
}

/** Hệ số nhỏ nhất được phép chọn: cho ra cân quy đổi lớn nhất */
const SMALLEST_DIM_DIVISOR = 4000;
const DEFAULT_DIM_DIVISOR = 5000;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const isOtherCountry = (sheetRegion?: string, rateRegion?: string) =>
  Boolean(sheetRegion && rateRegion && sheetRegion !== 'MULTI_ZONE' && rateRegion !== 'MULTI_ZONE' && sheetRegion !== rateRegion);

export function quoteCoverage(
  context: CoverageContext,
  sheetName: string,
  parcel: Parcel,
  /** Hệ số của dòng giá đang dùng; khác mức mặc định nghĩa là đọc được từ file */
  rateDivisor?: number,
  /** Vùng của dòng giá đang dùng */
  rateRegion?: string,
  /** Nước nhận, để nêu đúng mức phí file ghi theo nước */
  country?: string,
  /** Dịch vụ của dòng giá: lưu ý chỉ gắn cho một cột (vd. cột đi xe tải) không áp cho cột khác */
  serviceCode?: string,
): { assumptions: QuoteAssumption[]; blockReason: string | null } {
  const assumptions: QuoteAssumption[] = [];
  const sourceRef = `Sheet ${sheetName}`;

  // Sheet không chứa giá cước (bảng phụ phí, chính sách) áp chung cho mọi tuyến
  const held = context.heldRules.filter((rule) => {
    const sheet = rule.sourceSheetName;
    // Khoản để ngoài giá có cảnh báo riêng bên dưới
    if (isInfoOnlyRule(rule) || EXCLUDED_FEES.some((fee) => fee.ruleName === rule.commodityNameVi)) return false;
    return !sheet || same(sheet, sheetName) || !context.priceSheets.some((price) => same(price, sheet));
  });
  if (held.length > 0) {
    // Chỉ nêu tên ngắn; câu dài trích nguyên từ file thì người báo giá xem ở bảng phụ phí.
    // Phụ phí đọc từ ảnh/PDF không có ô để tra lại, nên nêu nguyên từng dòng.
    const fromImage = held.filter((rule) => /^Ảnh( ·|$)/.test(rule.sourceSheetName ?? '') && rule.commodityNameVi);
    const lines = [...new Set(fromImage.map((rule) => rule.commodityNameVi!.replace(/^[\s\-•*+]+/, '')))];
    const names = [...new Set(held.flatMap((rule) => (rule.commodityNameVi && rule.commodityNameVi.length <= 30 ? [rule.commodityNameVi] : [])))].slice(0, 3);
    const detail = lines.length
      ? `: ${lines.slice(0, 5).join('; ')}${lines.length > 5 ? `; và ${lines.length - 5} dòng nữa` : ''}`
      : names.length ? ` (ví dụ: ${names.join('; ')})` : '';
    assumptions.push({
      code: 'HELD_SURCHARGES_NOT_CHARGED',
      messageVi: `Còn ${held.length.toLocaleString('vi-VN')} phụ phí/quy tắc đang giữ, CHƯA cộng vào giá${detail}`,
      priceImpact: 'RAISES',
      sourceRef,
    });
  }
  // Danh sách vùng xa đang giữ: nêu một lần mỗi danh sách, chỉ cho đúng nước của dòng giá
  for (const list of (context.heldRemoteLists ?? []).filter((l) => !isOtherCountry(l.region ?? undefined, rateRegion))) {
    assumptions.push({
      code: 'HELD_SURCHARGES_NOT_CHARGED',
      messageVi: `Danh sách vùng xa${list.sheet ? ` "${list.sheet}"` : ''} (${list.count.toLocaleString('vi-VN')} mã) đang giữ: phí vùng xa CHƯA cộng vào giá. Hỏi mã nhận hàng rồi đối chiếu.`,
      priceImpact: 'RAISES',
      sourceRef: list.sheet ? `Sheet ${list.sheet}` : sourceRef,
    });
  }

  // Như phụ phí giữ: số liệu chưa đọc ở sheet không chứa giá cước cũng áp cho mọi tuyến
  const unread = context.unread.filter(
    (u) => u.kind !== 'READBACK' && (same(u.sheetName, sheetName) || !context.priceSheets.some((price) => same(price, u.sheetName))),
  ).filter((u) => !(u.kind === 'ZONE' && isOtherCountry(u.region, rateRegion)));
  for (const finding of unread) {
    const cells = finding.sample.slice(0, 4).map((c) => c.cellAddress).join(', ');
    if (finding.kind === 'ZONE') {
      assumptions.push({
        code: 'UNREAD_FEE_CELLS',
        messageVi: `Chưa đọc được bảng mã vùng ở sheet "${finding.sheetName}". Nếu phụ phí hay giá phụ thuộc mã bưu chính, hãy đối chiếu file gốc.`,
        priceImpact: 'RAISES',
        sourceRef: `Sheet ${finding.sheetName}`,
      });
      continue;
    }
    assumptions.push({
      code: finding.kind === 'TEXT' ? 'UNREAD_FEE_TEXT' : 'UNREAD_FEE_CELLS',
      messageVi: `${same(finding.sheetName, sheetName) ? 'File' : `Sheet "${finding.sheetName}"`} còn ${finding.count} ${finding.kind === 'TEXT' ? 'câu có số tiền' : 'ô số'} (${cells}) chưa đưa vào giá. Mở file gốc kiểm tra trước khi gửi khách.`,
      priceImpact: 'RAISES',
      sourceRef: `Sheet ${finding.sheetName}`,
    });
  }

  // Xét mọi trạng thái: người duyệt lưu ý thì khoản phí vẫn chưa nằm trong giá
  for (const fee of EXCLUDED_FEES) {
    const found = (context.limitRules ?? []).filter(
      (rule) =>
        rule.commodityNameVi === fee.ruleName &&
        same(rule.sourceSheetName || '', sheetName) &&
        (!rule.serviceCode || !serviceCode || rule.serviceCode === serviceCode),
    );
    if (found.length === 0) continue;
    const note = found.map((rule) => countryFeeNote(rule.tiersJson, country)).find(Boolean) ?? '';
    assumptions.push({ code: fee.code, messageVi: `${fee.message}${note}`, priceImpact: 'RAISES', sourceRef });
  }

  const limits = checkFileLimits(
    (context.limitRules ?? []).filter((rule) => rule.sourceSheetName && same(rule.sourceSheetName, sheetName)),
    parcel,
    rateDivisor || DEFAULT_DIM_DIVISOR,
    sheetName,
  );
  assumptions.push(...limits.assumptions);

  let blockReason = limits.blockReason;
  if (!blockReason && (context.ruleLockedSheets ?? []).some((sheet) => same(sheet, sheetName))) {
    blockReason = `Sheet mới "${sheetName}" chưa chốt quy tắc tính giá (làm tròn, cân tối thiểu, giới hạn bill, vùng xa). Trả lời các câu "Quy tắc tính giá" của sheet này rồi báo giá.`;
  }
  const hold = !blockReason ? (context.answerHolds ?? []).find((h) => !h.sheet || same(h.sheet, sheetName)) : undefined;
  if (hold) {
    blockReason = `${hold.sheet ? `Sheet "${sheetName}"` : 'Bảng giá này'} đang khóa báo giá theo câu trả lời cho câu AI hỏi: "${hold.question}". Khi đã chốt, trả lời lại câu đó để mở.`;
  }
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
