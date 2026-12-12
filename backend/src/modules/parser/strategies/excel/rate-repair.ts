import { ExtractedExcelItem } from './types';

type Grid = Record<number, Record<number, { val: string; ref: string }>>;

/** Nhãn đầu dòng cho thấy dòng đó là phí hoặc ô tính thể tích, không phải dòng giá theo cân. */
const NOT_A_PRICE_ROW = /^\s*(?:phụ\s*(?:phí|thu)|gross\s*weight|chiều\s*(?:dài|rộng|cao)|volume\s*weight)/iu;
/** Tiêu đề cột chứa luôn đơn giá ("187.000 VND/kg"): đó là bảng phụ đặt cạnh, không phải tuyến. */
const PRICE_IN_HEADER = /\d{1,3}(?:[.,]\d{3})+\s*VN[DĐ]\s*\/\s*kg/iu;
/** Cột chưa có tên tuyến: "Cột X", hoặc tiêu đề chỉ nói cách tính ("CƯỚC 1KG"). */
const UNNAMED = /^(?:Cột [A-Z]+(?: ·|$)|(?:cước|giá)\s*1\s*kg$)/iu;
/** Khối nối tiếp phải nằm gần bảng phía trên. */
const CONTINUATION_GAP_ROWS = 10;
const MAX_BLANK_COLS = 2;

/** Chỉ xét các ô cùng khối với ô giá (đi sang trái tới khi gặp khoảng trống quá 2 cột), không xét ghi chú ở xa. */
function rowIsNotPrice(grid: Grid, item: ExtractedExcelItem): boolean {
  const row = grid[item.rowIndex] ?? {};
  let gap = 0;
  for (let col = item.colIndex - 1; col >= 0 && gap <= MAX_BLANK_COLS; col -= 1) {
    const text = row[col]?.val.normalize('NFC').trim();
    if (!text) {
      gap += 1;
      continue;
    }
    gap = 0;
    if (NOT_A_PRICE_ROW.test(text)) return true;
  }
  return false;
}

/**
 * Cột không có tiêu đề riêng: nếu là phần nối tiếp (mức cân nặng hơn) ngay dưới một cột đã có tên
 * thì dùng lại tên tuyến đó; nhờ vậy mức "21+" không bị tách thành tuyến vô danh.
 */
function namedParent(item: ExtractedExcelItem, items: ExtractedExcelItem[]): ExtractedExcelItem | undefined {
  const above = items.filter(
    (o) => o.colIndex === item.colIndex && o.rowIndex < item.rowIndex && !UNNAMED.test(o.destZone),
  );
  if (above.length === 0) return undefined;
  const last = above.reduce((a, b) => (b.rowIndex > a.rowIndex ? b : a));
  const service = above.filter((o) => o.serviceCode === last.serviceCode);
  const heaviest = Math.max(...service.map((o) => o.weightTo));
  const near = item.rowIndex - last.rowIndex <= CONTINUATION_GAP_ROWS;
  return near && item.weightFrom >= heaviest && item.currency === last.currency ? last : undefined;
}

/**
 * Dòng "100" nằm ngay dưới "45 - 100" với số tiền cỡ giá mỗi kg là mức "từ 100kg, tính theo kg",
 * không phải giá trọn lô 100kg.
 */
function asOpenPerKg(item: ExtractedExcelItem, items: ExtractedExcelItem[]): ExtractedExcelItem {
  if (item.rateUnit !== 'PER_SHIPMENT' || item.weightFrom !== item.weightTo) return item;
  const band = items.find(
    (o) =>
      o.colIndex === item.colIndex &&
      o.rowIndex === item.rowIndex - 1 &&
      o.rateUnit === 'PER_KG' &&
      o.weightFrom < o.weightTo &&
      o.weightTo === item.weightFrom &&
      item.baseRate >= o.baseRate / 2 &&
      item.baseRate <= o.baseRate * 2,
  );
  return band ? { ...item, rateUnit: 'PER_KG', weightTo: 99999 } : item;
}

/**
 * Loại ô số không phải giá cước và gắn lại tên cho khối nối tiếp.
 * Ô bị loại được trả về trong `rejected` để hiện ở danh sách "chưa đọc", không biến mất im lặng.
 */
export function repairRateItems(
  grid: Grid,
  items: ExtractedExcelItem[],
): { items: ExtractedExcelItem[]; rejected: string[] } {
  const rejected: string[] = [];
  const priced = items.filter((item) => {
    const bad = PRICE_IN_HEADER.test(item.destZone) || rowIsNotPrice(grid, item);
    if (bad) rejected.push(item.cellAddress);
    return !bad;
  });

  const kept: ExtractedExcelItem[] = [];
  for (const item of priced.map((i) => asOpenPerKg(i, priced))) {
    if (!UNNAMED.test(item.destZone)) {
      kept.push(item);
      continue;
    }
    const parent = namedParent(item, priced);
    if (parent) {
      const { serviceCode, serviceName, destZone, regionCode } = parent;
      kept.push({ ...item, serviceCode, serviceName, destZone, regionCode });
      continue;
    }
    // Một ô số đơn độc trong cột không tiêu đề là số lạc cạnh bảng
    const alone = priced.filter((o) => o.colIndex === item.colIndex).length === 1 && item.weightFrom === item.weightTo;
    if (alone) rejected.push(item.cellAddress);
    else kept.push(item);
  }
  return { items: kept, rejected };
}
