/**
 * Đối soát: ô trông như giá tiền mà bộ đọc không lấy thì phải được báo ra,
 * không được biến mất âm thầm.
 */

export interface UnreadCell {
  cellAddress: string;
  value: string;
  /** Dòng ghi rõ mức cân ("< 3KG", "4 - 10KG"): người duyệt có thể xác nhận đây là giá trọn gói cho mức cân đó */
  band?: { from: number; to: number; label: string; row: number; col: number; amount: number };
}

/** Chỉ hai dạng viết rõ: "< 3KG" (0–3) và "4 - 10KG" (4–10). Dạng khác không đoán. */
export function weightBand(label: string): { from: number; to: number } | null {
  const text = label.normalize('NFC').replace(/\s+/g, ' ').trim();
  const num = (s: string) => Number(s.replace(',', '.'));
  const below = /^<\s*(\d+(?:[.,]\d+)?)\s*kgs?$/i.exec(text);
  if (below) return { from: 0, to: num(below[1]) };
  const range = /^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*kgs?$/i.exec(text);
  if (range && num(range[1]) < num(range[2])) return { from: num(range[1]), to: num(range[2]) };
  return null;
}

/** Các ô chưa đọc của một cột: người duyệt xác nhận theo nhóm có tiêu đề, không phải 12 ô mẫu. */
export interface UnreadGroup {
  column: string;
  header: string;
  count: number;
  min: number;
  max: number;
  firstCell: string;
  /** Số ô của nhóm là số thật (min/max chỉ tính từ các ô này) */
  numericCount?: number;
  /** Ô đầu tiên ghi bằng chữ (vd. "AUD $20"): cột toàn chữ thì nêu ví dụ thay khoảng giá */
  textExample?: string;
}

