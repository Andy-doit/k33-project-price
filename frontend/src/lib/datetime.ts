/** Giờ máy chủ lưu là UTC ("2026-12-15 10:55:51"); người dùng và khách đọc theo giờ Việt Nam. */
const VN_DATE_TIME = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/**
 * "2026-12-15 10:55:51" (UTC) → "15/12/2026 17:55". Giờ đã ghi múi ("…T05:27:36.464Z", một số nhật ký máy ghi)
 * thì đọc thẳng, không gắn thêm Z. Chuỗi không đọc được thì trả nguyên văn.
 */
export function formatStoredUtc(stored: string): string {
  const text = stored.trim().replace(' ', 'T');
  const zoned = /(Z|[+-]\d{2}:?\d{2})$/i.test(text);
  const d = new Date(zoned ? text : `${text}Z`);
  if (Number.isNaN(d.getTime())) return stored;
  const part = (type: Intl.DateTimeFormatPartTypes) => VN_DATE_TIME.formatToParts(d).find((p) => p.type === type)?.value ?? '';
  return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}`;
}

/** Ngày lịch "2026-12-22" → "22/12/2026" (không đổi múi giờ). */
export function formatPlainDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** Hôm nay theo giờ Việt Nam (YYYY-MM-DD), cùng cách máy chủ chọn ngày gửi mặc định. */
export function vnTodayIso(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

/** Thời điểm ISO có múi giờ ("2026-12-20T11:05:16.247Z") → "20/12/2026 18:05" giờ Việt Nam. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const part = (type: Intl.DateTimeFormatPartTypes) => VN_DATE_TIME.formatToParts(d).find((p) => p.type === type)?.value ?? '';
  return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}`;
}
