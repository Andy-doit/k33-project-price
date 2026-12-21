const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, SEPT: 9, OCT: 10, NOV: 11, DEC: 12,
};

function iso(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const fullYear = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/**
 * Ngày ghi trên tên file ("OCT 05 2026", "07 DEC 2026", "14.12.2026", "07-12-26").
 * Chỉ nhận khi có đủ ngày, tháng, năm và chỉ có đúng một ngày; tên kiểu "19.10" (thiếu năm) bỏ qua.
 */
export function filenameDate(filename: string): string | null {
  const name = filename.replace(/\.[a-z0-9]+$/i, '').toUpperCase();
  const found = new Set<string>();
  const mon = Object.keys(MONTHS).join('|');
  for (const m of name.matchAll(new RegExp(`\\b(${mon})[A-Z]*\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`, 'g'))) {
    const d = iso(Number(m[3]), MONTHS[m[1]], Number(m[2]));
    if (d) found.add(d);
  }
  for (const m of name.matchAll(new RegExp(`\\b(\\d{1,2})\\s+(${mon})[A-Z]*\\s+(\\d{4})\\b`, 'g'))) {
    const d = iso(Number(m[3]), MONTHS[m[2]], Number(m[1]));
    if (d) found.add(d);
  }
  for (const m of name.matchAll(/(?<!\d)(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/g)) {
    const d = iso(fullYear(m[4]), Number(m[3]), Number(m[1]));
    if (d) found.add(d);
  }
  return found.size === 1 ? [...found][0] : null;
}
