/**
 * Tin nhắn báo giá gửi khách (Zalo/Email) từ màn so sánh. Máy chủ dựng sẵn để giá bị chặn
 * thì không có nội dung nào để copy.
 */
import { AREA_NOTE, publicDeliveryTime, publicServiceName } from './customer-view';

/** Cảnh báo cho biết giá đang THIẾU khoản nào so với file gốc */
const MISSING_COST_CODES = [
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
}

export interface MessageRequest {
  country?: string;
  destinationZip?: string;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  requireVat?: boolean;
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

  return [
    '[K33 EXPRESS — BÁO GIÁ VẬN CHUYỂN]',
    `• Dịch vụ: ${publicServiceName([option.dest_zone, option.sheet_name, option.service_name])}`,
    deliveryTime ? `• Thời gian: ${deliveryTime}` : null,
    `• Trọng lượng tính cước: ${option.chargeable_weight_kg} kg`,
    country ? `• Quốc gia nhận: ${country}` : null,
    zip ? `• Mã bưu chính: ${zip}` : null,
    `• Tổng cước (${request.requireVat !== false ? 'Đã gồm VAT' : 'Chưa VAT'}): ${
      price ? `${price.toLocaleString('vi-VN')} ${unit}` : 'Liên hệ'
    }`,
    missing.length > 0 ? `• GIÁ TẠM TÍNH: có thể thay đổi sau khi có ${missing.join(', ')}.` : null,
    areaOnly ? `• ${AREA_NOTE}` : null,
    (option.assumptions ?? []).some((a) => MISSING_COST_CODES.includes(a.code))
      ? '• Chưa gồm phụ phí phát sinh theo hàng hóa, kích thước và địa chỉ nhận (nếu có)'
      : null,
  ]
    .filter(Boolean)
    .join('\n');
}
