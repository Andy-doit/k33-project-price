/** Nhà cung cấp đã biết: mã dùng trong hệ thống và tên hiển thị. */
export const PARTNER_CATALOG: Record<string, string> = {
  LOGASIA: 'LOGASIA LOGISTICS',
  SPT: 'SPT EXPRESS',
  NAM_DE: 'NAM ĐẾ LOGISTICS',
  KANGO: 'KANGO LOGISTICS',
  MKLOG: 'MKLOG LOGISTICS',
};

/** Mã nhà cung cấp chuẩn hóa từ tên người dùng nhập (bỏ dấu, viết hoa, gạch dưới). */
export function toPartnerCode(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
}

export function isSimilarPartnerCode(a: string, b: string): boolean {
  const flat = (code: string) => code.replace(/_/g, '');
  return flat(a) === flat(b) || a.startsWith(`${b}_`) || b.startsWith(`${a}_`);
}

/**
 * Quy mã hoặc tên hiển thị về mã đang có. `similar` là mã gần giống khi không khớp hẳn:
 * người gọi phải hỏi lại, không tự tạo nhà cung cấp mới.
 */
export function resolvePartnerCode(
  input: string,
  known: Array<{ id: string; name: string }>,
): { code: string; name: string; similar?: string } {
  const code = toPartnerCode(input);
  const all = [...Object.entries(PARTNER_CATALOG).map(([id, name]) => ({ id, name })), ...known];
  const match = all.find((p) => p.id === code) || all.find((p) => toPartnerCode(p.name) === code);
  if (match) return { code: match.id, name: PARTNER_CATALOG[match.id] || match.name };
  const similar = code ? all.find((p) => isSimilarPartnerCode(p.id, code)) : undefined;
  return { code, name: input.trim(), similar: similar?.name };
}
