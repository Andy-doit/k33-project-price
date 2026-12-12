import { ExtractedExcelItem } from './types';
import { detectCurrencyToken, detectRegion, indexToCol, parseCellNumericRate, parseWeightToken } from './cells';

type Grid = Record<number, Record<number, { val: string; ref: string }>>;

const PER_KG_HEADER = /\/\s*KG\b|MỖI\s*KG|PER\s*KG|\(VND\/KG\)|ĐƠN\s*GIÁ.*KG/i;
const MAX_ROWS = 40;

/** Nhãn mức cân dạng khoảng hoặc "từ N trở lên"; "Dưới N" ở đây là phí theo pallet nên không nhận. */
function bandOf(raw: string): { from: number; to: number } | null {
  const clean = raw.normalize('NFC').replace(/\s+/g, '').toUpperCase();
  if (!clean || /^(?:<|DƯỚI)/.test(clean)) return null;
  const parsed = parseWeightToken(raw);
  if (!parsed || parsed.unitHint === 'CBM' || parsed.from >= parsed.to) return null;
  return { from: parsed.from, to: parsed.to };
}

/**
 * Bảng mà mức cân nằm ngang theo cột ("500KG+", "100KG-499KG", "+70KG"…) và mỗi hàng là một zone.
 * Chỉ đọc khi phần tiêu đề ghi rõ giá theo kg; mỗi hàng là một dịch vụ riêng như cột của bảng dọc.
 */
export function extractHorizontalBands(
  grid: Grid,
  sName: string,
  sIdx: number,
  partnerId: string,
  partnerName: string,
  existing: ExtractedExcelItem[],
): ExtractedExcelItem[] {
  const rows = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const taken = new Set(existing.map((i) => i.cellAddress));
  const region = detectRegion(sName.toUpperCase(), '');
  const slug = sName.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const out: ExtractedExcelItem[] = [];

  for (const headerRow of rows) {
    const cols = Object.keys(grid[headerRow]).map(Number).sort((a, b) => a - b);
    // Các dãy cột liên tiếp đều là nhãn mức cân
    const runs: number[][] = [];
    for (const col of cols) {
      if (!bandOf(grid[headerRow][col].val)) continue;
      const last = runs[runs.length - 1];
      if (last && last[last.length - 1] === col - 1) last.push(col);
      else runs.push([col]);
    }
    const bandRuns = runs.filter((run) => run.length >= 2);
    if (bandRuns.length === 0) continue;

    const context = rows
      .filter((r) => r <= headerRow && r >= headerRow - 4)
      .flatMap((r) => Object.values(grid[r]).map((c) => c.val))
      .join(' ')
      .normalize('NFC')
      .toUpperCase();
    if (!PER_KG_HEADER.test(context)) continue;
    const currency = /VND|VNĐ|ĐỒNG/.test(context) ? 'VND' : detectCurrencyToken(context) ?? 'UNKNOWN';

    for (const run of bandRuns) {
      const bands = run.map((col) => ({ col, ...(bandOf(grid[headerRow][col].val) as { from: number; to: number }) }));
      // "từ N trở lên" dừng ngay trước mức lớn hơn kế tiếp
      const starts = bands.map((b) => b.from).sort((x, y) => x - y);
      for (const band of bands) {
        if (band.to < 9999) continue;
        const nextStart = starts.find((s) => s > band.from);
        if (nextStart !== undefined) band.to = Math.round((nextStart - 0.01) * 100) / 100;
      }

      let blanks = 0;
      for (let row = headerRow + 1; row <= headerRow + MAX_ROWS && blanks < 1; row += 1) {
        const rowCells = grid[row];
        // Nhãn zone là ô chữ gần nhất bên trái; ô toàn số là giá của bảng đứng cạnh, không phải nhãn
        const labelCol = rowCells ? Object.keys(rowCells).map(Number).filter((c) => c < run[0]).sort((a, b) => b - a).find((c) => /[\p{L}]/u.test(rowCells[c].val)) : undefined;
        const prices = rowCells ? bands.map((b) => ({ band: b, cell: rowCells[b.col] })).filter((x) => x.cell) : [];
        if (labelCol === undefined || prices.length === 0) {
          blanks += 1;
          continue;
        }
        const label = rowCells[labelCol].val.replace(/\s+/g, ' ').trim();
        if (label.length > 60) break;
        const letter = indexToCol(run[0]);
        const code = `${partnerId}_${region}_${slug}`.slice(0, 22) + `_${letter}${row}`;
        for (const { band, cell } of prices) {
          const price = parseCellNumericRate(cell.val, false);
          if (price === null || taken.has(cell.ref)) continue;
          out.push({
            partnerId,
            partnerName,
            serviceCode: code,
            serviceName: `${partnerName} · ${sName} (${label.slice(0, 35)}${bandRuns.length > 1 ? ` · bảng ${letter}` : ''})`,
            regionCode: region,
            destZone: label.slice(0, 65),
            weightFrom: band.from,
            weightTo: band.to,
            rateUnit: 'PER_KG',
            currency,
            baseRate: price,
            fuelStatus: 'UNKNOWN',
            vatStatus: 'UNKNOWN',
            cellAddress: cell.ref,
            sheetName: sName,
            sheetIndex: sIdx,
            rowIndex: row,
            colIndex: band.col,
            rawValue: cell.val,
            footnote: `Ô ${cell.ref} · Sheet ${sName} · mức ${band.from}–${band.to >= 9999 ? 'trở lên' : band.to}kg`,
            confidence: 'FROM_FILE',
          });
        }
      }
    }
  }
  return out;
}
