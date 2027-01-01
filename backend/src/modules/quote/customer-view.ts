/**
 * Nội dung phiếu báo giá GỬI KHÁCH: không có tên đại lý, mã dịch vụ nội bộ, địa chỉ ô Excel hay giá mua.
 * Khách thấy tên hãng vận chuyển (nếu xác định được), thời gian giao, các khoản bằng tên thương mại và tổng tiền.
 */

const CARRIERS: Array<[RegExp, string]> = [
  [/\bUPS(?![A-Z])/i, 'UPS'],
  [/\bDHL(?![A-Z])/i, 'DHL'],
  [/\bFED\s?EX(?![A-Z])/i, 'FedEx'],
  [/\bTNT(?![A-Z])/i, 'TNT'],
  [/\bTOLL(?![A-Z])/i, 'TOLL'],
  [/\bAUS?\s?POST(?![A-Z])/i, 'AUPOST'],
  [/\bARAMEX(?![A-Z])/i, 'Aramex'],
];

/** Phí giao nội địa ở nước đến: là phụ phí, không được xếp hạng như cước vận chuyển. */
export function isLocalDelivery(destZone: string | null | undefined): boolean {
  return /GIAO\s*NỘI\s*ĐỊA|LOCAL\s*TRUCKING/i.test((destZone || '').normalize('NFC'));
}

export const GENERIC_SERVICE_NAME = 'Chuyển phát quốc tế';

/** Chỉ lấy tên hãng trong danh sách đã biết — không bao giờ in nguyên chữ của file đại lý. */
export function publicServiceName(texts: Array<string | null | undefined>): string {
  for (const text of texts) {
    if (!text) continue;
    for (const [re, name] of CARRIERS) {
      if (re.test(text)) return name;
    }
  }
  return GENERIC_SERVICE_NAME;
}

export function publicDeliveryTime(text: string | null | undefined): string | null {
  const m = /(\d{1,2})\s*[-–]\s*(\d{1,2})\s*(?:ngày|days?)/i.exec((text || '').normalize('NFC'));
  return m ? `${m[1]}–${m[2]} ngày` : null;
}

/**
 * Kho đến kho hay giao tận nơi: khách phải biết, nếu không sẽ tưởng giá nào cũng giao đến nhà.
 * Chỉ nhận hai cụm chữ đã biết, không in chữ của file đại lý; thấy cả hai thì không kết luận.
 */
export function publicDeliveryScope(texts: Array<string | null | undefined>): string | null {
  const all = texts.filter(Boolean).join(' ').normalize('NFC');
  const warehouse = /KHO\s*[-–]\s*KHO/i.test(all);
  const door = /GIAO\s*TẬN\s*NƠI/i.test(all);
  if (warehouse === door) return null;
  return warehouse ? 'Kho đến kho' : 'Giao tận nơi';
}

export interface CustomerLine {
  label: string;
  /** null = đã nằm trong giá hoặc chưa xác nhận, xem note */
  amount: number | null;
  note: string | null;
}

