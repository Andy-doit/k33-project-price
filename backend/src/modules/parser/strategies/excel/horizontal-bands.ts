import { ExtractedExcelItem } from './types';
import { withoutSharedPrefix } from './column-labels';
import { detectCurrencyToken, detectRegion, indexToCol, parseCellNumericRate, parseWeightToken } from './cells';

type Grid = Record<number, Record<number, { val: string; ref: string }>>;

const PER_KG_HEADER = /\/\s*KG\b|MỖI\s*KG|PER\s*KG|\(VND\/KG\)|ĐƠN\s*GIÁ.*KG/i;
const MAX_ROWS = 40;
const CELL_PER_KG = /\/\s*(?:1\s*)?KG(?![\p{L}])/iu;
const CELL_PER_CBM = /\/\s*(?:1\s*)?(?:CBM|M3|KHỐI)(?![\p{L}])/iu;
/** Ô bên trái chỉ ghi đơn vị ("VND/KG", "USD", "1CBM = 200kg") thì không phải tên zone. */
const UNIT_LABEL = /^(?:(?:VND|VNĐ|USD|AUD)\s*(?:\/\s*(?:KG|CBM|KHỐI))?|1\s*CBM\s*=.*)$/i;
const ROUTE_TITLE = /(?<![\p{L}])(?:SEA|AIR|ĐƯỜNG\s*(?:BIỂN|BAY))(?![\p{L}])|^\s*[\p{L}]{2,}\s*[-–]\s*[\p{L}]{2,}|^\s*(?:HCM|HN|HAN|VIỆT\s*NAM|VIET\s*NAM)(?![\p{L}]).*[-–]/iu;

/** Nhãn mức cân dạng khoảng hoặc "từ N trở lên"; "Dưới N" ở đây là phí theo pallet nên không nhận. */
function bandOf(raw: string): { from: number; to: number; cbm: boolean } | null {
  const clean = raw.normalize('NFC').split(/MIN\s*(?=\d)/i)[0].replace(/\s+/g, '').toUpperCase().replace(/KHỐI/g, 'CBM').replace(/\++$/, '+');
  if (!clean || /^(?:<|DƯỚI)/.test(clean)) return null;
  const parsed = parseWeightToken(clean);
  if (!parsed || parsed.from >= parsed.to) return null;
  return { from: parsed.from, to: parsed.to, cbm: parsed.unitHint === 'CBM' };
}

function sameBand(a: string, b: string): boolean {
  const x = bandOf(a);
  const y = bandOf(b);
  return !!x && !!y && x.from === y.from && x.to === y.to && x.cbm === y.cbm;
}

/** Tên tuyến/dịch vụ đứng phía trên bảng ("SEA Economy", "HCM - MANILA, PH"). */
function titleAbove(grid: Grid, headerRow: number, firstCol: number): string | undefined {
  for (let row = headerRow - 1; row >= headerRow - 8; row -= 1) {
    const hit = Object.entries(grid[row] ?? {}).find(([col, c]) => Number(col) <= firstCol && ROUTE_TITLE.test(c.val.normalize('NFC')));
    if (hit) return hit[1].val.replace(/\s+/g, ' ').trim();
  }
  return undefined;
}

/**
 * Hai bảng ngang đặt cạnh nhau dùng chung tên zone: lấy tiêu đề đứng trên mỗi bảng
 * ("hàng thường" / "hàng khó") để giá của hai bảng không mang cùng một tên.
 */
