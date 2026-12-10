/**
 * Một tuyến giá có phục vụ nước người dùng đang tìm không.
 * Không chứng minh được thì không được xếp như thể đúng.
 */
const SINGLE_COUNTRY_REGIONS: Record<string, string[]> = {
  USA: ['usa', 'us', 'united states', 'america', 'mỹ', 'hoa kỳ'],
  UK: ['uk', 'united kingdom', 'great britain', 'england', 'anh'],
  AU: ['au', 'australia', 'úc'],
  NZ: ['nz', 'new zealand'],
  CANADA: ['canada', 'can', 'ca'],
};

export type DestinationMatch = 'OK' | 'UNCONFIRMED' | 'OTHER_COUNTRY';

const normalize = (text: string) => text.normalize('NFC').toLowerCase().trim();

function mentions(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}])${escaped}([^\\p{L}]|$)`, 'u').test(text);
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