const COMMODITIES: Array<[RegExp, string]> = [
  [/HÀNG\s*THƯỜNG/i, 'Hàng thường'],
  [/TẠP\s*H(?:ÓA|OÁ|OA)/i, 'Tạp hóa'],
  [/THỰC\s*PHẨM\s*CHỨC\s*NĂNG|TPCN/i, 'Thực phẩm chức năng'],
  [/THỰC\s*PHẨM(?!\s*CHỨC)/i, 'Thực phẩm'],
  [/MỸ\s*PHẨM/i, 'Mỹ phẩm'],
  [/THUỐC/i, 'Thuốc'],
  [/CHẤT\s*LỎNG/i, 'Chất lỏng'],
  [/(?<![\p{L}])PIN(?![\p{L}])/iu, 'Hàng có pin'],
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

/**
 * Câu hỏi có nêu loại hàng ("mỹ phẩm"): bỏ dòng giá riêng cho loại hàng khác (tạp hóa…).
 * Dòng không ghi loại hàng là giá chung nên giữ. Lọc xong không còn gì, hoặc không bỏ được dòng nào, thì không lọc.
 */
export function filterByAskedGoods<T extends { dest_zone: string }>(options: T[], askedText: string | null | undefined): { options: T[]; goods: string[] | null } {
  const asked = publicCommodity(askedText)?.split(', ') ?? [];
  if (asked.length === 0) return { options, goods: null };
  const kept = options.filter((o) => {
    const kinds = publicCommodity(o.dest_zone)?.split(', ') ?? [];
    return kinds.length === 0 || kinds.some((k) => asked.includes(k));
  });
  return kept.length > 0 && kept.length < options.length ? { options: kept, goods: asked } : { options, goods: null };
}

export const AREA_NOTE = 'Giá chỉ áp dụng cho một khu vực nhận hoặc loại hàng nhất định, cần xác nhận theo địa chỉ và hàng thực tế';

export interface CustomerView {
  service_name: string;
  /** Bảng giá còn dòng khác cho khu vực / loại hàng khác (tên khu vực là chữ của đại lý nên không in) */
  area_note: string | null;
  delivery_time: string | null;
  total: number | null;
  lines: CustomerLine[];
  /** Nước nhận người báo giá đã nhập; null khi chưa nhập (phiếu cũ cũng null) */
  destination_country: string | null;
  /** Kho nhận hàng ghi trong file đại lý (TP.HCM, Hà Nội); null khi file không ghi */
  origin: string | null;
  /** Ngày hết hiệu lực báo giá (YYYY-MM-DD), chốt lúc lập phiếu */
  valid_until: string | null;
  /** Còn phụ phí có thể phát sinh chưa cộng vào tổng */
  extra_costs_possible: boolean;
  /**
   * Tổng đã gồm VAT chưa, theo dòng VAT đã tính (không theo tick "Xuất hóa đơn VAT": file ghi giá đã gồm VAT
   * thì bỏ tick cũng không trừ VAT ra). null khi không có dòng VAT (F297)
   */
  vat_included: boolean | null;
}

interface StoredLine {
  code?: string;
  labelVi?: string;
  label_vi?: string;
  amount?: number;
  status?: string;
}

const ALL_IN_LABEL = 'Cước vận chuyển trọn gói';

const LABEL_BY_CODE: Record<string, string> = {
  BASE_FREIGHT: 'Cước vận chuyển',
  FUEL_SURCHARGE: 'Phụ phí xăng dầu',
  VAT: 'Thuế VAT',
};

/** Bỏ dấu rồi tách chữ: "Phụ phí Việt-Nhật" → phu, phi, viet, nhat */
const foldedWords = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Chữ chung của tên công ty: bỏ đi thì "Việt Nhật Express" vẫn nhận ra "Phụ phí Việt Nhật" */
const COMPANY_WORDS = new Set(['cong', 'ty', 'tnhh', 'co', 'ltd', 'jsc', 'corp', 'company', 'group', 'express', 'logistics', 'logistic', 'international', 'global', 'vn', 'vietnam']);

/** Tên đại lý viết liền, cả bản bỏ chữ chung của tên công ty; ngắn quá thì không dùng để khỏi che nhầm */
function partnerForms(names: string[]): string[] {
  const forms = names.flatMap((n) => {
    const words = foldedWords(n);
    return [words.join(''), words.filter((w) => !COMPANY_WORDS.has(w)).join('')];
  });
  return [...new Set(forms.filter((f) => f.length >= 3))];
}

/** Tên phụ phí có tên đại lý, so theo chữ đã bỏ dấu: vài chữ liền nhau ghép lại đúng bằng tên ("VIETNHAT" khớp "Việt Nhật") */
function namesPartner(label: string, forms: string[]): boolean {
  const words = foldedWords(label);
  for (let i = 0; i < words.length; i++) {
    let joined = '';
    for (let j = i; j < words.length; j++) {
      joined += words[j];
      if (forms.includes(joined)) return true;
      if (!forms.some((f) => f.startsWith(joined))) break;
    }
  }
  return false;
}

function lineLabel(line: StoredLine, hidden: string[], forms: string[]): string {
  const code = line.code || '';
  if (LABEL_BY_CODE[code]) return LABEL_BY_CODE[code];
  if (code.startsWith('VAT')) return LABEL_BY_CODE.VAT;
  // Tên phụ phí trong file thì giữ, trừ khi lẫn địa chỉ ô, tên sheet hoặc tên đại lý (cả khi viết có dấu)
  const name = (line.labelVi || line.label_vi || '').replace(/\([^)]*\)/g, '').trim();
  const lower = name.toLowerCase();
  const leaks = name.length > 60 || /sheet|ô\s?[A-Z]+\d+/i.test(name) || hidden.some((h) => h && lower.includes(h)) || namesPartner(name, forms);
  return name && !leaks ? name : 'Phụ phí khác';
}

