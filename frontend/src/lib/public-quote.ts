/** Chữ được phép đưa cho khách: chỉ tên hãng đã biết và thời gian giao, không in chữ trong file đại lý. */
const CARRIERS: Array<[RegExp, string]> = [
  [/\bUPS(?![A-Z])/i, 'UPS'],
  [/\bDHL(?![A-Z])/i, 'DHL'],
  [/\bFED\s?EX(?![A-Z])/i, 'FedEx'],
  [/\bTNT(?![A-Z])/i, 'TNT'],
  [/\bTOLL(?![A-Z])/i, 'TOLL'],
  [/\bAUS?\s?POST(?![A-Z])/i, 'AUPOST'],
  [/\bARAMEX(?![A-Z])/i, 'Aramex'],
];

export function publicServiceName(texts: Array<string | null | undefined>): string {
  for (const text of texts) {
    if (!text) continue;
    for (const [re, name] of CARRIERS) {
      if (re.test(text)) return name;
    }
  }
  return 'Chuyển phát quốc tế';
}

export function publicDeliveryTime(text: string | null | undefined): string | null {
  const m = /(\d{1,2})\s*[-–]\s*(\d{1,2})\s*(?:ngày|days?)/i.exec((text || '').normalize('NFC'));
  return m ? `${m[1]}–${m[2]} ngày` : null;
}

export const AREA_NOTE = 'Giá chỉ áp dụng cho một khu vực nhận hoặc loại hàng nhất định, cần xác nhận theo địa chỉ và hàng thực tế';

type PricedRow = { partner_name?: string; sheet_name?: string; dest_zone?: string };

/**
 * Cùng một bảng còn dòng giá cho khu vực / loại hàng khác. Tên khu vực là chữ trong file đại lý
 * nên không in cho khách, nhưng khách phải biết giá này không áp dụng cho mọi địa chỉ.
 */
export function dependsOnArea(option: PricedRow, all: PricedRow[]): boolean {
  return all.some(
    (o) => o.partner_name === option.partner_name && o.sheet_name === option.sheet_name && o.dest_zone !== option.dest_zone,
  );
}

export function isLocalDelivery(destZone: string | null | undefined): boolean {
  return /GIAO\s*NỘI\s*ĐỊA|LOCAL\s*TRUCKING/i.test((destZone || '').normalize('NFC'));
}
