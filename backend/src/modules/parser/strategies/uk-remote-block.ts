/** Khối "REMOTE" đặt cạnh bảng cước UK: cột dải mã bưu chính (BT1-94) kèm một mức phí chung/kiện. */
type Grid = Record<number, Record<number, { val: string; ref: string }>>;

const RANGE = /^([A-Z]{1,2})(\d{1,2})(?:\s*-\s*(?:\1)?(\d{1,2}))?$/;
const PER_PIECE_FEE = /(\d{1,3}(?:[.,]\d{3})+|\d{4,})\s*(?:đ|vnd)?\s*\/\s*kiện/i;
const SEARCH_DEPTH = 25;

export interface UkRemoteBlock {
  districts: Array<{ code: string; rowIndex: number; areaName: string; cellRef: string }>;
  /** 0 = không xác định được đúng một mức phí → engine khóa báo giá, không đoán. */
  amount: number;
  feeCellRef: string;
  unreadCellRefs: string[];
}

export function expandUkDistricts(text: string): string[] | null {
  const parts = text.toUpperCase().split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
  const codes: string[] = [];
  for (const part of parts) {
    const m = part.match(RANGE);
    if (!m) return null;
    const from = Number(m[2]);
    const to = m[3] === undefined ? from : Number(m[3]);
    if (to < from) return null;
    for (let n = from; n <= to; n++) codes.push(`${m[1]}${n}`);
  }
  return codes.length > 0 ? codes : null;
}

export function readUkRemoteBlock(grid: Grid): UkRemoteBlock | null {
  const rowNums = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const header = rowNums
    .flatMap((row) => Object.entries(grid[row]).map(([col, cell]) => ({ row, col: Number(col), val: cell.val })))
    .find((c) => c.val.trim().toUpperCase() === 'REMOTE');
  if (!header) return null;

  // Hàng tên khu vực là hàng ngay trên hàng dải mã đầu tiên
  const body = rowNums.filter((r) => r > header.row && r <= header.row + SEARCH_DEPTH);
  const colsOf = (row: number) => Object.keys(grid[row]).map(Number).filter((c) => c >= header.col && grid[row][c].val.trim());
  const firstDataRow = body.find((r) => colsOf(r).some((c) => expandUkDistricts(grid[r][c].val)));
  if (firstDataRow === undefined) return null;
  const areaRow = body.filter((r) => r < firstDataRow).pop();
  if (areaRow === undefined) return null;
  const areaCols = colsOf(areaRow);

  const districts: UkRemoteBlock['districts'] = [];
  const unreadCellRefs: string[] = [];
  const fees: Array<{ amount: number; ref: string }> = [];
  for (const row of body.filter((r) => r >= firstDataRow)) {
    const cells = areaCols.map((col) => ({ col, cell: grid[row][col] })).filter((x) => x.cell?.val.trim());
    if (cells.length === 0) continue;
    const feeCell = cells.find((x) => PER_PIECE_FEE.test(x.cell.val));
    if (feeCell) {
      for (const x of cells) {
        const money = x.cell.val.match(PER_PIECE_FEE)?.[1];
        if (money) fees.push({ amount: Number(money.replace(/[.,]/g, '')), ref: x.cell.ref });
      }
      break;
    }
    for (const { col, cell } of cells) {
      const codes = expandUkDistricts(cell.val);
      if (!codes) {
        unreadCellRefs.push(cell.ref);
        continue;
      }
      const areaName = grid[areaRow][col].val.trim();
      districts.push(...codes.map((code) => ({ code, rowIndex: row, areaName, cellRef: cell.ref })));
    }
  }
  if (districts.length === 0) return null;
  const amounts = new Set(fees.map((f) => f.amount));
  return {
    districts: Array.from(new Map(districts.map((d) => [d.code, d])).values()),
    amount: amounts.size === 1 ? fees[0].amount : 0,
    feeCellRef: fees[0]?.ref ?? '',
    unreadCellRefs,
  };
}
