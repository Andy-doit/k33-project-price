/** Giờ Việt Nam lệch UTC 7 tiếng, không đổi giờ theo mùa */
const VN_OFFSET_MS = 7 * 3600_000;

/**
 * Ngày hôm nay theo giờ Việt Nam (YYYY-MM-DD). Mọi ngày nghiệp vụ (hiệu lực, hết hạn, ngày báo giá) dùng hàm này:
 * máy chủ thường chạy giờ UTC, nên 0h–7h sáng `toISOString()` vẫn ra ngày hôm qua.
 */
export function vnToday(now: Date = new Date()): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** Dấu giờ Việt Nam YYYYMMDDHHmmss, dùng trong mã phiếu nhận (RCP-), mã bảng (BAT-) và mã báo giá (QT-) */
export function vnStamp(now: Date = new Date()): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
}

/** Cộng/trừ ngày trên chuỗi YYYY-MM-DD */
export function plusDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
