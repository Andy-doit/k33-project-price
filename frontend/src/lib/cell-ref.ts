function columnLetters(n: number): string {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

/**
 * File CSV lưu địa chỉ ô kiểu R4C2 (dòng 4, cột 2). Người đọc quen kiểu Excel "B4",
 * nên chỉ đổi lúc hiển thị; dữ liệu lưu vẫn giữ nguyên để tô ô ở khung file gốc.
 */
export function readableCellRefs(text: string): string {
  return text.replace(/\bR(\d+)C(\d+)\b/g, (_, row: string, col: string) => `${columnLetters(Number(col))}${row}`);
}
