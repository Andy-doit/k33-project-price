/**
 * Tin nhắn báo giá gửi khách (Zalo/Email) từ màn so sánh. Máy chủ dựng sẵn để giá bị chặn
 * thì không có nội dung nào để copy.
 */
import { AREA_NOTE, publicCommodity, publicDeliveryScope, publicDeliveryTime, publicServiceName } from './customer-view';
import { REDUCED_VAT_RATE, REDUCED_VAT_UNTIL } from '@domain/vat-policy';

/** Báo giá gửi khách giữ giá trong 7 ngày, không quá ngày hết hạn của bảng giá đại lý. */
export const QUOTE_VALID_DAYS = 7;

/** Cảnh báo cho biết giá đang THIẾU khoản nào so với file gốc */
export const MISSING_COST_CODES = [
  'HELD_SURCHARGES_NOT_CHARGED',
  'UNREAD_FEE_TEXT',
  'UNREAD_FEE_CELLS',
  'DIM_NOT_CHECKED',
  'DESTINATION_UNCONFIRMED',
  'REMOTE_AREA_UNCHECKED',
  'MANDATORY_FEE_NOT_CHARGED',
  'WEIGHT_BOUNDARY_AMBIGUOUS',
  'FLUCTUATION_FEE_NOT_INCLUDED',
  'TRUCKING_FEE_NOT_INCLUDED',
];

export interface MessageOption {
  partner_name?: string;
  sheet_name?: string;
  dest_zone?: string;
  service_name?: string;
  chargeable_weight_kg: number;
  currency: string;
  sell_price: number | null;
  level3_final_allin: number | null;
  assumptions?: Array<{ code: string }>;
  /** Ngày hết hạn bảng giá đại lý (YYYY-MM-DD), null nếu file không ghi */
  price_list_valid_to?: string | null;
  /** "Gồm VAT 8%" … (vatNote): giá cộng VAT giảm tạm thời thì hạn phiếu dừng ở ngày hết mức giảm */
  vat_note?: string | null;
  /** Nơi nhận hàng đã nhận ra từ tên file / tiêu đề bảng (TP.HCM, Hà Nội) */
  origin?: string | null;
}

export interface MessageRequest {
  country?: string;
  destinationZip?: string;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  requireVat?: boolean;
  /** Ngày lập báo giá (YYYY-MM-DD) */
  today?: string;
}

/** Ngày hôm nay theo giờ Việt Nam: hàm nằm ở domain, giữ export ở đây cho chỗ đang dùng */
export { vnToday } from '@domain/vn-date';

const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function quoteValidUntil(today: string, priceListValidTo?: string | null, vatNote?: string | null): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + QUOTE_VALID_DAYS);
  const week = d.toISOString().slice(0, 10);
  const listEnd = priceListValidTo?.slice(0, 10);
  const capped = listEnd && listEnd < week ? listEnd : week;
  // Giá đã cộng VAT 8% (mức giảm tạm thời): phiếu không hứa giá này sau ngày hết mức giảm,
  // vì hàng gửi sau ngày đó máy khóa giá 8% chờ Ops xác nhận VAT mới (F240)
  const reducedVat = new RegExp(`^Gồm VAT ${REDUCED_VAT_RATE}%$`).test(vatNote ?? '');
  return reducedVat && today <= REDUCED_VAT_UNTIL && capped > REDUCED_VAT_UNTIL ? REDUCED_VAT_UNTIL : capped;
}

export function buildCustomerMessage(option: MessageOption, all: MessageOption[], request: MessageRequest): string {
  const price = option.sell_price ?? option.level3_final_allin;
  const unit = option.currency === 'VND' ? 'đ' : option.currency || '(chưa rõ loại tiền)';
  const country = request.country?.trim();
  const zip = request.destinationZip?.trim();
  const missing = [
    !country && 'nước nhận',
    !zip && 'mã bưu chính',
    !(request.lengthCm && request.widthCm && request.heightCm) && 'kích thước kiện',
  ].filter((v): v is string => Boolean(v));
  // Cùng một bảng còn dòng giá cho khu vực / loại hàng khác
  const areaOnly = all.some(
    (o) => o.partner_name === option.partner_name && o.sheet_name === option.sheet_name && o.dest_zone !== option.dest_zone,
  );
  const deliveryTime = publicDeliveryTime(option.dest_zone);
  const scope = publicDeliveryScope([option.dest_zone, option.sheet_name, option.service_name]);
  const commodity = publicCommodity(option.dest_zone);
  // Ghi VAT theo giá thật (vatNote của lựa chọn): file ghi giá đã gồm VAT thì bỏ tick "Xuất hóa đơn VAT"
  // cũng không trừ được VAT ra, nên không được báo khách "Chưa VAT" (F293)
  const vatIncluded = option.vat_note ? option.vat_note !== 'Chưa gồm VAT' : request.requireVat !== false;

  return [
    '[K33 EXPRESS — BÁO GIÁ VẬN CHUYỂN]',
    `• Dịch vụ: ${publicServiceName([option.dest_zone, option.sheet_name, option.service_name])}`,
    scope ? `• Hình thức: ${scope}` : null,
    option.origin ? `• Nhận hàng tại: kho ${option.origin}` : null,
    commodity ? `• Loại hàng áp dụng: ${commodity}` : null,
    deliveryTime ? `• Thời gian: ${deliveryTime}` : null,
    `• Trọng lượng tính cước: ${option.chargeable_weight_kg.toLocaleString('vi-VN', { maximumFractionDigits: 3 })} kg`,
    country ? `• Quốc gia nhận: ${country}` : null,
    zip ? `• Mã bưu chính: ${zip}` : null,
    `• Tổng cước (${vatIncluded ? 'Đã gồm VAT' : 'Chưa VAT'}): ${
      price ? `${price.toLocaleString('vi-VN')} ${unit}` : 'Liên hệ'
    }`,
    missing.length > 0 ? `• GIÁ TẠM TÍNH: có thể thay đổi sau khi có ${missing.join(', ')}.` : null,
    areaOnly ? `• ${AREA_NOTE}` : null,
    (option.assumptions ?? []).some((a) => MISSING_COST_CODES.includes(a.code))
      ? '• Chưa gồm phụ phí phát sinh theo hàng hóa, kích thước và địa chỉ nhận (nếu có)'
      : null,
    request.today ? `• Báo giá có hiệu lực đến: ${ddmmyyyy(quoteValidUntil(request.today, option.price_list_valid_to, option.vat_note))}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}