function headingsPerRun(grid: Grid, headerRow: number, runs: number[][]): string[] {
  if (runs.length < 2) return runs.map(() => '');
  for (let row = headerRow - 1; row >= headerRow - 4; row -= 1) {
    const texts = runs.map((run) => {
      const hit = Object.entries(grid[row] ?? {}).find(([col, c]) => Number(col) >= run[0] && Number(col) <= run[run.length - 1] && /\p{L}/u.test(c.val));
      return hit ? hit[1].val.replace(/\s+/g, ' ').trim() : '';
    });
    if (texts.every(Boolean) && new Set(texts).size === runs.length) return withoutSharedPrefix(texts);
  }
  return runs.map((run) => `Cột ${indexToCol(run[0])}-${indexToCol(run[run.length - 1])}`);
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
  mergeGrid: Record<number, Record<number, string | undefined>> = {},
): ExtractedExcelItem[] {
  const rows = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const taken = new Set<string>();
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
      // Tiêu đề gộp ô để trống 1-2 cột giữa hai mức cân
      const prev = last?.[last.length - 1];
      // Mức cân lặp lại nghĩa là bảng thứ hai bắt đầu ("500KG+ … 12KG-20KG | 500KG+ …")
      const repeats = last?.some((c) => sameBand(grid[headerRow][c].val, grid[headerRow][col].val));
      const merged =
        !repeats && prev !== undefined && col - prev <= 3 && cols.every((c) => c <= prev || c >= col || !grid[headerRow][c].val.trim());
      if (merged) last.push(col);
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
    const headerPerKg = PER_KG_HEADER.test(context);

    const headings = headingsPerRun(grid, headerRow, bandRuns);

    for (const [runIndex, run] of bandRuns.entries()) {
      // Đơn vị tiền chỉ lấy từ tiêu đề đứng trên chính các cột này, bảng cạnh bên có thể dùng tiền khác
      const own = rows
        .filter((r) => r <= headerRow && r >= headerRow - 4)
        .flatMap((r) => Object.entries(grid[r]).filter(([c]) => Number(c) >= run[0] && Number(c) <= run[run.length - 1]).map(([, c]) => c.val))
        .join(' ')
        .normalize('NFC')
        .toUpperCase();
      // Số từ 1.000 trở lên không nhận ngoại tệ ghi ở chỗ khác trong vùng tiêu đề: để trống cho bước hỏi lại
      const currency = /VND|VNĐ|ĐỒNG/.test(own) ? 'VND' : detectCurrencyToken(own) ?? (/VND|VNĐ|ĐỒNG/.test(context) ? 'VND' : undefined);
      const bands = run.map((col) => ({ col, ...(bandOf(grid[headerRow][col].val) as { from: number; to: number; cbm: boolean }) }));
      // "từ N trở lên" dừng ngay trước mức lớn hơn kế tiếp
      const starts = bands.map((b) => b.from).sort((x, y) => x - y);
      for (const band of bands) {
        if (band.to < 9999) continue;
        const nextStart = starts.find((s) => s > band.from);
        if (nextStart !== undefined) band.to = Math.round((nextStart - 0.01) * 100) / 100;
      }

      let blanks = 0;
      let lastLabelCol: number | undefined;
      for (let row = headerRow + 1; row <= headerRow + MAX_ROWS && blanks < 1; row += 1) {
        const rowCells = grid[row];
        // Nhãn zone là ô chữ gần nhất bên trái; ô toàn số là giá của bảng đứng cạnh, không phải nhãn
        const labelCol = rowCells ? Object.keys(rowCells).map(Number).filter((c) => c < run[0]).sort((a, b) => b - a).find((c) => /[\p{L}]/u.test(rowCells[c].val)) : undefined;
        const prices = rowCells ? bands.map((b) => ({ band: b, cell: rowCells[b.col] })).filter((x) => x.cell) : [];
        const label = labelCol === undefined ? '' : rowCells[labelCol].val.replace(/\s+/g, ' ').trim();
        const unitInCells = prices.length > 0 && prices.every((x) => CELL_PER_KG.test(x.cell.val) || CELL_PER_CBM.test(x.cell.val.normalize('NFC')));
        // Hàng ngay dưới tiêu đề có thể không có tên zone (cột tên để trống), khi đó ô giá phải tự ghi đơn vị
        const unlabelled = labelCol === undefined && row === headerRow + 1 && unitInCells && prices.length >= 2;
        if (labelCol !== undefined) lastLabelCol = labelCol;
        if ((labelCol === undefined && !unlabelled) || prices.length === 0) {
          // Dòng nằm trong ô tên đã gộp của zone phía trên thì bảng vẫn còn tiếp
          if (lastLabelCol !== undefined && mergeGrid[row]?.[lastLabelCol]) continue;
          blanks += 1;
          continue;
        }
        // Ô tên dài là ghi chú, trừ khi hàng có giá đủ mọi mức ("Vancouver: Delta, Richmond…")
        if (label.length > 60 && prices.length < bands.length) break;
        // Nhãn hàng là mức cân thì đây là bảng dọc, cân nằm ở cột trái
        if (parseWeightToken(label)) break;
        const unitLabel = UNIT_LABEL.test(label);
        if (!headerPerKg && !unitInCells && !/\/\s*KG/i.test(label) && !(unitLabel && bands[0].cbm)) continue;
        const title = !label || unitLabel ? titleAbove(grid, headerRow, run[0]) : undefined;
        const zoneName = !label || unitLabel ? 'ALL' : label;
        const zone = (headings[runIndex] ? `${zoneName.slice(0, 30)} · ${headings[runIndex]}` : zoneName).slice(0, 65);
        const letter = indexToCol(run[0]);
        const code = `${partnerId}_${region}_${slug}`.slice(0, 22) + `_${letter}${row}`;
        for (const { band, cell } of prices) {
          const raw = cell.val.normalize('NFC');
          const price = parseCellNumericRate(raw.replace(/\/\s*(?:1\s*)?khối/giu, ''), false);
          if (price === null || taken.has(cell.ref)) continue;
          const perCbm = CELL_PER_CBM.test(raw) || (band.cbm && !CELL_PER_KG.test(raw));
          const written = detectCurrencyToken(`${raw} ${label}`.toUpperCase()) ?? (/VN[DĐ]/i.test(`${raw} ${label}`) ? 'VND' : undefined);
          taken.add(cell.ref);
          out.push({
            partnerId,
            partnerName,
            serviceCode: code,
            serviceName: `${partnerName} · ${sName} (${(title ?? label).slice(0, 35).trim()}${bandRuns.length > 1 ? ` · bảng ${letter}` : ''})`,
            regionCode: region,
            destZone: zone,
            weightFrom: band.from,
            weightTo: band.to,
            rateUnit: perCbm ? 'PER_CBM' : 'PER_KG',
            currency: written ?? currency ?? (price < 1000 ? detectCurrencyToken(context) : null) ?? 'UNKNOWN',
            baseRate: price,
            fuelStatus: 'UNKNOWN',
            vatStatus: 'UNKNOWN',
            cellAddress: cell.ref,
            sheetName: sName,
            sheetIndex: sIdx,
            rowIndex: row,
            colIndex: band.col,
            rawValue: cell.val,
            footnote: `Ô ${cell.ref} · Sheet ${sName} · mức ${band.from}–${band.to >= 9999 ? 'trở lên' : band.to}${perCbm ? ' CBM' : 'kg'}`,
            confidence: 'FROM_FILE',
          });
        }
      }
    }
  }
  return out;
}
