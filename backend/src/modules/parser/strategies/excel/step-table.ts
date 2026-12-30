import { ExtractedExcelItem } from './types';
import { detectRegion } from './cells';
import { parseVietnameseNumber } from '../../money-text';

/**
 * Bảng cộng dồn: "0,5 KG ĐẦU", "MỖI 0,5KG TIẾP THEO (… ĐẾN 9,5KG)", rồi các khung giá theo kg.
 * Giữ nguyên số trong ô; phần cộng dồn do engine tính khi báo giá. Chỉ nhận bước 0,5kg.
 */
const FIRST = /^0[.,]5\s*KG\s*ĐẦU/i;
const STEP = /^MỖI\s*0[.,]5\s*KG\s*TIẾP\s*THEO.*ĐẾN\s*(\d+(?:[.,]\d+)?)\s*KG/i;
const BAND = /^KHUNG\s*TỪ\s*(\d+(?:[.,]\d+)?)\s*KG\s*ĐẾN\s*(\d+(?:[.,]\d+)?)\s*KG/i;
const OPEN = /^KHUNG\s*TỪ\s*(\d+(?:[.,]\d+)?)\s*KG\s*TRỞ\s*LÊN/i;
const PRICE = /^(\d{1,3}(?:[.,]\d{3})+)\s*(?:đ|vnđ|vnd)\s*\/\s*(0[.,]5\s*)?kg$/i;

export function extractStepTable(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  sName: string,
  sIdx: number,
  partnerId: string,
  partnerName: string,
): ExtractedExcelItem[] {
  const rowNums = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const text = (row: number, col: number) => (grid[row]?.[col]?.val || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const num = (raw: string) => Number(raw.replace(',', '.'));
  const items: ExtractedExcelItem[] = [];
  const region = detectRegion(sName.toUpperCase(), '');
  const slug = sName.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');

  for (const firstRow of rowNums) {
    const labelCol = Object.keys(grid[firstRow]).map(Number).find((c) => FIRST.test(text(firstRow, c)));
    if (labelCol === undefined || !STEP.test(text(firstRow + 1, labelCol))) continue;

    const bands: Array<{ row: number; from: number; to: number; unit: 'PER_SHIPMENT' | 'PER_STEP' | 'PER_KG' }> = [
      { row: firstRow, from: 0.5, to: 0.5, unit: 'PER_SHIPMENT' },
      { row: firstRow + 1, from: 1, to: num(text(firstRow + 1, labelCol).match(STEP)![1]), unit: 'PER_STEP' },
    ];
    for (let row = firstRow + 2; ; row += 1) {
      const band = text(row, labelCol).match(BAND);
      const open = text(row, labelCol).match(OPEN);
      if (band) bands.push({ row, from: num(band[1]), to: num(band[2]), unit: 'PER_KG' });
      else if (open) bands.push({ row, from: num(open[1]), to: 99999, unit: 'PER_KG' });
      else break;
    }

    const priceCols = Object.keys(grid[firstRow]).map(Number).filter((c) => c > labelCol).sort((a, b) => a - b);
    for (const col of priceCols) {
      const ref = grid[firstRow][col].ref;
      const letter = ref.replace(/\d+$/, '');
      const title = text(firstRow - 1, col) || `Cột ${letter}`;
      for (const band of bands) {
        const price = text(band.row, col).match(PRICE);
        // Đơn vị trong ô phải khớp loại dòng, nếu không thì để lưới an toàn báo ra
        if (!price || Boolean(price[2]) !== (band.unit !== 'PER_KG')) continue;
        const cell = grid[band.row][col];
        items.push({
          partnerId,
          partnerName,
          serviceCode: `${partnerId}_${region}_${slug}_${letter}`.slice(0, 36),
          serviceName: `${partnerName} · ${sName} (${title.slice(0, 35)})`,
          regionCode: region,
          destZone: title.slice(0, 65),
          weightFrom: band.from,
          weightTo: band.to,
          rateUnit: band.unit,
          currency: 'VND',
          baseRate: parseVietnameseNumber(price[1]) as number,
          fuelStatus: 'UNKNOWN',
          vatStatus: 'UNKNOWN',
          cellAddress: cell.ref,
          sheetName: sName,
          sheetIndex: sIdx,
          rowIndex: band.row,
          colIndex: col,
          rawValue: cell.val,
          footnote: `Ô ${cell.ref} · Sheet ${sName}`,
          confidence: 'FROM_FILE',
        });
      }
    }
  }
  return items;
}

const NEXT_KG = /^\+?\s*(\d+(?:[.,]\d+)?)\s*KGS?\s*TIẾP\s*THEO/i;

/**
 * "1 KG = 250.000" rồi "+1KG TIẾP THEO = 45.000" (có file ghi "1 KG TIẾP THEO", không dấu cộng): giá kg đầu + giá mỗi bước cộng thêm.
 * Chỉ nhận khi biết điểm dừng (bảng bên dưới bắt đầu ở mức cân nào), nếu không thì để các mức đó bị chặn.
 */
export function addNextKgSteps(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  items: ExtractedExcelItem[],
): void {
  const text = (row: number, col: number) => (grid[row]?.[col]?.val || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const added: ExtractedExcelItem[] = [];
  for (const first of items) {
    if (first.weightFrom !== first.weightTo || first.weightTo <= 0) continue;
    const row = first.rowIndex + 1;
    const labelCol = Object.keys(grid[row] || {}).map(Number).find((c) => c < first.colIndex && NEXT_KG.test(text(row, c)));
    if (labelCol === undefined) continue;
    const size = Number(text(row, labelCol).match(NEXT_KG)![1].replace(',', '.'));
    const price = parseVietnameseNumber(text(row, first.colIndex));
    if (!size || price === null || price === undefined || price <= 0) continue;
    const next = items
      .filter((i) => i.sheetIndex === first.sheetIndex && i.colIndex === first.colIndex && i.rowIndex > row)
      .sort((a, b) => a.rowIndex - b.rowIndex)[0];
    if (!next || next.weightFrom <= first.weightTo + size) continue;
    const cell = grid[row][first.colIndex];
    first.rateUnit = 'PER_SHIPMENT';
    added.push({
      ...first,
      weightFrom: first.weightTo + size,
      weightTo: next.weightFrom - size,
      weightStep: size,
      rateUnit: 'PER_STEP',
      baseRate: price,
      cellAddress: cell.ref,
      rowIndex: row,
      rawValue: cell.val,
      footnote: `Ô ${cell.ref} · Sheet ${first.sheetName} · mỗi ${size}kg tiếp theo`,
    });
  }
  items.push(...added);
}
