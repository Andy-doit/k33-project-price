/**
 * Cột giá đa vùng có ghi mã nước sau số vùng ("Zone 1- HK", "Zone 3-JP/CN/TW/KR", "Zone 6-DE/FR/NL/IT/GB"):
 * đại lý chỉ báo giá cho đúng các nước đó, dù bảng vùng của hãng xếp nước khác cùng zone.
 */

/** Mã nước → các cách gọi (tiếng Anh, tiếng Việt) Sales hay gõ */
const NAMES: Record<string, string[]> = {
  HK: ['hong kong', 'hongkong', 'hồng kông', 'hong kong sar'],
  SG: ['singapore'],
  JP: ['japan', 'nhật', 'nhật bản'],
  CN: ['china', 'trung quốc', 'trung quoc', 'china mainland'],
  TW: ['taiwan', 'đài loan'],
  KR: ['korea', 'south korea', 'korea, south', 'hàn quốc'],
  MO: ['macau', 'macao', 'ma cao'],
  TH: ['thailand', 'thái lan', 'thai lan'],
  MY: ['malaysia', 'mã lai', 'ma lai'],
  ID: ['indonesia'],
  PH: ['philippines', 'phi-líp-pin'],
  IN: ['india', 'ấn độ'],
  KH: ['cambodia', 'campuchia'],
  LA: ['laos', 'lào', 'lao'],
  US: ['usa', 'united states', 'u.s.a', 'mỹ', 'hoa kỳ'],
  CA: ['canada'],
  MX: ['mexico'],
  AU: ['australia', 'úc'],
  NZ: ['new zealand', 'tân tây lan'],
  GB: ['uk', 'united kingdom', 'great britain', 'england', 'anh', 'vương quốc anh', 'anh quốc'],
  DE: ['germany', 'đức'],
  FR: ['france', 'pháp'],
  NL: ['netherlands', 'holland', 'hà lan'],
  IT: ['italy', 'ý'],
  ES: ['spain', 'tây ban nha'],
  PT: ['portugal', 'bồ đào nha'],
  PL: ['poland', 'ba lan'],
  HU: ['hungary', 'hung'],
  BE: ['belgium', 'bỉ'],
  AT: ['austria', 'áo'],
  CH: ['switzerland', 'thụy sĩ'],
  SE: ['sweden', 'thụy điển'],
  DK: ['denmark', 'đan mạch'],
  CZ: ['czech republic', 'czech', 'séc'],
  IE: ['ireland'],
  AE: ['united arab emirates', 'uae'],
  NO: ['norway', 'na uy'],
  FI: ['finland', 'phần lan'],
  GR: ['greece', 'hy lạp'],
  RO: ['romania'],
  BG: ['bulgaria'],
  HR: ['croatia'],
  SK: ['slovakia'],
  SI: ['slovenia'],
  LU: ['luxembourg'],
  VN: ['vietnam', 'việt nam'],
  MM: ['myanmar', 'miến điện', 'mien dien'],
  BN: ['brunei'],
  RU: ['russia', 'nga'],
  TR: ['turkey', 'thổ nhĩ kỳ'],
  BR: ['brazil'],
};

const has = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

const plain = (text: string) => text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

/** Mã nước của chữ Sales gõ ("Hồng Kông", "Japan", "HK"); null nếu không nhận ra */
export function countryCodeOf(input: string): string | null {
  const text = plain(input);
  if (!text) return null;
  const code = text.toUpperCase();
  if (has(NAMES, code)) return code;
  return Object.keys(NAMES).find((c) => NAMES[c].includes(text)) ?? null;
}

