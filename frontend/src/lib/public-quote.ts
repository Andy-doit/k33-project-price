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

/** Giống backend customer-view: chỉ nhận hai cụm chữ đã biết; thấy cả hai thì không kết luận. */
export function publicDeliveryScope(texts: Array<string | null | undefined>): string | null {
  const all = texts.filter(Boolean).join(' ').normalize('NFC');
  const warehouse = /KHO\s*[-–]\s*KHO/i.test(all);
  const door = /GIAO\s*TẬN\s*NƠI/i.test(all);
  if (warehouse === door) return null;
  return warehouse ? 'Kho đến kho' : 'Giao tận nơi';
}

/** Tên hiển thị của một phương án: hãng (nếu biết) + hình thức giao + loại hàng (texts[0] là tên vùng). */
export function publicOptionTitle(texts: Array<string | null | undefined>): string {
  return [publicServiceName(texts), publicDeliveryScope(texts), publicCommodity(texts[0])].filter(Boolean).join(' · ');
}

const COMMODITIES: Array<[RegExp, string]> = [
  [/HÀNG\s*THƯỜNG/i, 'Hàng thường'],
  [/TẠP\s*H(?:ÓA|OÁ|OA)/i, 'Tạp hóa'],
  [/THỰC\s*PHẨM\s*CHỨC\s*NĂNG|TPCN/i, 'Thực phẩm chức năng'],
  [/THỰC\s*PHẨM(?!\s*CHỨC)/i, 'Thực phẩm'],
  [/MỸ\s*PHẨM/i, 'Mỹ phẩm'],
  [/THUỐC/i, 'Thuốc'],
  [/CHẤT\s*LỎNG/i, 'Chất lỏng'],
  [/(?:^|[^A-Za-zÀ-ỹ])PIN(?![A-Za-zÀ-ỹ])/i, 'Hàng có pin'],
  [/ĐIỆN\s*TỬ/i, 'Hàng điện tử'],
  [/QUẦN\s*ÁO|THỜI\s*TRANG/i, 'Quần áo'],
  [/TÀI\s*LIỆU|DOCUMENT/i, 'Tài liệu'],
];

/**
 * Loại hàng của dòng giá (tên vùng trong file thường ghi "MỸ PHẨM", "TẠP HÓA-THỰC PHẨM").
 * Chỉ trả tên trong danh sách đã biết, không in nguyên chữ của file đại lý.
 */
export function publicCommodity(destZone: string | null | undefined): string | null {
  const text = (destZone || '').normalize('NFC');
  const found = COMMODITIES.filter(([re]) => re.test(text)).map(([, name]) => name);
  return found.length ? found.join(', ') : null;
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
