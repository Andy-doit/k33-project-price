import type { Prisma } from '@prisma/client';
import { originOf, type Origin } from '@domain/origin';

/**
 * "Cùng một dịch vụ" giữa hai bảng giá của cùng đại lý: trùng ít nhất một tên sheet giá,
 * và không ghi hai nơi gửi khác nhau trên tên file (HAN và HCM là hai bảng độc lập).
 * Đây là quy tắc duy nhất: thay bảng khi áp dụng và chọn bản cũ để so giá đều dùng nó,
 * để màn so sánh không bao giờ đem so với bảng mà lúc áp dụng sẽ không bị thay.
 */
export interface ServiceScope {
  sheets: Set<string>;
  /** Tên sheet như file ghi, theo khóa trong sheets: để báo cho người dùng */
  names: Map<string, string>;
  origin: Origin | null;
}

export const sheetKey = (name: string) => name.normalize('NFC').toLowerCase().trim();

/**
 * Tên "sheet" máy tự đặt khi file không có sheet thật: mọi file CSV là "CSV", ảnh không đọc được tên bảng là
 * "Ảnh · trang 1". Trùng tên này không có nghĩa là cùng dịch vụ, nên phân biệt thêm bằng tên dịch vụ (F303).
 */
const isPlaceholderSheet = (key: string) => key === 'csv' || /^ảnh · trang \d+$/.test(key);

export function sameService(a: ServiceScope, b: ServiceScope): boolean {
  if (a.origin && b.origin && a.origin !== b.origin) return false;
  for (const sheet of a.sheets) if (b.sheets.has(sheet)) return true;
  return false;
}

type ItemDb = Pick<Prisma.TransactionClient, 'candidateItem'>;

/** Phạm vi dịch vụ của nhiều bảng một lượt (một câu truy vấn), theo id bảng. */
export async function serviceScopes(
  db: ItemDb,
  batches: Array<{ id: string; sourceFilename: string | null | undefined }>,
): Promise<Map<string, ServiceScope>> {
  const scopes = new Map<string, ServiceScope>(
    batches.map((b) => [b.id, { sheets: new Set<string>(), names: new Map<string, string>(), origin: originOf(b.sourceFilename) }]),
  );
  if (batches.length === 0) return scopes;
  // groupBy chạy GROUP BY trong SQLite; distinct của Prisma tải hết dòng giá lên rồi mới lọc
  const rows = await db.candidateItem.groupBy({
    by: ['batchId', 'sourceSheetName', 'serviceName'],
    where: { batchId: { in: batches.map((b) => b.id) } },
  });
  for (const row of rows) {
    const scope = scopes.get(row.batchId);
    const sheet = (row.sourceSheetName || '').trim();
    const placeholder = isPlaceholderSheet(sheetKey(sheet)) && Boolean(row.serviceName?.trim());
    const key = placeholder ? `${sheetKey(sheet)}#${sheetKey(row.serviceName!)}` : sheetKey(sheet);
    scope?.sheets.add(key);
    if (scope && !scope.names.has(key)) scope.names.set(key, placeholder ? `${sheet} · ${row.serviceName!.trim()}` : sheet);
  }
  return scopes;
}
