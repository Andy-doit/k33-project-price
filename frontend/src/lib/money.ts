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
