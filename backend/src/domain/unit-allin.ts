import { reducedVatExpired } from './vat-policy';
import { addPercent } from './percent';

/**
 * Đơn giá trọn gói của một dòng giá: giá gốc + PPXD + VAT.
 * Không đoán: thiếu thông tin nào thì trả lý do khóa, không trả số.
 * Phí cố định theo lô (phí giao, phí chứng từ…) không quy được ra đơn giá; báo giá theo lô mới cộng.
 */
export interface UnitAllinInput {
  baseRate: number | null;
  baselineAllinRate: number | null;
  fuelStatus: string | null;
  fuelRatePercent?: number | null;
  vatStatus: string | null;
  vatRatePercent?: number | null;
  currency: string | null;
}

export function unitAllin(r: UnitAllinInput, onDate?: string): { value: number | null; lockReason: string | null } {
  if (r.baseRate === null || r.baseRate === undefined || !(r.baseRate > 0)) return { value: null, lockReason: 'Chưa có giá gốc' };
  if (!r.currency || r.currency === 'UNKNOWN') return { value: null, lockReason: 'Chưa rõ loại tiền' };
  if (!r.fuelStatus || r.fuelStatus === 'UNKNOWN') return { value: null, lockReason: 'Chưa rõ PPXD' };
  if (r.fuelStatus === 'EXCL' && (r.fuelRatePercent === null || r.fuelRatePercent === undefined))
    return { value: null, lockReason: 'Thiếu mức % PPXD' };
  if (r.baselineAllinRate === null || r.baselineAllinRate === undefined) return { value: null, lockReason: 'Chưa rõ PPXD' };
  if (r.vatStatus === 'INCLUDED') return { value: r.baselineAllinRate, lockReason: null };
  if (r.vatStatus !== 'EXCL') return { value: null, lockReason: 'Chưa rõ VAT' };
  if (r.vatRatePercent === null || r.vatRatePercent === undefined) return { value: null, lockReason: 'Thiếu mức % VAT' };
  if (reducedVatExpired(r.vatRatePercent, onDate)) return { value: null, lockReason: 'VAT 8% hết hạn 31/12/2026, cần xác nhận mức mới' };
  const decimals = r.currency === 'VND' ? 0 : 2;
  const f = 10 ** decimals;
  return { value: addPercent(r.baselineAllinRate, r.vatRatePercent, decimals), lockReason: null };
}
