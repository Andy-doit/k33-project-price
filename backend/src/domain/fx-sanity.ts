import { BadRequestException } from '@nestjs/common';

/**
 * Khoảng rất rộng (VND cho 1 đơn vị) chỉ để bắt lỗi gõ: thiếu số 0, "25.000" thành 25.
 * Đây không phải tỷ giá tham chiếu; ngoài khoảng vẫn lưu được nếu người dùng xác nhận.
 */
const PLAUSIBLE_VND: Record<string, [number, number]> = {
  USD: [15_000, 40_000],
  EUR: [18_000, 45_000],
  GBP: [20_000, 50_000],
  AUD: [10_000, 30_000],
  CAD: [11_000, 30_000],
  SGD: [12_000, 32_000],
  NZD: [9_000, 28_000],
  CNY: [2_000, 6_000],
  HKD: [2_000, 5_000],
  JPY: [80, 400],
  KRW: [8, 40],
};

/** Câu này được giao diện dùng để nhận ra cần hỏi lại người nhập */
export function assertPlausibleRate(currency: string, rateToVnd: number, confirmed: boolean): void {
  const range = PLAUSIBLE_VND[currency.trim().toUpperCase()];
  if (confirmed || !range || (rateToVnd >= range[0] && rateToVnd <= range[1])) return;
  const show = (value: number) => value.toLocaleString('vi-VN');
  throw new BadRequestException(
    `Tỷ giá bất thường: 1 ${currency.toUpperCase()} = ${show(rateToVnd)} đ (thường trong khoảng ${show(range[0])} – ${show(range[1])}). Kiểm tra lại số vừa gõ.`,
  );
}

/** Mã tiền tệ ISO 4217 (3 chữ cái). VND là tiền gốc nên không có tỷ giá. */
export function assertCurrencyCode(raw: string): string {
  const cur = String(raw ?? '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(cur)) {
    throw new BadRequestException('Mã tiền tệ phải gồm 3 chữ cái, ví dụ USD, EUR.');
  }
  if (cur === 'VND') {
    throw new BadRequestException('VND là tiền gốc để quy đổi nên không cần nhập tỷ giá.');
  }
  return cur;
}
