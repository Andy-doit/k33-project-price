import { addPercent, moneyDecimals } from './percent';

/** Giá gồm PPXD dùng để so nhanh; chưa rõ PPXD thì để trống. */
export function computeBaselineAllin(
  baseRate: number,
  fuelStatus: string,
  fuelRatePercent?: number | null,
  /** Ngoại tệ giữ 2 số lẻ (5,5 USD + 10% = 6,05), đồng làm tròn tới đồng */
  currency?: string | null,
): number | null {
  if (fuelStatus === 'UNKNOWN') return null;
  if (fuelStatus === 'EXCL' && fuelRatePercent && fuelRatePercent > 0) {
    return addPercent(baseRate, fuelRatePercent, moneyDecimals(currency));
  }
  return baseRate;
}
