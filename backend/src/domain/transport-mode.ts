/**
 * Đường vận chuyển của một dòng giá, đoán từ tên sheet và tên vùng ("SEA US", "TRUCKING"...).
 * Người không xem giá vốn không nhận tên sheet, nên máy chủ tính sẵn rồi gửi kèm.
 * Giữ cùng quy tắc với frontend/src/lib/top-options.ts (bảng của Ops vẫn tự tính ở đó).
 */
export type TransportMode = 'AIR' | 'SEA' | 'ROAD';

/** Chữ cái Latin kể cả có dấu tiếng Việt */
const LETTERS = 'A-Za-zÀ-ỹ';
const ROAD = new RegExp(`(^|[^${LETTERS}])(TRUCK|TRUCKING|ĐƯỜNG BỘ)(?![${LETTERS}])`, 'i');
const SEA = new RegExp(`(^|[^${LETTERS}])(SEA|ĐƯỜNG BIỂN)(?![${LETTERS}])`, 'i');

export function transportModeOf(...texts: Array<string | null | undefined>): TransportMode {
  const text = texts.filter(Boolean).join(' ').normalize('NFC');
  return SEA.test(text) ? 'SEA' : ROAD.test(text) ? 'ROAD' : 'AIR';
}
