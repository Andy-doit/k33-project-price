/** Nhà cung cấp đã biết: mã dùng trong hệ thống và tên hiển thị. */
export const PARTNER_CATALOG: Record<string, string> = {
  LOGASIA: 'LOGASIA LOGISTICS',
  SPT: 'SPT EXPRESS',
  NAM_DE: 'NAM ĐẾ LOGISTICS',
  KANGO: 'KANGO LOGISTICS',
  MKLOG: 'MKLOG LOGISTICS',
  CYL: 'CYL',
  HONG_PHONG: 'Hồng Phong',
  WLE: 'WLE',
  VIET_AN: 'VIỆT AN',
  HAPPY_TRAINS: 'Happy Trains',
};

/** Dấu hiệu trong TÊN FILE (không phân biệt hoa thường, đã NFC); chỉ khớp khi đứng riêng, tránh dính chữ khác. */
const FILENAME_SIGNS: Array<[string, RegExp]> = [
  ['LOGASIA', /LOGASIA/],
  ['SPT', /SPT|SGLOBAL/],
  ['NAM_DE', /(?<![A-Z])NAM[\s_.-]*(?:ĐẾ|DE)(?![A-Z])/],
  ['KANGO', /KANGO/],
  ['MKLOG', /MKLOG/],
  ['CYL', /(?<![A-Z])CYL(?![A-Z])/],
  ['HONG_PHONG', /H[ỒO]NG[\s_.-]*PHONG|(?<![A-Z])HP(?![A-Z])/],
  ['WLE', /^\W*WLE?(?![A-Z])/],
  ['VIET_AN', /VI[ỆE]T[\s_.-]*AN(?![A-Z])/],
  ['HAPPY_TRAINS', /HAPPY[\s_.-]*TRAN(?:S|INS?)(?![A-Z])/],
];

/** Nhà cung cấp suy ra từ tên file; chỉ trả khi đúng MỘT nhà khớp, mơ hồ thì để người dùng chọn. */
export function detectPartnerFromFilename(filename: string): string | null {
  const name = filename.normalize('NFC').toUpperCase();
  const hits = FILENAME_SIGNS.filter(([, re]) => re.test(name)).map(([id]) => id);
  return hits.length === 1 ? hits[0] : null;
}

/** Dòng tên công ty ở đầu bảng giá ("CÔNG TY TNHH CYL EXPRESS..."). */
const COMPANY_LINE = /^\W*(?:CÔNG\s*TY|CTY)\s/;

/**
 * Nhà cung cấp suy ra từ dòng tên công ty trong file. Chỉ xét dòng tên công ty, bỏ chữ viết tắt
 * "HP" và tên đường; hai nhà cùng xuất hiện thì để người dùng chọn.
 */
export function detectPartnerFromCompanyLines(texts: string[]): string | null {
  const lines = texts
    .map((text) => text.normalize('NFC').toUpperCase())
    .filter((text) => COMPANY_LINE.test(text))
    .map((text) => text.replace(/LÊ\s+H[ỒO]NG\s+PHONG|(?<![A-Z])HP(?![A-Z])/g, ' '));
  const hits = FILENAME_SIGNS.filter(([, re]) => lines.some((line) => re.test(line.replace(COMPANY_LINE, '')))).map(([id]) => id);
  return hits.length === 1 ? hits[0] : null;
}

/** Mã nhà cung cấp chuẩn hóa từ tên người dùng nhập (bỏ dấu, viết hoa, gạch dưới). */
export function partnerKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Mã lưu trong DB: khóa tên cắt còn 32 ký tự. Hai tên dài chỉ giống phần đầu cho cùng mã, xem partnerKey. */
export function toPartnerCode(name: string): string {
  return partnerKey(name).slice(0, 32);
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
  const key = partnerKey(input);
  // Trùng mã chỉ vì cắt 32 ký tự mà tên đầy đủ khác: là đơn vị khác, phải hỏi lại
  if (match && key !== match.id && key !== partnerKey(match.name)) return { code, name: input.trim(), similar: match.name };
  if (match) return { code: match.id, name: PARTNER_CATALOG[match.id] || match.name };
  const similar = code ? all.find((p) => isSimilarPartnerCode(p.id, code)) : undefined;
  return { code, name: input.trim(), similar: similar?.name };
}
