/**
 * Đối soát: ô trông như giá tiền mà bộ đọc không lấy thì phải được báo ra,
 * không được biến mất âm thầm.
 */

export interface UnreadCell {
  cellAddress: string;
  value: string;
}

export interface UnreadSheet {
  /** 'TEXT' = câu chữ có số tiền chưa thành quy tắc; trống = ô số chưa đọc thành giá. */
  kind?: 'TEXT' | 'READBACK';
  sheetName: string;
  count: number;
  /** Chỉ giữ vài ô mẫu: có sheet hàng chục nghìn ô. */
  sample: UnreadCell[];
}

import { analyzeMoneyText } from './money-text';

const SAMPLE_SIZE = 12;
/** Người nhập giá phải đọc được từng câu trước khi xác nhận bỏ qua. */
const TEXT_SAMPLE_SIZE = 80;

type Grid = Record<number, Record<number, { val: string; ref: string }>>;

export interface UnreadCellInput {
  sheetName: string;
  grid: Grid;
  /** Địa chỉ ô đã thành dòng cước. */
  usedCells: Set<string>;
  /** Dòng đã thành phụ phí (sheet phụ phí dạng bảng). */
  usedRows: Set<number>;
  /** Ô bộ đọc đã cố ý loại khỏi bảng giá: luôn báo, dù ghi kiểu chữ ("1.200.000/Kiện"). */
  suspectCells?: Set<string>;
  /** Ô mức phí đã thành quy tắc phụ thu. */
  ruleCells?: Set<string>;
}

// "160.000đ /kg" cũng là ô giá: bỏ sót phải được báo như số trơn
const PLAIN_NUMBER = /^\s*(\d+(?:[.,]\d+)*)\s*(?:đ|vnđ|vnd|usd|\$)?\s*(?:\/\s*(?:\d+(?:[.,]\d+)?\s*)?(?:kg|kiện|kien|cbm|lô|lo|bill))?\s*$/i;
/** Từ mức này, một số đứng riêng trong ô được coi là có thể là tiền (VND). */
const LOOKS_LIKE_MONEY = 10_000;
/** Cột có từ chừng này ô đã đọc làm giá thì được coi là cột giá. */
const PRICE_COLUMN_MIN_ITEMS = 3;

