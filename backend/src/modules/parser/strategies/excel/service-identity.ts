import { ExtractedExcelItem } from './types';

/**
 * Engine báo giá chọn dòng cước chỉ theo mã dịch vụ và mức cân. Một mã mà có hai giá cho cùng mức cân
 * (hai sheet bị cắt tên thành một mã, hai bảng xếp chồng trong một cột) thì khách có thể nhận giá của bảng kia.
 * Mỗi bảng như vậy thành một dịch vụ riêng; bảng nối tiếp (mức cân không chồng nhau) vẫn là một dịch vụ.
 */
export function separateAmbiguousServices(items: ExtractedExcelItem[]): void {
  const byCode = new Map<string, ExtractedExcelItem[]>();
  for (const item of items) {
    const group = byCode.get(item.serviceCode);
    if (group) group.push(item);
    else byCode.set(item.serviceCode, [item]);
  }
  const taken = new Set(byCode.keys());

  for (const [code, group] of byCode) {
    const services: ExtractedExcelItem[][] = [];
    for (const table of splitTables(group)) {
      const home = services.find((service) => !table.some((row) => service.some((other) => conflicts(row, other))));
      if (home) home.push(...table);
      else services.push([...table]);
    }

    for (const service of services.slice(1)) {
      const first = service[0];
      // Hậu tố theo vị trí ô đầu bảng: nạp lại cùng file/bố cục thì ra cùng mã, thêm bảng khác không làm đổi mã cũ.
      const anchor = `s${first.sheetIndex}${first.cellAddress}`.replace(/[^A-Za-z0-9]/g, '');
      let next = `${code.slice(0, Math.max(8, 35 - anchor.length))}_${anchor}`;
      for (let n = 2; taken.has(next); n += 1) next = `${next.replace(/_\d+$/, '')}_${n}`;
      taken.add(next);
      const label = ` · bảng từ ô ${first.cellAddress}`;
      for (const row of service) {
        row.serviceCode = next;
        row.serviceName = `${row.serviceName}${label}`;
      }
    }
  }
}

/** Một bảng = một cột của một sheet, tính tới khi mức cân quay lại từ đầu. */
function splitTables(group: ExtractedExcelItem[]): ExtractedExcelItem[][] {
  const sorted = [...group].sort(
    (a, b) => a.sheetIndex - b.sheetIndex || a.colIndex - b.colIndex || a.rowIndex - b.rowIndex,
  );
  const tables: ExtractedExcelItem[][] = [];
  let previous: ExtractedExcelItem | undefined;
  for (const row of sorted) {
    const continues =
      previous && previous.sheetIndex === row.sheetIndex && previous.colIndex === row.colIndex && (row.weightFrom > previous.weightFrom || row.weightTo > previous.weightTo);
    if (continues) tables[tables.length - 1].push(row);
    else tables.push([row]);
    previous = row;
  }
  return tables;
}

function conflicts(a: ExtractedExcelItem, b: ExtractedExcelItem): boolean {
  return (
    a.rateUnit === b.rateUnit &&
    a.weightFrom <= b.weightTo &&
    b.weightFrom <= a.weightTo &&
    (a.baseRate !== b.baseRate || a.currency !== b.currency)
  );
}
