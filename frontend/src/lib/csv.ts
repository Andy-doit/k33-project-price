// Ô CSV mở bằng Excel: chữ bắt đầu bằng = + - @ (hoặc tab, xuống dòng) bị Excel chạy như công thức,
// kể cả khi đã bọc ngoặc kép. Tên vùng, dịch vụ, sheet lấy từ file nhà cung cấp nên phải chặn.
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/** Một ô CSV đã bọc ngoặc kép; chữ dễ bị hiểu là công thức được thêm dấu ' ở đầu để Excel coi là chữ. */
export function csvCell(value: unknown): string {
  const text = String(value ?? '');
  const safe = FORMULA_START.test(text) && !PLAIN_NUMBER.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}
