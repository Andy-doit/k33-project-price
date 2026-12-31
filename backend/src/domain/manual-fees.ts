import { addPercent } from './percent';
import type { PriceBreakdownItem, QuoteAssumption } from './models';

/**
 * Phí người báo giá nhập tay cho một lô (Trucking, Fumi, phí hải quan hàng đặc biệt, phí đại lý báo riêng…):
 * khoản không có trong file đại lý. Chỉ cộng thêm vào giá, không bao giờ gỡ cờ chặn của bảng giá.
 */
export type ManualFeeUnit = 'PER_SHIPMENT' | 'PER_KG';
/** PASS_THROUGH: giữ nguyên số (chi hộ), không cộng lời. WITH_MARKUP: cộng lời như cước. */
export type ManualFeeMarkup = 'PASS_THROUGH' | 'WITH_MARKUP';

export interface ManualFeeInput {
  name: string;
  /** Tiền đồng, trước VAT */
  amount: number;
  unit: ManualFeeUnit;
  markup: ManualFeeMarkup;
  /** Ai báo, báo qua đâu, ngày nào (VD "Đại lý báo qua Zalo 31/12"). Chỉ ghi ở dòng chi tiết nội bộ, không lên phiếu khách */
  note?: string;
}

export const MAX_MANUAL_FEES = 10;
export const MANUAL_FEE_NAME_MAX = 80;
export const MANUAL_FEE_NOTE_MAX = 120;
export const MANUAL_FEE_VAT_CODE = 'TAX_VAT_MANUAL';
export const MANUAL_FEE_CODE_PREFIX = 'MANUAL_FEE_';

export type QuoteVatMode = 'CHARGED' | 'INCLUDED' | 'EXCLUDED' | 'UNKNOWN';

/** VAT của phiếu theo dòng VAT engine đã tính: phí nhập tay theo đúng cách đó. */
export function quoteVatMode(breakdown: Array<{ code: string; status: string }>): QuoteVatMode {
  const vat = breakdown.find((b) => b.code === 'TAX_VAT');
  if (!vat) return 'UNKNOWN';
  return vat.status === 'CHARGED' ? 'CHARGED' : vat.status === 'INCLUDED' ? 'INCLUDED' : vat.status === 'EXCLUDED' ? 'EXCLUDED' : 'UNKNOWN';
}

