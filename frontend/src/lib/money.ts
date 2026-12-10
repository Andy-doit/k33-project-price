/** Số tiền kèm đúng đơn vị. Không biết loại tiền thì nói ra, không tự coi là đồng. */
export function formatAmount(value: number, currency: string | null | undefined): string {
  const unit = currency === 'VND' ? 'đ' : currency || '(chưa rõ loại tiền)';
  return `${value.toLocaleString('vi-VN')} ${unit}`;
}
