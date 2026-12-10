/** Một cảnh báo được nhận ra bằng loại, sheet, ô và nội dung, để đánh dấu "đã kiểm" không dính sang cảnh báo khác. */
export function findingKey(f: { code: string; sheetName: string; cellAddress: string; detailVi: string }): string {
  return JSON.stringify([f.code, f.sheetName, f.cellAddress, f.detailVi]);
}

interface FindingRef {
  code: string;
  sheetName: string;
  cellAddress: string;
}

/** Khóa của câu hỏi ở bước 1 ứng với một cảnh báo. */
export function findingQuestionKey(f: FindingRef): string {
  const prefix = f.code === 'FIXED_FX_AMBIGUOUS_CURRENCY' ? 'FIXED_FX' : `VAL:${f.code}`;
  return `${prefix}:${f.sheetName}:${f.cellAddress}`;
}

/** Việc "phải xử lý" và giá bất thường: người kiểm phải trả lời hoặc xác nhận thì mới chốt duyệt được. */
export function mustConfirm(f: { code: string; severity: string }): boolean {
  return f.severity === 'BLOCKER' || f.code === 'PRICE_DROP' || f.code === 'PRICE_CHANGED';
}
