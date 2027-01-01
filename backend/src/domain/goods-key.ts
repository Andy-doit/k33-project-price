import { createHash } from 'node:crypto';

/** Tên loại hàng để so: bỏ nhãn "(chưa duyệt)", khoảng trắng thừa, không phân biệt hoa thường. */
export function goodsName(name: string | null | undefined): string {
  return (name || '').normalize('NFC').replace(/\s*\(chưa duyệt\)\s*$/iu, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Khóa loại hàng cho So sánh giá: mã + dấu băm của tên (không lộ tên đại lý hay sheet).
 * Mã theo số dòng ("FEE_12") hay trùng giữa các đại lý: trùng mã mà khác tên là hai loại hàng khác nhau,
 * trùng cả mã lẫn tên thì coi là một.
 */
export function goodsKey(code: string, name: string | null | undefined): string {
  return `${code}~${createHash('sha1').update(goodsName(name)).digest('hex').slice(0, 8)}`;
}