const vnd = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} đ`;
const kgText = (kg: number) => `${kg.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} kg`;

export interface ManualFeeOutcome {
  /** Dòng thêm vào phần chi tiết giá, theo thứ tự nhập; thêm một dòng VAT nếu phiếu có tính VAT */
  breakdown: PriceBreakdownItem[];
  /** Giá vốn sau khi cộng phí nhập tay (gồm VAT của phí); null khi giá đang khóa */
  costFinal: number | null;
  /** Giá bán: phí "cộng lời" cộng trước khi tính lời, phí "chi hộ" cộng sau */
  sellPrice: number | null;
  assumptions: QuoteAssumption[];
  /** Có thì giá phải khóa (vd. báo giá không tính bằng đồng) */
  blockReason?: string;
  /** Tổng để màn hình chia tỷ trọng giá: tiền phí, VAT của phí, phần "chi hộ" (gồm VAT của nó) */
  totals: { amount: number; vat: number; passThrough: number; passThroughVat: number };
}

/**
 * Cộng phí nhập tay vào giá đã tính từ file.
 * - Theo kg: nhân cân tính cước (cân đã làm tròn như cước).
 * - VAT: phiếu đang cộng VAT x% thì phí nhập tay cũng cộng x%; bảng ghi giá đã gồm VAT thì coi số nhập là đã gồm VAT;
 *   không xuất VAT thì không cộng.
 * - Không cộng vào giá tính bằng ngoại tệ: khóa thay vì cộng lệch tiền.
 */
export function applyManualFees(input: {
  fees: ManualFeeInput[];
  chargeableWeightKg: number;
  currency: string;
  isQuotable: boolean;
  /** Giá vốn từ file (level3FinalAllin); null khi đang khóa */
  costFinal: number | null;
  markupPercent: number;
  vatMode: QuoteVatMode;
  vatPercent?: number;
  enteredBy?: string | null;
}): ManualFeeOutcome {
  const fees = input.fees;
  if (fees.length === 0) {
    const sell = input.isQuotable && input.costFinal !== null ? addPercent(input.costFinal, input.markupPercent, input.currency === 'VND' ? 0 : 2) : null;
    return { breakdown: [], costFinal: input.costFinal, sellPrice: sell, assumptions: [], totals: { amount: 0, vat: 0, passThrough: 0, passThroughVat: 0 } };
  }
  const by = input.enteredBy?.trim() ? ` bởi ${input.enteredBy.trim()}` : '';
  const vatPct = input.vatMode === 'CHARGED' && input.vatPercent !== undefined && input.vatPercent > 0 ? input.vatPercent : 0;
  const breakdown: PriceBreakdownItem[] = [];
  let withMarkup = 0;
  let passThrough = 0;
  let vatTotal = 0;
  let amountTotal = 0;
  let passThroughVat = 0;
  fees.forEach((fee, i) => {
    const amount = fee.unit === 'PER_KG' ? Math.round(fee.amount * input.chargeableWeightKg) : Math.round(fee.amount);
    const vat = vatPct > 0 ? Math.round((amount * vatPct) / 100) : 0;
    vatTotal += vat;
    amountTotal += amount;
    if (fee.markup === 'WITH_MARKUP') withMarkup += amount + vat;
    else {
      passThrough += amount + vat;
      passThroughVat += vat;
    }
    const how = fee.unit === 'PER_KG' ? `${vnd(fee.amount)}/kg × ${kgText(input.chargeableWeightKg)}` : 'theo lô';
    const markupText = fee.markup === 'WITH_MARKUP' ? 'cộng lời như cước' : 'giữ nguyên số (chi hộ), không cộng lời';
    const noteText = fee.note?.trim() ? ` · Nguồn/ghi chú: ${fee.note.trim()}` : '';
    breakdown.push({
      code: `${MANUAL_FEE_CODE_PREFIX}${i + 1}`,
      labelVi: fee.name.trim(),
      amount,
      status: 'CHARGED',
      confidence: 'OPS_CONFIRMED',
      sourceRef: 'Nhập tay',
      notes: `Phí nhập tay${by} · ${how} · ${markupText}${noteText}`,
    });
  });
  if (vatTotal > 0) {
    breakdown.push({
      code: MANUAL_FEE_VAT_CODE,
      labelVi: `Thuế GTGT trên phí nhập tay (VAT ${vatPct.toLocaleString('vi-VN')}%)`,
      amount: vatTotal,
      status: 'CHARGED',
      confidence: 'OPS_CONFIRMED',
      sourceRef: 'Nhập tay',
      notes: 'Cùng tỷ lệ VAT với cước của phiếu',
    });
  }
  const assumptions: QuoteAssumption[] = [];
  if (input.vatMode === 'INCLUDED') {
    assumptions.push({
      code: 'MANUAL_FEE_VAT_INCLUDED',
      messageVi: 'Bảng giá ghi cước đã gồm VAT nên phí nhập tay không cộng thêm VAT: số tiền phí phải là số đã gồm VAT.',
      priceImpact: 'NEUTRAL',
      sourceRef: 'Nhập tay',
    });
  }

  const totals = { amount: amountTotal, vat: vatTotal, passThrough, passThroughVat };
  if (input.currency !== 'VND') {
    // Màn hình ghi mọi số của phiếu bằng loại tiền của phiếu: dòng phí bằng đồng mà để số thì đọc thành "500.000 USD"
    const notCounted: PriceBreakdownItem[] = breakdown.map((b) => ({
      ...b,
      amount: 0,
      status: 'UNKNOWN',
      notes: `${b.notes ?? ''} · ${vnd(b.amount)}: chưa cộng vì báo giá tính bằng ${input.currency}`.replace(/^ · /, ''),
    }));
    return {
      totals: { amount: 0, vat: 0, passThrough: 0, passThroughVat: 0 },
      breakdown: notCounted,
      costFinal: null,
      sellPrice: null,
      assumptions,
      blockReason: `Phí nhập tay tính bằng đồng nhưng báo giá này tính bằng ${input.currency}: chưa cộng được, nên giá đang khóa. Bỏ phí nhập tay, hoặc báo giá thủ công.`,
    };
  }
  if (!input.isQuotable || input.costFinal === null) {
    return { breakdown, costFinal: null, sellPrice: null, assumptions, totals };
  }
  const costFinal = input.costFinal + withMarkup + passThrough;
  const sellPrice = addPercent(input.costFinal + withMarkup, input.markupPercent) + passThrough;
  return { breakdown, costFinal, sellPrice, assumptions, totals };
}
