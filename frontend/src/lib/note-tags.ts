/**
 * Ghi chú của ô giá có kèm thẻ máy, vd. [PRICE_FLOOR:…], [VAT_COND:…], [CONF:INFERRED_AI].
 * Máy tính giá đọc lại các thẻ này (giá sàn, điều kiện VAT, giá do AI đoán), nên ô sửa chỉ cho sửa
 * phần chữ, còn thẻ thì giữ nguyên khi lưu.
 */
const TAG = /\[[A-Z][A-Z0-9_]*(?::[^\]]*)?\]/g;

/** Phần chữ người đọc được (bỏ thẻ máy). */
export function noteText(raw?: string | null): string {
  return (raw ?? '')
    .replace(TAG, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/** Ghép chữ vừa sửa với thẻ máy của ghi chú cũ; không sửa gì thì trả lại đúng ghi chú cũ. */
export function noteWithTags(text: string, raw?: string | null): string {
  const original = raw ?? '';
  if (text.trim() === noteText(original)) return original;
  return [text.trim(), ...(original.match(TAG) ?? [])].filter(Boolean).join(' ');
}