function toNumber(raw: string): number | null {
  const match = raw.match(PLAIN_NUMBER);
  if (!match) return null;
  const token = match[1];
  const grouped = /^\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*$/.test(token) && !token.startsWith('0');
  const value = Number(grouped ? token.replace(/[.,]/g, '') : token.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/** Số seri ngày của Excel quanh giai đoạn 2020–2031. */
const isDateSerial = (value: number) => Number.isInteger(value) && value >= 44_000 && value <= 48_000;

export interface UncapturedMoneyInput {
  sheetName: string;
  grid: Grid;
  usedCells: Set<string>;
  rules: Array<{
    sourceRowIndex?: number | null;
    notes?: string | null;
    surchargeAmount: number;
    minSurchargeAmount?: number | null;
  }>;
}

/** Câu nêu số tiền (có đơn vị) mà không quy tắc nào giữ lại thì phải được báo ra. */
export function findUncapturedMoneyText({ sheetName, grid, usedCells, rules }: UncapturedMoneyInput): UnreadSheet | null {
  const unread: UnreadCell[] = [];
  const squash = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').trim();
  for (const row of Object.keys(grid).map(Number).sort((a, b) => a - b)) {
    const rowRules = rules.filter((r) => r.sourceRowIndex === row);
    const kept = rowRules.map((r) => squash(r.notes || ''));
    const amounts = new Set(rowRules.flatMap((r) => [r.surchargeAmount, r.minSurchargeAmount]));
    for (const cell of Object.values(grid[row])) {
      if (usedCells.has(cell.ref)) continue;
      for (const raw of (cell.val || '').split(/\r?\n/)) {
        const line = squash(raw);
        if ((line.match(/\p{L}/gu)?.length ?? 0) < 6 || /tỷ\s*giá/i.test(line)) continue;
        const money = analyzeMoneyText(line).amounts.filter(
          (m) => m.hasExplicitUnit && (m.value >= 1000 || (m.currency !== null && m.currency !== 'VND')),
        );
        if (money.length === 0 || money.every((m) => amounts.has(m.value))) continue;
        if (kept.some((note) => note.includes(line.slice(0, 80)))) continue;
        unread.push({ cellAddress: cell.ref, value: line.slice(0, 160) });
      }
    }
  }
  return unread.length > 0
    ? { kind: 'TEXT', sheetName, count: unread.length, sample: unread.slice(0, TEXT_SAMPLE_SIZE) }
    : null;
}

export function findUnreadPriceCells({ sheetName, grid, usedCells, usedRows, suspectCells, ruleCells }: UnreadCellInput): UnreadSheet | null {
  const priceColumns = new Map<number, { count: number; min: number }>();
  for (const rowKey of Object.keys(grid)) {
    for (const [colKey, cell] of Object.entries(grid[Number(rowKey)])) {
      if (!usedCells.has(cell.ref)) continue;
      const value = toNumber(cell.val);
      if (value === null) continue;
      const column = priceColumns.get(Number(colKey)) || { count: 0, min: value };
      column.count += 1;
      column.min = Math.min(column.min, value);
      priceColumns.set(Number(colKey), column);
    }
  }

  const unread: UnreadCell[] = [];
  const rows = Object.keys(grid).map(Number).sort((a, b) => a - b);
  for (const row of rows) {
    for (const [colKey, cell] of Object.entries(grid[row])) {
      if (usedCells.has(cell.ref)) continue;
      if (suspectCells?.has(cell.ref)) {
        unread.push({ cellAddress: cell.ref, value: cell.val.trim() });
        continue;
      }
      if (usedRows.has(row)) continue;
      if (ruleCells?.has(cell.ref)) continue;
      const value = toNumber(cell.val);
      if (value === null || value <= 0) continue;
      const column = priceColumns.get(Number(colKey));
      const inPriceColumn =
        column !== undefined && column.count >= PRICE_COLUMN_MIN_ITEMS && value >= column.min * 0.2;
      if (!inPriceColumn && (value < LOOKS_LIKE_MONEY || isDateSerial(value))) continue;
      unread.push({ cellAddress: cell.ref, value: cell.val.trim() });
    }
  }
  return unread.length > 0 ? { sheetName, count: unread.length, sample: unread.slice(0, SAMPLE_SIZE) } : null;
}

export interface ReadbackItem {
  cellAddress: string;
  rowIndex: number;
  colIndex: number;
  baseRate: number;
  currency?: string | null;
}

/** Số đầu tiên trong ô, hiểu 1.200.000 / 1,200,000 / 12,5 / 350AUD. */
function firstNumber(raw: string): number | null {
  const token = raw.match(/\d+(?:[.,]\d+)*/)?.[0];
  if (!token) return null;
  const grouped = /^\d{1,3}(?:([.,])\d{3})+$/.test(token) && !token.startsWith('0');
  const value = Number(grouped ? token.replace(/[.,]/g, '') : token.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/**
 * Đọc lại từng ô giá từ lưới gốc và so với giá đã lưu. Lệch (hoặc ô không còn số)
 * nghĩa là bộ đọc đã sửa/đọc sai giá trị: phải báo ra, không cho duyệt âm thầm.
 */
export function findReadbackMismatches(sheetName: string, grid: Grid, items: ReadbackItem[]): UnreadSheet | null {
  const bad: UnreadCell[] = [];
  for (const item of items) {
    const cell = grid[item.rowIndex]?.[item.colIndex];
    const source = cell ? firstNumber(cell.val || '') : null;
    const tolerance = item.currency && item.currency !== 'VND' ? 0.011 : 1;
    if (source === null || Math.abs(source - item.baseRate) > tolerance) {
      bad.push({ cellAddress: item.cellAddress, value: `file gốc="${(cell?.val ?? '(trống)').slice(0, 40)}", đã lưu=${item.baseRate}` });
    }
  }
  return bad.length > 0
    ? { kind: 'READBACK', sheetName, count: bad.length, sample: bad.slice(0, SAMPLE_SIZE) }
    : null;
}
