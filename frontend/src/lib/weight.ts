/** Cân nặng viết kiểu Việt cho khách đọc: 30,5 kg (dấu chấm ở tài liệu tiếng Việt là phân cách hàng nghìn). */
export function formatKg(value: number): string {
  return `${value.toLocaleString('vi-VN', { maximumFractionDigits: 3 })} kg`;
}

/**
 * Đọc cân nặng người dùng gõ: "2", "2,5", "2.5". Chữ lẫn vào ("2abc", "2.5.1") là sai,
 * không cắt lấy phần số đầu như parseFloat. Trống hoặc sai trả null.
 */
export function parseWeightKg(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const value = Number(clean);
  return value > 0 ? value : null;
}

/** Kích thước một chiều (cm) người dùng gõ: cùng luật với cân (nhận "30,5" và "30.5", chữ lẫn vào là sai). */
export function parseSizeCm(text: string): number | null {
  return parseWeightKg(text);
}