/** Cả một đoạn nhãn (app ghép các phần bằng " · ") đúng dạng "Zone 1- HK", "Zone 3-JP/CN/TW/KR": mã viết hoa, không chữ nào khác */
const LABEL_PART = /^(?:zone|Zone|ZONE)\s*\d{1,2}[A-Za-z]?\s*[-–—]\s*([A-Z]{2}(?:\s*[/,&]\s*[A-Z]{2})*)$/u;
/** Phần "· gửi từ Hà Nội" app gắn vào sau khi đọc file */
const ORIGIN_SUFFIX = / · gửi từ [^·]*$/u;
/** Khi đọc file, cả nhãn bị cắt ở 40/50/65 ký tự: nhãn dài đúng chừng đó thì danh sách mã có thể thiếu nước */
const CUT_LENGTHS = new Set([40, 50, 65]);
/** Đoạn khác của nhãn nhắc nước khác hoặc "nước khác/others": danh sách mã có thể chưa đủ */
const MORE_PLACES = /\b(?:others?|and|khác)\b|&/iu;

const ANY_NAME = new RegExp(
  `(?<![\\p{L}\\d])(?:${Object.values(NAMES)
    .flat()
    .sort((x, y) => y.length - x.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')})(?![\\p{L}\\d])`,
  'u',
);

function namesPlace(part: string): boolean {
  if (MORE_PLACES.test(part)) return true;
  if ((part.match(/(?<![\p{L}\d])[A-Z]{2}(?![\p{L}\d])/gu) ?? []).some((c) => has(NAMES, c))) return true;
  return ANY_NAME.test(plain(part));
}

/**
 * Các mã nước ghi trên nhãn cột; null nếu không chắc: đoạn cuối của nhãn không đúng dạng chỉ có mã viết hoa,
 * nhãn có thể đã bị cắt, đoạn khác nhắc nước khác, hoặc có mã lạ. Không chắc thì giữ cách khớp theo bảng vùng như trước.
 */
export function labelCountryCodes(destZone: string): string[] | null {
  const label = destZone.replace(ORIGIN_SUFFIX, '');
  if (CUT_LENGTHS.has(label.length)) return null;
  const parts = label.normalize('NFC').split(' · ');
  const hit = LABEL_PART.exec(parts[parts.length - 1]);
  if (!hit) return null;
  if (parts.slice(0, -1).some(namesPlace)) return null;
  const codes = hit[1].split(/\s*[/,&]\s*/);
  return codes.every((c) => has(NAMES, c)) ? codes : null;
}

/** Cột này có dành cho nước đang tìm không; undefined = không chắc (nhãn không ghi mã rõ ràng hoặc không nhận ra nước), để cách khớp cũ quyết */
export function labelServes(destZone: string, country: string): boolean | undefined {
  const codes = labelCountryCodes(destZone);
  if (!codes) return undefined;
  const code = countryCodeOf(country) ?? countryCodeOf(englishCountryName(country));
  return code ? codes.includes(code) : undefined;
}

/** Tên nước tiếng Việt → tên tiếng Anh như trong bảng vùng của hãng (tên nước châu Âu đã có ở europe.ts) */
const VI_TO_EN: Record<string, string> = {
  'mỹ': 'USA', 'hoa kỳ': 'USA',
  'anh': 'United Kingdom', 'vương quốc anh': 'United Kingdom', 'anh quốc': 'United Kingdom',
  'úc': 'Australia',
  'nhật': 'Japan', 'nhật bản': 'Japan',
  'hàn quốc': 'Korea', 'trung quốc': 'China', 'đài loan': 'Taiwan', 'hồng kông': 'Hong Kong',
  'thái lan': 'Thailand', 'ấn độ': 'India', 'campuchia': 'Cambodia', 'lào': 'Laos', 'ma cao': 'Macau',
  'nga': 'Russia', 'thổ nhĩ kỳ': 'Turkey', 'mã lai': 'Malaysia', 'miến điện': 'Myanmar', 'tân tây lan': 'New Zealand',
  // Gõ không dấu
  'ma lai': 'Malaysia', 'mien dien': 'Myanmar', 'lao': 'Laos', 'thai lan': 'Thailand', 'trung quoc': 'China',
};

/** Chữ Sales gõ, đổi tên tiếng Việt sang tên tiếng Anh để tra bảng vùng; không nhận ra thì giữ nguyên */
export function englishCountryName(input: string): string {
  const key = plain(input);
  return has(VI_TO_EN, key) ? VI_TO_EN[key] : input;
}
