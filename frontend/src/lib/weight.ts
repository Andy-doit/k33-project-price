/**
 * "1.200" kiểu Việt là một nghìn hai trăm, kiểu máy là một phẩy hai: không đoán, bắt viết lại
 * (1200 hoặc 1,2). Báo giá theo 1,2 kg cho hàng 1.200 kg là sai gấp nghìn lần.
 */
export function isAmbiguousThousands(text: string): boolean {
  return /^\d{1,3}(\.\d{3})+$/.test(text.trim());
}

/** Giới hạn chung của form khách và các màn tính giá (máy chủ cũng chặn ở 0,1 kg và 1000 kiện) */
export const MIN_WEIGHT_KG = 0.1;
export const MAX_PACKAGES = 1000;

/** Số kiện người dùng gõ: số nguyên 1..1000 viết liền. Trống trả undefined (= 1 kiện), sai trả null. */
export function parsePackageCount(text: string): number | undefined | null {
  const t = text.trim();
  if (t === '') return undefined;
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= MAX_PACKAGES ? n : null;
}

/** Lời nhắc chung khi cân nặng gõ chưa đọc được */
export const WEIGHT_HINT = 'Số lẻ dùng dấu phẩy (30,5); số nghìn viết liền (1200), không viết 1.200.';

/** Số cân điền sẵn vào ô (từ yêu cầu, từ máy đọc câu hỏi): viết dấu phẩy để ô đọc lại đúng số đó */
export function weightText(value: number): string {
  return String(value).replace('.', ',');
}

/** Số cân viết kiểu Việt, không kèm đơn vị: 0,5 / 1.200 (dùng cho khoảng "0,5–2 kg"). Thiếu số thì "—", không làm vỡ màn. */
export function kgNumber(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
}

/** Cân nặng viết kiểu Việt cho khách đọc: 30,5 kg (dấu chấm ở tài liệu tiếng Việt là phân cách hàng nghìn). */
export function formatKg(value: number | null | undefined): string {
  return `${kgNumber(value)} kg`;
}

/**
 * Đọc cân nặng người dùng gõ: "2", "2,5", "2.5". Chữ lẫn vào ("2abc", "2.5.1") là sai,
 * không cắt lấy phần số đầu như parseFloat. Trống hoặc sai trả null.
 */
export function parseWeightKg(text: string): number | null {
  if (isAmbiguousThousands(text)) return null;
  const clean = text.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const value = Number(clean);
  return value > 0 ? value : null;
}

/** Kích thước một chiều (cm) người dùng gõ: cùng luật với cân (nhận "30,5" và "30.5", chữ lẫn vào là sai). */
export function parseSizeCm(text: string): number | null {
  return parseWeightKg(text);
}
