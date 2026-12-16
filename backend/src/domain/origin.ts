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

/**
 * Nơi gửi ghi ở dòng tiêu đề bảng giá ("BẢNG BÁO GIÁ … ĐƯỜNG BIỂN HCM ĐI THÁI LAN").
 * Bỏ dòng địa chỉ văn phòng ("VP HCM: …", "VP Hà Nội: …") và ghi chú đánh số ("7. Hàng đi từ Hà Nội…"),
 * vì các dòng đó nêu cả hai nơi. Tiêu đề nêu cả hai nơi thì vẫn không đoán.
 */
export function originFromTitleLines(lines: string[]): Origin | null {
  const titles = lines
    .map((line) => line.normalize('NFC').replace(/\s+/g, ' ').trim())
    .filter((line) => /B[ÁA]O\s*GI[ÁA]|BẢNG\s*GIÁ|(?<![\p{L}])ĐI(?![\p{L}])/iu.test(line))
    .filter((line) => !/(?<![\p{L}])(?:VP|VĂN\s*PHÒNG|HOTLINE|WEBSITE|ĐỊA\s*CHỈ|KHO|CN|CHI\s*NHÁNH|TRỤ\s*SỞ)(?![\p{L}])/iu.test(line))
    .filter((line) => !/^\d+\s*[.)/]/.test(line));
  return titles.length ? originOf(titles.join(' | ')) : null;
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
