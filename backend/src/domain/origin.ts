/**
 * Nơi gửi hàng ghi trong tên file đại lý ("HAN-FWD-KANGO…", "HCM-FWD-KANGO…").
 * Cùng đại lý, cùng sheet nhưng khác nơi gửi là hai bảng giá độc lập. Không ghi rõ thì không đoán.
 */
export type Origin = 'HAN' | 'HCM';

const PATTERNS: Array<[Origin, RegExp]> = [
  ['HAN', /(?<![\p{L}])(?:HAN|HN|HÀ\s*NỘI|HA\s*NOI)(?![\p{L}])/iu],
  ['HCM', /(?<![\p{L}])(?:HCM|SGN|HỒ\s*CHÍ\s*MINH|SÀI\s*GÒN)(?![\p{L}])/iu],
];

export const ORIGIN_LABEL: Record<Origin, string> = { HAN: 'Hà Nội', HCM: 'TP.HCM' };

export function originOf(filename: string | null | undefined): Origin | null {
  const name = (filename || '').normalize('NFC');
  const found = PATTERNS.filter(([, pattern]) => pattern.test(name));
  return found.length === 1 ? found[0][0] : null;
}

/** Chèn nơi gửi ngay sau mã đại lý, giữ nguyên đuôi mã (engine nhận kênh theo đuôi). */
export function serviceCodeWithOrigin(serviceCode: string, partnerId: string, origin: Origin | null): string {
  if (!origin) return serviceCode;
  const prefix = `${partnerId}_`;
  return serviceCode.startsWith(prefix)
    ? `${prefix}${origin}_${serviceCode.slice(prefix.length)}`
    : `${origin}_${serviceCode}`;
}

export function destZoneWithOrigin(destZone: string, origin: Origin | null): string {
  return origin ? `${destZone} · gửi từ ${ORIGIN_LABEL[origin]}` : destZone;
}
