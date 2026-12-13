/**
 * Loại hàng nào chọn được cho dịch vụ đang báo giá. Phải khớp `matchesPricingRuleScope` ở backend:
 * liệt kê khoản hệ thống không áp thì người dùng chọn xong chỉ thấy giá bị khóa.
 */
interface Commodity {
  partner_id: string;
  commodity_code: string | null;
  source_sheet_name?: string | null;
  tiers_json?: string | null;
}

interface Service {
  partner_id?: string;
  service_name?: string;
  carrier_code?: string;
  source_sheet_name?: string;
}

/** Sheet phụ phí/phụ thu riêng áp cho mọi sheet cước của đại lý. */
const SURCHARGE_SHEET = /ph[uụ]\s*(?:ph[ií]|thu)|surcharge|pppx|xu[aấ]t\s*hq/i;
const CARRIERS = ['ups', 'dhl', 'fedex'];

const norm = (value?: string | null) => (value || '').normalize('NFC').toLowerCase();

function appliesToSheet(ruleSheet: string, service: Service): boolean {
  const sheet = norm(service.source_sheet_name);
  if (!ruleSheet || ruleSheet === sheet) return true;
  if (!SURCHARGE_SHEET.test(ruleSheet)) return false;
  const carrier = CARRIERS.find((c) => new RegExp(`\\b${c}\\b`).test(ruleSheet));
  return !carrier || norm(service.carrier_code) === carrier || new RegExp(`\\b${carrier}\\b`).test(sheet);
}

function transportModeOf(tiersJson?: string | null): string | undefined {
  if (!tiersJson) return undefined;
  try {
    return (JSON.parse(tiersJson) as { transportMode?: string }).transportMode;
  } catch {
    return undefined;
  }
}

export function applicableCommodities<T extends Commodity>(list: T[], service?: Service): T[] {
  if (!service) return list;
  const isSea = /\bsea\b|đường\s*biển/i.test(norm(`${service.source_sheet_name || ''} ${service.service_name || ''}`));
  const sheet = norm(service.source_sheet_name);
  // Mã phụ thu lặp giữa các sheet: giữ một mục cho mỗi mã, ưu tiên sheet của dịch vụ đang chọn
  const byCode = new Map<string, T>();
  for (const item of list) {
    if (service.partner_id && item.partner_id !== service.partner_id) continue;
    const ruleSheet = norm(item.source_sheet_name);
    if (!appliesToSheet(ruleSheet, service)) continue;
    const mode = transportModeOf(item.tiers_json);
    if (mode === 'SEA' && !isSea) continue;
    if (mode === 'AIR' && isSea) continue;
    // Bảng phụ thu chung không ghi đường vận chuyển thì coi là cho đường bay
    if (!item.tiers_json && isSea && ruleSheet !== sheet) continue;
    const key = `${item.partner_id}_${item.commodity_code}`;
    if (!byCode.has(key) || ruleSheet === sheet) byCode.set(key, item);
  }
  return Array.from(byCode.values());
}
