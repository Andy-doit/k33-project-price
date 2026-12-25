import { BadRequestException } from '@nestjs/common';

/** Giá mới gấp (hoặc bằng 1/x) chừng này lần giá đang có thì coi là gõ nhầm số 0 */
const UNUSUAL_RATIO = 10;

/**
 * Bắt lỗi gõ khi sửa tay một giá cước: thừa/thiếu một số 0 (120.000 thành 1.200.000 hay 12.000).
 * Không chặn hẳn: người sửa xác nhận (confirm_unusual) thì vẫn lưu. Câu báo có chữ "bất thường"
 * để giao diện nhận ra và hỏi lại, giống tỷ giá bất thường.
 */
export function assertPlausibleEdit(oldRate: number | null | undefined, newRate: number, currency: string | null | undefined, confirmed: boolean): void {
  if (confirmed || !(Number(oldRate) > 0) || !(newRate > 0)) return;
  const ratio = newRate / Number(oldRate);
  if (ratio < UNUSUAL_RATIO && ratio > 1 / UNUSUAL_RATIO) return;
  const cur = (currency || 'VND').toUpperCase();
  const show = (value: number) => `${value.toLocaleString('vi-VN', { maximumFractionDigits: 4 })} ${cur === 'VND' ? 'đ' : cur}`;
  const times = ratio >= 1 ? `gấp ${Math.round(ratio).toLocaleString('vi-VN')} lần` : `chỉ bằng 1/${Math.round(1 / ratio).toLocaleString('vi-VN')}`;
  throw new BadRequestException(
    `Giá bất thường: giá mới ${show(newRate)} ${times} giá đang có ${show(Number(oldRate))}. Kiểm tra lại số vừa gõ (thừa hoặc thiếu số 0?).`,
  );
}
