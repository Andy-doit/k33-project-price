/**
 * Gom kết quả so sánh thành "top dịch vụ": một dịch vụ chỉ chiếm một dòng dù file có nhiều
 * vùng giá, và đường bay không xếp chung với đường biển.
 */
import type { CompareQuoteOption } from '@/types/pricing';

export type TransportMode = 'AIR' | 'SEA' | 'ROAD';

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
const ROAD = new RegExp(`(^|[^${LETTERS}])(TRUCK|TRUCKING|ĐƯỜNG BỘ)(?![${LETTERS}])`, 'i');
const SEA = new RegExp(`(^|[^${LETTERS}])(SEA|ĐƯỜNG BIỂN)(?![${LETTERS}])`, 'i');
/** Phần chữ chỉ vùng giá: bỏ đi thì còn lại tên dịch vụ */
const ZONE_WORDS = /(zip\s*code|zipcode)[\s\d,]*|remote\s*\d*|metro|ngoài\s*cali|bang\s*cali|cali|các\s*bang\s*còn\s*lại|zone\s*[\w/-]+|\d+\s*-\s*\d+\s*(?:ngày|days?)|ups\s*ground|delivery\s*by\s*toll|\d+\s*-\s*\d+\s*kgs?\s*\/\s*kiện|(?<![a-z])usa(?![a-z])/gi;

const priceOf = (o: CompareQuoteOption) => o.sell_price ?? o.level3_final_allin;

export const transportMode = (o: CompareQuoteOption): TransportMode => {
  // Sales không nhận tên sheet: máy chủ gửi sẵn đường vận chuyển
  if (o.transport_mode) return o.transport_mode;
  const text = `${o.sheet_name ?? ''} ${o.dest_zone ?? ''}`.normalize('NFC');
  return SEA.test(text) ? 'SEA' : ROAD.test(text) ? 'ROAD' : 'AIR';
};

/** Cột "Dịch vụ 3-5 ngày": số ngày là tên dịch vụ, không phải vùng giá */
const TIER = /^\s*dịch vụ(?=[\s:–-]|\d)[^·]*?(\d+\s*[-–]\s*\d+)\s*(?:ngày|days?)/i;

function serviceKey(o: CompareQuoteOption): string {
  const tier = TIER.exec((o.dest_zone ?? '').normalize('NFC'))?.[1]?.replace(/\s+/g, '') ?? '';
  const name = (o.dest_zone ?? '').normalize('NFC').replace(ZONE_WORDS, ' ').replace(new RegExp(`[^${LETTERS}]+`, 'g'), ' ').trim().toLowerCase();
  // Người không xem giá vốn không có mã nhà cung cấp: gom theo tên dịch vụ công khai
  return [o.partner_id ?? o.service_name, o.sheet_name ?? '', name, tier, o.currency].join('|');
}

/** Việc lọc theo ZIP do máy chủ làm: phương án không phục vụ ZIP trả về is_quotable = false */
export function topServices(options: CompareQuoteOption[], limit = 4): Record<TransportMode, ServiceGroup[]> {
  const groups = new Map<string, ServiceGroup>();
  for (const option of options) {
    const price = priceOf(option);
    if (!option.is_quotable || price === null || price === undefined) continue;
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
    ROAD: ordered.filter((g) => g.mode === 'ROAD').slice(0, limit),
  };
}
