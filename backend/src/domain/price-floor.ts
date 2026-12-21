/**
 * Ô "nặng hơn mà rẻ hơn": báo giá tạm dùng giá mốc nhẹ hơn (giá sàn) cho tới khi Ops xác nhận "Đúng như file".
 * Xác nhận rồi thì dùng đúng giá file; bỏ xác nhận thì quay lại giá sàn. Dấu nằm ở ghi chú ô giá để báo giá đọc được.
 */
const PENDING = /\[PRICE_FLOOR:(\d+(?:\.\d+)?)\|PREV:([A-Z0-9]+)\]/;
const ACCEPTED = /\[PRICE_FLOOR_OK:(\d+(?:\.\d+)?)\|PREV:([A-Z0-9]+)\]/;

export function filePriceAccepted(footnote: string | null | undefined): boolean {
  return ACCEPTED.test(footnote || '');
}

/** Đổi dấu sàn trên ghi chú: accept = dùng giá file. Ô không có dấu sàn thì giữ nguyên. */
export function markFilePrice(footnote: string | null | undefined, accept: boolean): string | null {
  if (!footnote) return footnote ?? null;
  return accept
    ? footnote.replace(PENDING, '[PRICE_FLOOR_OK:$1|PREV:$2]')
    : footnote.replace(ACCEPTED, '[PRICE_FLOOR:$1|PREV:$2]');
}

/** Lý do "tạm áp sàn" trên dòng giá: bỏ khi đã xác nhận, thêm lại khi bỏ xác nhận. */
export function floorReasons(reasons: string[], footnote: string | null | undefined): string[] {
  const rest = reasons.filter((r) => !r.startsWith('PRICE_DROP_FLOOR_'));
  const pending = PENDING.exec(footnote || '');
  return pending ? [...rest, `PRICE_DROP_FLOOR_${pending[1]}`] : rest;
}
