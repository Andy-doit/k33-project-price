/** Số tiền kèm đúng đơn vị. Không biết loại tiền thì nói ra, không tự coi là đồng. */
export function formatAmount(value: number, currency: string | null | undefined): string {
  const unit = currency === 'VND' ? 'đ' : currency || '(chưa rõ loại tiền)';
  return `${value.toLocaleString('vi-VN')} ${unit}`;
}

/**
 * Đọc số tiền gõ tay theo kiểu Việt Nam: "25.000" và "25,000" là hai mươi lăm nghìn, "5,5" là năm rưỡi.
 * parseFloat đọc "25.000" thành 25 nên không dùng cho tiền. Không đọc được thì trả NaN.
 */
export function parseMoney(text: string): number {
  const raw = text.replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw)) return Number(raw.replace(/\./g, '').replace(',', '.'));
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw)) return Number(raw.replace(/,/g, ''));
  return /^\d+([.,]\d+)?$/.test(raw) ? Number(raw.replace(',', '.')) : NaN;
}

/**
 * Tiền ngoại tệ gõ tay "4.500" hay "4,125": một dấu tách và đúng 3 chữ số sau thì không rõ là hàng nghìn
 * hay số lẻ (đọc kiểu Việt ra 4500, 4125). Không đoán: trả câu hỏi lại kèm cách gõ không còn mơ hồ, rõ thì trả null.
 * Tiền đồng không có số lẻ nên "25.000" luôn là hai mươi lăm nghìn.
 */
export function ambiguousForeignAmount(text: string, currency: string | null | undefined): string | null {
  const raw = text.replace(/\s/g, '');
  if (currency === 'VND' || !/^\d{1,3}[.,]\d{3}$/.test(raw)) return null;
  const unit = currency || '(chưa rõ loại tiền)';
  const thousands = Number(raw.replace(/[.,]/, ''));
  const decimal = Number(raw.replace(',', '.'));
  const decimalShown = decimal.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
  // "4,125" vẫn mơ hồ: thêm một số 0 ("4,1250") để chắc là số lẻ
  const decimalTyped = /^\d{1,3},\d{3}$/.test(decimalShown) ? `${decimalShown}0` : decimalShown;
  return `"${text.trim()} ${unit}" chưa rõ là ${thousands} hay ${decimalShown} ${unit}. Gõ ${thousands} nếu là ${thousands} ${unit}, hoặc ${decimalTyped} nếu là số lẻ.`;
}

/**
 * Tỷ lệ % gõ tay: "8,5" và "8.5" đều là tám rưỡi. Ô số của trình duyệt bỏ dấu phẩy ("8,5" thành 85)
 * nên ô % dùng ô chữ và đọc bằng hàm này. Trống hoặc sai trả null.
 */
export function parsePercent(text: string): number | null {
  const raw = text.trim();
  if (!/^\d+([.,]\d+)?$/.test(raw)) return null;
  return Number(raw.replace(',', '.'));
}

/**
 * Cộng % rồi làm tròn tới `decimals` số lẻ (đồng: 0, ngoại tệ: 2), cùng cách máy chủ tính.
 * Tính `x * (100 + p) / 100` và khử sai số dấu phẩy động trước khi làm tròn:
 * 1.666.650 × 1,15 bằng đúng 1.916.647,5 (làm tròn 1.916.648), không phải 1.916.647,4999… (thiếu 1 đ).
 */
export function addPercent(value: number, percent: number, decimals = 0): number {
  const f = 10 ** decimals;
  const scaled = Number((((value * (100 + percent)) / 100) * f).toPrecision(15));
  return Math.round(scaled) / f;
}

/** Số lẻ khi làm tròn tiền: đồng làm tròn tới đồng, ngoại tệ giữ 2 số lẻ. */
export const moneyDecimals = (currency: string | null | undefined): number => (currency && currency !== 'VND' ? 2 : 0);

export const SURCHARGE_UNITS: Record<string, string> = { PER_SHIPMENT: '/lô', PER_KG: '/kg', PER_PACKAGE: '/kiện', PER_ITEM: '/món, chai, cái' };

/** Số % viết kiểu Việt Nam: 12,3 (không phải 12.3). Không phải số thì trả "—". */
export function percentNumber(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
}

/** Tỷ lệ % kèm dấu: "12,3%". Không phải số thì trả "—". */
export function formatPercent(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${percentNumber(value)}%` : '—';
}

/**
 * Mức phụ phí kèm đơn vị: "15 AUD/lô", "2.000 đ/kg", "40.000 đ/kiện", "5%". Không rõ loại tiền thì nói rõ,
 * không mặc định là đồng; đơn vị lạ thì ghi nguyên mã, không đoán là "lô".
 */
export function formatSurcharge(amount: number, unit: string | null | undefined, currency: string | null | undefined): string {
  if (unit === 'PERCENT') return `${amount.toLocaleString('vi-VN')}%`;
  const per = unit ? SURCHARGE_UNITS[unit] ?? ` (${unit})` : '/lô';
  return `${formatAmount(amount, currency)}${per}`;
}

/** Như formatSurcharge, kèm mức tối thiểu nếu file có ghi: "50.000 đ/kg, tối thiểu 300.000 đ". */
export function formatSurchargeWithMin(
  amount: number,
  unit: string | null | undefined,
  currency: string | null | undefined,
  min: number | null | undefined,
): string {
  const money = formatSurcharge(amount, unit, currency);
  return typeof min === 'number' && min > 0 ? `${money}, tối thiểu ${formatAmount(min, currency)}` : money;
}
