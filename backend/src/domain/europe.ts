/** Tên các nước châu Âu (tiếng Anh, tiếng Việt, cả lỗi gõ gặp trong file đại lý). */
const COUNTRIES: string[][] = [
  ['germany', 'đức'], ['france', 'pháp'], ['italy', 'ý'], ['spain', 'tây ban nha'], ['netherlands', 'hà lan'],
  ['belgium', 'bỉ'], ['austria', 'áo'], ['poland', 'ba lan'], ['portugal', 'bồ đào nha'], ['denmark', 'đan mạch'],
  ['sweden', 'thụy điển'], ['finland', 'phần lan'], ['ireland'], ['luxembourg'], ['monaco'], ['malta'], ['cyprus'],
  ['czech republic', 'czech', 'séc'], ['slovakia'], ['slovenia', 'slovania'], ['hungary', 'hung'], ['romania'],
  ['bulgaria'], ['greece', 'hy lạp'], ['croatia'], ['estonia'], ['latvia'], ['lithuania'], ['switzerland', 'thụy sĩ'], ['norway', 'na uy'],
];

const plain = (text: string) => text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

const mentions = (text: string, name: string) => new RegExp(`(?<![\\p{L}])${name}(?![\\p{L}])`, 'u').test(text);

/** "QUẦN ÁO", "LƯU Ý" không phải tên nước: hai chữ này chỉ nhận khi người dùng gõ, không dò trong tên cột */
const AMBIGUOUS = new Set(['áo', 'ý']);
const inColumn = (text: string, names: string[]) => names.some((name) => !AMBIGUOUS.has(name) && mentions(text, name));

/** Mọi cách gọi của nước đang tìm; undefined nếu không phải nước châu Âu. */
export function europeanNames(country: string): string[] | undefined {
  return COUNTRIES.find((names) => names.includes(plain(country)));
}

export interface SheetZoneRow {
  zoneCode: string;
}

/**
 * Cột giá tuyến châu Âu có dành cho nước đang tìm không. Cột ghi tên nước thì phải ghi đúng nước đó;
 * cột ghi số vùng thì theo bảng nước → vùng nằm cùng sheet. undefined = không đủ chữ để kết luận.
 */
export function europeanColumnServes(destZone: string, wanted: string[], sheetZones: SheetZoneRow[]): boolean | undefined {
  const text = plain(destZone);
  if (COUNTRIES.some((names) => inColumn(text, names))) return inColumn(text, wanted);
  const column = /(?<![\p{L}])zone\s*(\d{1,2})(?![\d,])/u.exec(text);
  const zones = sheetZones.filter((row) => row.zoneCode !== 'NOT_SERVICED').map((row) => plain(row.zoneCode));
  if (!column || zones.length === 0) return undefined;
  return zones.includes(`zone ${column[1]}`);
}
