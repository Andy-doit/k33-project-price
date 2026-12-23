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
