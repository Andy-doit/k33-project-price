/**
 * Một tuyến giá có phục vụ nước người dùng đang tìm không.
 * Không chứng minh được thì không được xếp như thể đúng.
 */
const SINGLE_COUNTRY_REGIONS: Record<string, string[]> = {
  USA: ['usa', 'us', 'united states', 'america', 'mỹ', 'hoa kỳ'],
  UK: ['uk', 'united kingdom', 'great britain', 'england', 'anh'],
  AU: ['au', 'australia', 'úc'],
  NZ: ['nz', 'new zealand', 'tân tây lan'],
  CANADA: ['canada', 'can', 'ca'],
};

export type DestinationMatch = 'OK' | 'UNCONFIRMED' | 'OTHER_COUNTRY';

const normalize = (text: string) => text.normalize('NFC').toLowerCase().trim();

function mentions(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}])${escaped}([^\\p{L}]|$)`, 'u').test(text);
}

/** Cách gọi Việt và Anh của các nước hay có sheet riêng đứng tên nước */
const SHEET_COUNTRIES = [
  ['campuchia', 'cambodia'],
  ['lào', 'laos', 'lao'],
  ['thái lan', 'thailand', 'thai lan'],
  ['myanmar', 'miến điện', 'mien dien'],
  ['malaysia', 'mã lai', 'ma lai'],
  ['singapore'],
  ['indonesia'],
  ['philippines'],
  ['trung quốc', 'china', 'trung quoc'],
];

/** Bảng giá riêng một nước ghi tên nước ở tên sheet ("LAOS-TRUCK"), còn tên cột chỉ là loại hàng */
export function sheetNamesCountry(sheetName: string, country: string): boolean {
  const sheet = normalize(sheetName);
  // Hàng nhập về Việt Nam: chỉ nhận bảng đọc từ ảnh ghi đích là Việt Nam. Tên sheet Excel có chữ
  // "Việt Nam" thường là nơi gửi đi, không phải nơi đến.
  const vietnam = ['việt nam', 'vietnam', 'viet nam'];
  if (vietnam.includes(normalize(country))) return sheet.startsWith('ảnh') && vietnam.some((name) => mentions(sheet, name));
  const names = SHEET_COUNTRIES.find((group) => group.includes(normalize(country)));
  if (!names) return false;
  return names.some((name) => mentions(sheet, name));
}

export function destinationMatch(country: string, option: { regionCode: string; destZone: string }): DestinationMatch {
  const wanted = normalize(country);
  if (!wanted) return 'OK';
  // Bảng theo zone đã được tra bằng danh mục nước của chính nhà cung cấp
  if (option.regionCode === 'MULTI_ZONE') return 'OK';
  const home = Object.entries(SINGLE_COUNTRY_REGIONS).find(([, names]) => names.includes(wanted));
  if (home && option.regionCode === home[0]) return 'OK';
  const names = home ? home[1].filter((name) => name.length > 3 || name === 'uk' || name === 'mỹ') : [wanted];
  const zone = normalize(option.destZone);
  if (names.some((name) => mentions(zone, name))) return 'OK';
  return SINGLE_COUNTRY_REGIONS[option.regionCode] ? 'OTHER_COUNTRY' : 'UNCONFIRMED';
}

/** Danh sách đầu số ZIP ghi trong tên vùng, ví dụ "Zipcode 9 , 8" */
const ZIP_LIST = /zip\s*code\s*((?:\d+\s*,?\s*)+)/i;
const OUTSIDE_CALI = /ngoài\s*cali|các\s*bang\s*còn\s*lại/i;

export interface ZipZone {
  partnerId: string;
  sheetName: string;
  destZone: string;
  regionCode: string;
}

/** Bảng AIR US chỉ tính 900–935 là Cali (khớp bộ định tuyến kênh); nơi khác tính cả bang 900–961 */
export function isNorthCaliOutside(sheetName: string, zip: string): boolean {
  const head = Number(zip.trim().slice(0, 3));
  return sheetName.toUpperCase().trim() === 'AIR US' && /^\d{5}/.test(zip.trim()) && head >= 936 && head <= 961;
}

/** Độ dài đầu số khớp; null = vùng không phục vụ ZIP này; 0 = tên vùng không giới hạn theo đầu số */
function zipMatchLength(zone: ZipZone, zip: string): number | null {
  const text = zone.destZone.normalize('NFC');
  const list = ZIP_LIST.exec(text);
  if (list) {
    const hits = list[1].split(/[\s,]+/).filter((prefix) => prefix && zip.startsWith(prefix));
    return hits.length ? Math.max(...hits.map((prefix) => prefix.length)) : null;
  }
  if (zone.regionCode !== 'USA' || !/^\d{5}/.test(zip)) return 0;
  const head = Number(zip.slice(0, 3));
  const california = head >= 900 && head <= 961 && !isNorthCaliOutside(zone.sheetName, zip);
  if (OUTSIDE_CALI.test(text)) return california ? null : 0;
  return /cali/i.test(text) && !california ? null : 0;
}

/** Các vùng cùng dịch vụ chỉ khác nhau ở danh sách đầu số */
const zipFamily = (zone: ZipZone) =>
  [zone.partnerId, zone.sheetName, zone.destZone.normalize('NFC').replace(ZIP_LIST, '').trim()].join('|');

/**
 * Trả về hàm hỏi "vùng này có phục vụ ZIP không". Khi nhiều vùng anh em cùng khớp,
 * đầu số dài nhất thắng (90001 thuộc "90,91,92,93", không thuộc "9 , 8").
 */
export function zipFilter(zones: ZipZone[], zipInput: string | undefined): (zone: ZipZone) => boolean {
  const zip = (zipInput ?? '').trim();
  if (!zip) return () => true;
  const longest = new Map<string, number>();
  for (const zone of zones) {
    const length = zipMatchLength(zone, zip);
    if (length) longest.set(zipFamily(zone), Math.max(length, longest.get(zipFamily(zone)) ?? 0));
  }
  return (zone) => {
    const length = zipMatchLength(zone, zip);
    if (length === null) return false;
    return length === 0 || length === (longest.get(zipFamily(zone)) ?? length);
  };
}

export const zipNotServedMessage = (zip: string) =>
  `Kênh/vùng này không phục vụ ZIP ${zip.trim()}. Hãy chọn vùng giá đúng với ZIP đích.`;
