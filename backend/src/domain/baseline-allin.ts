/** Giá gồm PPXD dùng để so nhanh; chưa rõ PPXD thì để trống. */
export function computeBaselineAllin(
  baseRate: number,
  fuelStatus: string,
  fuelRatePercent?: number | null,
): number | null {
  if (fuelStatus === 'UNKNOWN') return null;
  if (fuelStatus === 'EXCL' && fuelRatePercent && fuelRatePercent > 0) {
    return Math.round(baseRate * (1 + fuelRatePercent / 100));
  }
  return baseRate;
}
