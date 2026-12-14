/**
 * Lưu mọi dòng có dữ liệu của mọi sheet vào DB, không phụ thuộc bộ đọc giá có hiểu bảng hay không.
 * Danh sách dải mã bưu chính (Country | Low | High) được tách thêm cột để tra được bằng truy vấn.
 */
import { readSourceSheets, type SourceRow, type SourceSheet } from './source-workbook';

export interface SheetRowRecord {
  receiptId: string;
  sheetName: string;
  rowIndex: number;
  /** {"A":"Angola","C":"000000"}: theo chữ cột */
  cellsJson: string;
  country: string | null;
  lowCode: string | null;
  highCode: string | null;
}

interface RangeColumns {
  row: number;
  country: string;
  low: string;
  high: string;
}

const column = (address: string) => address.replace(/\d+$/, '');

function rangeHeader(rows: SourceRow[]): RangeColumns | undefined {
  for (const row of rows.slice(0, 30)) {
    const find = (title: RegExp) => row.cells.find((c) => title.test(c.value));
    const country = find(/^country$/i);
    const low = find(/^low$/i);
    const high = find(/^high$/i);
    if (country && low && high) return { row: row.row, country: column(country.address), low: column(low.address), high: column(high.address) };
  }
  return undefined;
}

export function sheetRowRecords(sheets: SourceSheet[], receiptId: string): SheetRowRecord[] {
  return sheets.flatMap((sheet) => {
    const range = rangeHeader(sheet.rows);
    return sheet.rows.map((row) => {
      const cells = Object.fromEntries(row.cells.map((c) => [column(c.address), c.value]));
      const data = range && row.row > range.row && cells[range.country] && cells[range.low] ? range : undefined;
      return {
        receiptId,
        sheetName: sheet.name,
        rowIndex: row.row,
        cellsJson: JSON.stringify(cells),
        country: data ? cells[data.country] : null,
        lowCode: data ? cells[data.low] : null,
        highCode: data ? (cells[data.high] ?? cells[data.low]) : null,
      };
    });
  });
}

export const workbookRowRecords = (buffer: Buffer, receiptId: string): SheetRowRecord[] => sheetRowRecords(readSourceSheets(buffer), receiptId);
