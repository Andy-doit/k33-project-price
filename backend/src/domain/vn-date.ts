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

/**
 * Giờ lưu trong DB (UTC, dạng "YYYY-MM-DD HH:MM:SS" của SQLite hoặc ISO) → "DD/MM/YYYY HH:mm" giờ Việt Nam,
 * cho văn bản người đọc (biên bản). Chuỗi không nhận ra thì trả nguyên văn.
 */
export function vnDateTimeText(stamp: string | null | undefined): string | null {
  if (!stamp) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?$/.exec(stamp.trim());
  const d = m ? new Date(`${m[1]}T${m[2]}${m[3] ?? 'Z'}`) : null;
  if (!d || Number.isNaN(d.getTime())) return stamp;
  const v = new Date(d.getTime() + VN_OFFSET_MS).toISOString();
  return `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)} ${v.slice(11, 16)}`;
}

/** Cộng/trừ ngày trên chuỗi YYYY-MM-DD */
export function plusDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
