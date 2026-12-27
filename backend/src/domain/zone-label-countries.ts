/**
 * Cột giá đa vùng có ghi mã nước sau số vùng ("Zone 1- HK", "Zone 3-JP/CN/TW/KR", "Zone 6-DE/FR/NL/IT/GB"):
 * đại lý chỉ báo giá cho đúng các nước đó, dù bảng vùng của hãng xếp nước khác cùng zone.
 */

/** Mã nước → các cách gọi (tiếng Anh, tiếng Việt) Sales hay gõ */
const NAMES: Record<string, string[]> = {
  HK: ['hong kong', 'hongkong', 'hồng kông', 'hong kong sar'],
  SG: ['singapore'],
  JP: ['japan', 'nhật', 'nhật bản'],
  CN: ['china', 'trung quốc', 'china mainland'],
  TW: ['taiwan', 'đài loan'],
  KR: ['korea', 'south korea', 'korea, south', 'hàn quốc'],
  MO: ['macau', 'macao', 'ma cao'],
  TH: ['thailand', 'thái lan'],
  MY: ['malaysia'],
  ID: ['indonesia'],
  PH: ['philippines', 'phi-líp-pin'],
  IN: ['india', 'ấn độ'],
  KH: ['cambodia', 'campuchia'],
  LA: ['laos', 'lào'],
  US: ['usa', 'united states', 'u.s.a', 'mỹ', 'hoa kỳ'],
  CA: ['canada'],
  MX: ['mexico'],
  AU: ['australia', 'úc'],
  NZ: ['new zealand'],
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
  MM: ['myanmar', 'miến điện'],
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

const LABEL = /(?<![\p{L}\d])zone\s*\d{1,2}[a-z]?\s*[-–—]\s*([a-z]{2}(?:\s*[/,&]\s*[a-z]{2})*)(?![\p{L}\d])([\s\S]*)$/iu;

/** Chữ báo còn nước khác ngoài các mã đã ghi */
const OPEN_WORD = /^(?:others?|and others|etc|rest|khác|còn lại|các nước)/iu;
/** Tên nước đầy đủ từ 4 chữ trở lên: "áo", "ý", "anh" trong chữ thường không bị hiểu là tên nước */
const FULL_NAMES = Object.values(NAMES).flat().filter((name) => name.length >= 4);
const startsWithCountry = (text: string) => {
  const t = plain(text);
  return FULL_NAMES.some((name) => new RegExp(`^${escape(name)}(?![\\p{L}\\d])`, 'u').test(t));
};

/**
 * Sau danh sách mã còn nước khác thì danh sách chưa đóng: "…/Others", ", các nước khác", "…", ", Macau", "-KR",
 * hoặc thêm mã viết hoa cách bằng dấu cách ("JP CN"). Chữ thường ("in USD", "AT COST", ", gửi từ HN") không tính.
 */
function openList(rest: string): boolean {
  if (/^\s*(?:\.\.\.|…)/u.test(rest) || /^\s+and others/iu.test(rest)) return true;
  const sep = /^\s*[/,&\-–—]\s*([\s\S]*)$/u.exec(rest);
  if (sep) {
    const next = sep[1];
    const code = /^([A-Z]{2})(?![\p{L}\d])/u.exec(next);
    return OPEN_WORD.test(next) || Boolean(code && has(NAMES, code[1])) || startsWithCountry(next);
  }
  const word = /^\s+([A-Z]{2})(?=$|\s*[/,&]|\s+[A-Z]{2}(?![\p{L}\d]))/u.exec(rest);
  return Boolean(word && has(NAMES, word[1]));
}

/** Các mã nước ghi trên nhãn cột; null nếu nhãn không ghi, có chữ không phải mã nước đã biết, hoặc danh sách chưa đóng ("DE/FR/Others") */
export function labelCountryCodes(destZone: string): string[] | null {
  const hit = LABEL.exec(destZone.normalize('NFC'));
  if (!hit) return null;
  if (openList(hit[2])) return null;
  const codes = hit[1].split(/\s*[/,&]\s*/).map((c) => c.trim().toUpperCase());
  return codes.every((c) => has(NAMES, c)) ? codes : null;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Tên sheet có nhắc nước nào trong các mã này không: chính mã viết hoa đứng riêng ("CHINA/HK/TW"), hoặc tên nước từ 4 chữ */
export function sheetMentionsCodes(sheetName: string, codes: string[]): boolean {
  const raw = sheetName.normalize('NFC');
  const text = plain(sheetName);
  const word = (name: string) => new RegExp(`(?<![\\p{L}\\d])${escape(name)}(?![\\p{L}\\d])`, 'u');
  return codes.some((c) => word(c).test(raw) || (has(NAMES, c) ? NAMES[c] : []).some((name) => name.length >= 4 && word(name).test(text)));
}

/**
 * Cột này có dành cho nước đang tìm không; undefined = nhãn không ghi mã nước, để cách khớp cũ quyết.
 * Nhãn đã ghi rõ các nước mà không nhận ra nước đang tìm thì không lấy cột (thà thiếu lựa chọn hơn báo giá cột của nước khác).
 */
export function labelServes(destZone: string, country: string): boolean | undefined {
  const codes = labelCountryCodes(destZone);
  if (!codes) return undefined;
  const code = countryCodeOf(country);
  return code ? codes.includes(code) : false;
}

/** Tên nước tiếng Việt → tên tiếng Anh như trong bảng vùng của hãng (tên nước châu Âu đã có ở europe.ts) */
const VI_TO_EN: Record<string, string> = {
  'mỹ': 'USA', 'hoa kỳ': 'USA',
  'anh': 'United Kingdom', 'vương quốc anh': 'United Kingdom', 'anh quốc': 'United Kingdom',
  'úc': 'Australia',
  'nhật': 'Japan', 'nhật bản': 'Japan',
  'hàn quốc': 'Korea', 'trung quốc': 'China', 'đài loan': 'Taiwan', 'hồng kông': 'Hong Kong',
  'thái lan': 'Thailand', 'ấn độ': 'India', 'campuchia': 'Cambodia', 'lào': 'Laos', 'ma cao': 'Macau',
};

/** Chữ Sales gõ, đổi tên tiếng Việt sang tên tiếng Anh để tra bảng vùng; không nhận ra thì giữ nguyên */
export function englishCountryName(input: string): string {
  const key = plain(input);
  return has(VI_TO_EN, key) ? VI_TO_EN[key] : input;
}
