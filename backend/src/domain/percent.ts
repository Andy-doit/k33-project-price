/**
 * Cộng % rồi làm tròn tới `decimals` số lẻ (đồng: 0, ngoại tệ: 2). Màn hình dùng đúng cách này (frontend lib/money).
 * Tính `x * (100 + p) / 100` và khử sai số dấu phẩy động trước khi làm tròn:
 * 1.666.650 × 1,15 bằng đúng 1.916.647,5 (làm tròn 1.916.648), không phải 1.916.647,4999… (thiếu 1 đ).
 */
export function addPercent(value: number, percent: number, decimals = 0): number {
  const f = 10 ** decimals;
  const scaled = Number((((value * (100 + percent)) / 100) * f).toPrecision(15));
  return Math.round(scaled) / f;
}

/** Số lẻ khi làm tròn tiền: đồng làm tròn tới đồng, ngoại tệ giữ 2 số lẻ. */
export const moneyDecimals = (currency: string | null | undefined): number => (currency && currency !== 'VND' ? 2 : 0);