export interface UnreadSheet {
  /** 'TEXT' = câu chữ có số tiền chưa thành quy tắc; 'ZONE' = sheet mã vùng/vùng xa mà không đọc được dòng nào; trống = ô số chưa đọc thành giá. */
  kind?: 'TEXT' | 'READBACK' | 'ZONE';
  sheetName: string;
  /** Chỉ với 'ZONE': nước mà tên sheet nêu; báo giá đi nước khác không cần cảnh báo. */
  region?: string;
  count: number;
  /** Số ô của sheet đã thành dòng cước, để thấy tỷ lệ đã đọc. */
  readCount?: number;
  groups?: UnreadGroup[];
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
/** Giá trị lỗi Excel lưu sẵn trong ô công thức */
const EXCEL_ERROR = /^#(?:REF!|N\/A|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|SPILL!|CALC!|GETTING_DATA)$/;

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
        // Ô chỉ ghi một số tiền ngoại tệ ("250 C$", "USD 40") là mức phí của bảng cạnh bên, không phải chữ ngắn vô nghĩa
        const lone = analyzeMoneyText(line).amounts;
        const bareForeign = lone.length === 1 && lone[0].currency !== null && lone[0].currency !== 'VND' && lone[0].raw.length >= line.length - 1;
        if (((line.match(/\p{L}/gu)?.length ?? 0) < 6 && !bareForeign) || /tỷ\s*giá/i.test(line)) continue;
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

/** Số, hoặc tiền viết tắt "150k", "1.2tr", "2 triệu" */
const SHORT_MONEY = /^\s*\d+(?:[.,]\d+)?\s*(?:k|tr|triệu|nghìn|ngàn)(?![\p{L}])/iu;
const MIN_PRICE_LIKE = 4;

/**
 * Sheet không đọc được giá nào, không có quy tắc nào, cũng chưa bị báo ô sót, nhưng đầy số: tiền viết tắt,
 * đơn vị "nghìn đồng" hay bảng lạ. Phải báo, không để cả sheet biến mất im lặng.
 */
export function findSilentSheet(sheetName: string, grid: Grid): UnreadSheet | null {
  const cells = Object.keys(grid)
    .map(Number)
    .sort((a, b) => a - b)
    .flatMap((row) => Object.values(grid[row]))
    .filter((cell) => {
      const value = toNumber(cell.val);
      return SHORT_MONEY.test(cell.val) || (value !== null && value > 0 && !isDateSerial(value));
    });
  if (cells.length < MIN_PRICE_LIKE) return null;
  return {
    sheetName,
    count: cells.length,
    readCount: 0,
    sample: cells.slice(0, SAMPLE_SIZE).map((cell) => ({ cellAddress: cell.ref, value: cell.val.trim() })),
  };
}

export function findUnreadPriceCells({ sheetName, grid, usedCells, usedRows, suspectCells, ruleCells }: UnreadCellInput): UnreadSheet | null {
  const priceColumns = new Map<number, { count: number; min: number; firstRow: number; lastRow: number }>();
  for (const rowKey of Object.keys(grid)) {
    for (const [colKey, cell] of Object.entries(grid[Number(rowKey)])) {
      if (!usedCells.has(cell.ref)) continue;
      const value = toNumber(cell.val);
      if (value === null) continue;
      const row = Number(rowKey);
      const column = priceColumns.get(Number(colKey)) || { count: 0, min: value, firstRow: row, lastRow: row };
      column.count += 1;
      column.min = Math.min(column.min, value);
      column.firstRow = Math.min(column.firstRow, row);
      column.lastRow = Math.max(column.lastRow, row);
      priceColumns.set(Number(colKey), column);
    }
  }

  const unread: UnreadCell[] = [];
  const groupsByColumn = new Map<string, UnreadGroup>();
  const rows = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const columnHeader = (col: number, row: number): string => {
    for (let up = row - 1; up >= Math.max(1, row - 60); up -= 1) {
      const text = (grid[up]?.[col]?.val || '').replace(/\s+/g, ' ').trim();
      if ((text.match(/\p{L}/gu)?.length ?? 0) >= 2 && toNumber(text) === null) return text.slice(0, 60);
    }
    return '';
  };
  const addToGroup = (col: number, row: number, cell: { ref: string; val: string }) => {
    const letter = cell.ref.replace(/\d+/g, '');
    const value = toNumber(cell.val);
    const group =
      groupsByColumn.get(letter) ??
      { column: letter, header: columnHeader(col, row), count: 0, min: Infinity, max: -Infinity, firstCell: cell.ref, numericCount: 0 };
    group.count += 1;
    if (value === null) {
      // Ô chữ như "AUD $20" không có giá trị số: không tính thành 0 vào khoảng giá
      group.textExample ??= cell.val.replace(/\s+/g, ' ').trim().slice(0, 40);
    } else {
      group.numericCount = (group.numericCount ?? 0) + 1;
      group.min = Math.min(group.min, value);
      group.max = Math.max(group.max, value);
    }
    groupsByColumn.set(letter, group);
  };
  /** Mức cân ghi ở ô chữ đầu dòng, bên trái ô giá */
  const bandOf = (row: number, col: number): UnreadCell['band'] => {
    const left = Object.keys(grid[row]).map(Number).filter((c) => c < col).sort((a, b) => a - b);
    for (const c of left) {
      const label = (grid[row][c]?.val || '').trim();
      if (!label) continue;
      const band = weightBand(label);
      return band ? { ...band, label: label.replace(/\s+/g, ' '), row, col, amount: 0 } : undefined;
    }
    return undefined;
  };
  const entry = (row: number, col: number, cell: { ref: string; val: string }): UnreadCell => {
    const band = bandOf(row, col);
    const amount = toNumber(cell.val);
    return { cellAddress: cell.ref, value: cell.val.trim(), ...(band && amount && amount > 0 ? { band: { ...band, amount } } : {}) };
  };
  for (const row of rows) {
    for (const [colKey, cell] of Object.entries(grid[row])) {
      if (usedCells.has(cell.ref)) continue;
      if (suspectCells?.has(cell.ref)) {
        unread.push(entry(row, Number(colKey), cell));
        addToGroup(Number(colKey), row, cell);
        continue;
      }
      if (usedRows.has(row)) continue;
      if (ruleCells?.has(cell.ref)) continue;
      const column = priceColumns.get(Number(colKey));
      // Ô lỗi công thức (#REF!, #N/A...) giữa bảng giá: giá ô đó mất, phải báo chứ không bỏ im lặng
      if (EXCEL_ERROR.test(cell.val.trim())) {
        if (column && column.count >= PRICE_COLUMN_MIN_ITEMS && row >= column.firstRow && row <= column.lastRow) {
          unread.push(entry(row, Number(colKey), cell));
          addToGroup(Number(colKey), row, cell);
        }
        continue;
      }
      const value = toNumber(cell.val);
      if (value === null || value <= 0) continue;
      const inPriceColumn =
        column !== undefined && column.count >= PRICE_COLUMN_MIN_ITEMS && value >= column.min * 0.2;
      if (!inPriceColumn && (value < LOOKS_LIKE_MONEY || isDateSerial(value))) continue;
      unread.push(entry(row, Number(colKey), cell));
        addToGroup(Number(colKey), row, cell);
    }
  }
  return unread.length > 0
    ? {
        sheetName,
        count: unread.length,
        readCount: usedCells.size,
        groups: [...groupsByColumn.values()]
          .sort((a, b) => b.count - a.count)
          .slice(0, 12)
          .map((g) => (g.numericCount ? g : { ...g, min: 0, max: 0 })),
        sample: unread.slice(0, SAMPLE_SIZE),
      }
    : null;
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
