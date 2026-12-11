/**
 * Gom kết quả so sánh thành "top dịch vụ": một dịch vụ chỉ chiếm một dòng dù file có nhiều
 * vùng giá, và đường bay không xếp chung với đường biển.
 */
import { publicServiceName } from '@/lib/public-quote';
import type { CompareQuoteOption } from '@/types/pricing';

export type TransportMode = 'AIR' | 'SEA';

export interface ServiceGroup {
  key: string;
  mode: TransportMode;
  currency: string;
  min: number;
  max: number;
  /** Phương án rẻ nhất trong nhóm */
  best: CompareQuoteOption;
  zones: number;
}

/** Chữ cái Latin kể cả có dấu tiếng Việt */
const LETTERS = 'A-Za-zÀ-ỹ';
const SEA = new RegExp(`(^|[^${LETTERS}])(SEA|ĐƯỜNG BIỂN)(?![${LETTERS}])`, 'i');
/** Phần chữ chỉ vùng giá: bỏ đi thì còn lại tên dịch vụ */
const ZONE_WORDS = /(zip\s*code|zipcode)[\s\d,]*|remote\s*\d*|metro|ngoài\s*cali|bang\s*cali|cali|các\s*bang\s*còn\s*lại|zone\s*[\w/-]+|\d+\s*-\s*\d+\s*(?:ngày|days?)|ups\s*ground|delivery\s*by\s*toll|\d+\s*-\s*\d+\s*kgs?\s*\/\s*kiện|(?<![a-z])usa(?![a-z])/gi;

const priceOf = (o: CompareQuoteOption) => o.sell_price ?? o.level3_final_allin;

export const transportMode = (o: CompareQuoteOption): TransportMode =>
  SEA.test(`${o.sheet_name ?? ''} ${o.dest_zone ?? ''}`.normalize('NFC')) ? 'SEA' : 'AIR';

/** Mã bưu chính Mỹ 90000–96199 là bang California. Chỉ loại khi chữ trong file nói rõ vùng. */
export function servesZip(destZone: string, region: string, zip: string): boolean {
  const code = zip.trim();
  if (!code) return true;
  const zone = destZone.normalize('NFC');
  const list = /zip\s*code\s*((?:\d+\s*,?\s*)+)/i.exec(zone);
  if (list) return list[1].split(/[\s,]+/).filter(Boolean).some((prefix) => code.startsWith(prefix));
  if (region !== 'USA' || !/^\d{5}/.test(code)) return true;
  const california = Number(code.slice(0, 3)) >= 900 && Number(code.slice(0, 3)) <= 961;
  if (/ngoài\s*cali|các\s*bang\s*còn\s*lại/i.test(zone)) return !california;
  return /cali/i.test(zone) ? california : true;
}

function serviceKey(o: CompareQuoteOption): string {
  const name = (o.dest_zone ?? '').normalize('NFC').replace(ZONE_WORDS, ' ').replace(new RegExp(`[^${LETTERS}]+`, 'g'), ' ').trim().toLowerCase();
  return [o.partner_id, o.sheet_name ?? '', publicServiceName([o.dest_zone, o.sheet_name]), name, o.currency].join('|');
}

export function topServices(options: CompareQuoteOption[], zip: string, limit = 4): Record<TransportMode, ServiceGroup[]> {
  const groups = new Map<string, ServiceGroup>();
  for (const option of options) {
    const price = priceOf(option);
    if (!option.is_quotable || price === null || price === undefined) continue;
    if (!servesZip(option.dest_zone ?? '', option.region, zip)) continue;
    const key = serviceKey(option);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { key, mode: transportMode(option), currency: option.currency, min: price, max: price, best: option, zones: 1 });
      continue;
    }
    group.zones += 1;
    if (price < group.min) [group.min, group.best] = [price, option];
    group.max = Math.max(group.max, price);
  }
  // Không so tiền khác loại với nhau: VND trước, ngoại tệ xếp sau
  const ordered = Array.from(groups.values()).sort(
    (a, b) => Number(a.currency !== 'VND') - Number(b.currency !== 'VND') || a.min - b.min,
  );
  return {
    AIR: ordered.filter((g) => g.mode === 'AIR').slice(0, limit),
    SEA: ordered.filter((g) => g.mode === 'SEA').slice(0, limit),
  };
}