/**
 * Phiếu khách chỉ có một số tiền: cước trọn gói = tổng khách trả (đã gồm lãi, phụ phí, VAT).
 * Không ghi tiền từng khoản: VAT hay phụ phí % tính trên giá mua, ghi ra là khách chia ngược ra được giá mua.
 */
export function buildCustomerView(input: {
  total: number | null;
  breakdown: StoredLine[];
  serviceTexts: Array<string | null | undefined>;
  /** Tên/mã đại lý không được phép xuất hiện trên phiếu. */
  hiddenNames?: string[];
  areaDependent?: boolean;
  country?: string | null;
  origin?: string | null;
  validUntil?: string | null;
  extraCostsPossible?: boolean;
}): CustomerView {
  const hidden = (input.hiddenNames ?? []).flatMap((n) => [n.toLowerCase(), n.split('_')[0].toLowerCase()]).filter((n) => n.length > 2);
  const forms = partnerForms(input.hiddenNames ?? []);
  const lines: CustomerLine[] = [];
  for (const line of input.breakdown) {
    // VAT của phí nhập tay đã nằm trong tổng, khách đã biết qua vat_included; không in thành dòng riêng
    if (line.code === 'BASE_FREIGHT' || line.code === 'TAX_VAT_MANUAL') continue;
    const amount = line.amount ?? 0;
    if ((line.status === 'CHARGED' && amount > 0) || line.status === 'INCLUDED') {
      lines.push({ label: lineLabel(line, hidden, forms), amount: null, note: 'Đã gồm trong cước' });
    } else if (line.status === 'UNKNOWN') {
      lines.push({ label: lineLabel(line, hidden, forms), amount: null, note: 'Chưa xác nhận' });
    }
  }
  const total = input.total;
  return {
    service_name: [publicServiceName(input.serviceTexts), publicDeliveryScope(input.serviceTexts), publicCommodity(input.serviceTexts[0])]
      .filter(Boolean)
      .join(' · '),
    area_note: input.areaDependent ? AREA_NOTE : null,
    delivery_time: input.serviceTexts.map(publicDeliveryTime).find(Boolean) ?? null,
    total,
    lines: [{ label: ALL_IN_LABEL, amount: total, note: null }, ...lines],
    destination_country: input.country?.trim() || null,
    origin: input.origin ?? null,
    valid_until: input.validUntil ?? null,
    extra_costs_possible: input.extraCostsPossible ?? false,
    vat_included: vatIncluded(input.breakdown),
  };
}

function vatIncluded(breakdown: StoredLine[]): boolean | null {
  const vat = breakdown.find((l) => l.code === 'TAX_VAT');
  if (!vat) return null;
  if (vat.status === 'INCLUDED' || vat.status === 'CHARGED') return true;
  if (vat.status === 'EXCLUDED') return false;
  return null;
}
