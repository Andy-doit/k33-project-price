/** Đọc lý do cảnh báo của một dòng giá. Dòng cũ lưu dạng "A,B" thay vì JSON, vẫn phải đọc được. */
export function parseViolationReasons(stored: string | null | undefined): string[] {
  if (!stored) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.map(String) : [String(parsed)];
  } catch {
    return stored.split(',').map((code) => code.trim()).filter(Boolean);
  }
}
