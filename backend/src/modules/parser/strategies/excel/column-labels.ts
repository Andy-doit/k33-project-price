import { indexToCol } from './cells';
import type { ExtractedExcelItem } from './types';

const MAX_DEST = 65;
const HEADER_LOOKBACK = 8;

type Grid = Record<number, Record<number, { val: string } | undefined>>;
type MergeGrid = Record<number, Record<number, string | undefined>>;

/** "Expedited52", "Saver3": đuôi số dính chữ chỉ là số đếm cột trong file, không phải tên. */
const bare = (text: string): string => text.replace(/(?<=\p{L})\d+$/u, '');

/**
 * Hai cột khác nhau không được mang cùng một tên đích: người báo giá sẽ không biết giá nào
 * là của VP nào, hãng giao nào hay nhóm nước nào. Lấy đúng ô tiêu đề khác nhau giữa các cột
 * làm tên; file không ghi gì khác thì ghi chữ cột.
 */
export function distinguishColumns(grid: Grid, mergeGrid: MergeGrid, items: ExtractedExcelItem[]): void {
  const sameName = new Map<string, ExtractedExcelItem[]>();
  for (const item of items) {
    const key = [item.sheetName, item.sectionChannel || '', bare(item.destZone)].join('\u0000');
    const list = sameName.get(key);
    if (list) list.push(item);
    else sameName.set(key, [item]);
  }

  // Dòng nằm xa tiêu đề ("+21 kg" cuối bảng) dùng lại tên đã tìm được cho đúng cột đó
  const known = new Map<string, string>();
  const groups = Array.from(sameName.values()).sort((a, b) => firstRow(a) - firstRow(b));
  for (const list of groups) {
    const cols = Array.from(new Set(list.map((i) => i.colIndex)));
    if (cols.length < 2 || !collides(list)) continue;

    const id = (col: number) => `${list[0].sheetName}\u0000${bare(list[0].destZone)}\u0000${col}`;
    const found = headingLabels(grid, mergeGrid, firstRow(list), cols);
    const labels = new Map(cols.map((col, i) => [col, found?.[i] ?? known.get(id(col)) ?? `Cột ${indexToCol(col)}`]));
    if (found) cols.forEach((col, i) => known.set(id(col), found[i]));

    for (const item of list) {
      item.destZone = `${labels.get(item.colIndex)} · ${item.destZone}`.substring(0, MAX_DEST);
    }
  }
}

const firstRow = (list: ExtractedExcelItem[]): number => Math.min(...list.map((i) => i.rowIndex));

/** Cùng mức cân, cùng đơn vị mà hai cột cho hai giá khác nhau. */
function collides(list: ExtractedExcelItem[]): boolean {
  const seen = new Map<string, ExtractedExcelItem>();
  return list.some((item) => {
    const key = `${item.weightFrom}|${item.weightTo}|${item.rateUnit}`;
    const other = seen.get(key);
    if (!other) {
      seen.set(key, item);
      return false;
    }
    return other.colIndex !== item.colIndex && other.baseRate !== item.baseRate;
  });
}

function headingLabels(grid: Grid, mergeGrid: MergeGrid, dataRow: number, cols: number[]): string[] | null {
  const textAt = (row: number, col: number): string => {
    const value = (grid[row]?.[col]?.val || mergeGrid[row]?.[col] || '').replace(/\s+/g, ' ').trim();
    return /\p{L}/u.test(value) ? value : '';
  };

  for (let row = dataRow - 1; row >= Math.max(1, dataRow - HEADER_LOOKBACK); row--) {
    const texts = cols.map((col) => textAt(row, col));
    if (texts.every(Boolean) && new Set(texts.map(bare)).size === cols.length) return withoutSharedPrefix(texts);
  }
  return null;
}

/** "Express … (Hàng nộp tại VP HCM)" và "… VP HAN)" khác nhau ở đuôi: giữ từ chỗ khác nhau. */
export function withoutSharedPrefix(texts: string[]): string[] {
  const words = texts.map((t) => t.split(' '));
  let shared = 0;
  while (words.every((w) => w.length > shared + 1 && w[shared] === words[0][shared])) shared++;
  // Giữ lại vài từ chung đứng trước để nhãn còn đọc được ("tại VP HCM")
  const from = Math.max(0, shared - 2);
  return words.map((w) => w.slice(from).join(' ').replace(/^[(\s]+|[)\s]+$/g, '').slice(0, 45));
}
