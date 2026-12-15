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
/** Tiêu đề bảng phí giao lại/hoàn hàng: các mức theo cân bên dưới là phí, không phải cước. */
const REDELIVERY_TITLE = /^[^\p{L}]*phụ\s*phí\s*giao\s*(?:hàng\s*)?lại/iu;
const TITLE_ROWS_ABOVE = 6;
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

function underRedeliveryTitle(grid: Grid, item: ExtractedExcelItem): boolean {
  for (let row = item.rowIndex - 1; row >= item.rowIndex - TITLE_ROWS_ABOVE; row -= 1) {
    const titled = Object.entries(grid[row] ?? {}).some(
      ([col, cell]) => Number(col) < item.colIndex && REDELIVERY_TITLE.test(cell.val.normalize('NFC')),
    );
    if (titled) return true;
  }
  return false;
}

const UNDER_LABEL = /^(?:<|dưới)\s*\d/iu;

/** Ô nằm trên hàng ghi "< 250Kg" / "Dưới 250KG" (bỏ qua các ô số của cột bên cạnh). */
function onUnderRow(grid: Grid, item: ExtractedExcelItem): boolean {
  for (let col = item.colIndex - 1; col >= 0; col -= 1) {
    const text = grid[item.rowIndex]?.[col]?.val.normalize('NFC').trim();
    if (text && /[\p{L}<]/u.test(text)) return UNDER_LABEL.test(text);
  }
  return false;
}

/**
 * Nhiều bậc "< 250Kg, < 500Kg, …" với số tiền tăng dần là phí trọn gói theo pallet. Đọc thành giá mỗi kg
 * thì số tiền bị nhân với cân nặng.
 */
function palletTiers(grid: Grid, items: ExtractedExcelItem[]): Set<string> {
  const columns = new Map<number, ExtractedExcelItem[]>();
  for (const item of items) {
    if (WRITTEN_PER_KG.test(item.rawValue ?? '') || !onUnderRow(grid, item)) continue;
    columns.set(item.colIndex, [...(columns.get(item.colIndex) ?? []), item]);
  }
  const tiers = new Set<string>();
  for (const column of columns.values()) {
    const sorted = [...column].sort((a, b) => a.rowIndex - b.rowIndex);
    const rising = sorted.every((item, n) => n === 0 || item.baseRate > sorted[n - 1].baseRate);
    if (sorted.length >= 3 && rising) for (const item of sorted) tiers.add(item.cellAddress);
  }
  return tiers;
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
  // Mức cân quay lại từ đầu giữa hai dòng nghĩa là một bảng khác đã bắt đầu, không phải phần nối tiếp
  const restarted = items.some(
    (o) => o.colIndex === item.colIndex && o.rowIndex > last.rowIndex && o.rowIndex < item.rowIndex && o.weightFrom < heaviest,
  );
  return near && !restarted && item.weightFrom >= heaviest && item.currency === last.currency ? last : undefined;
}

/** Tiêu đề cột chỉ là số vùng: bảng dưới cùng lưới dùng chung được. */
const ZONE_HEADING = /^(?:(?:zones?|vùng)\b.*?)?\d{1,2}$/iu;

/**
 * Bảng phụ có tiêu đề mục ("Non-Document Rates") nhưng không ghi lại hàng zone: dùng số zone của bảng ngay
 * trên nó, kèm tên mục để giá hai bảng không mang cùng một tên.
 */
function inheritZones(items: ExtractedExcelItem[]): ExtractedExcelItem[] {
  return items.map((item) => {
    if (!item.sectionChannel || !/^Cột [A-Z]+$/.test(item.destZone)) return item;
    const start = Math.min(
      ...items.filter((o) => o.colIndex === item.colIndex && o.sectionChannel === item.sectionChannel).map((o) => o.rowIndex),
    );
    const above = items.filter((o) => o.colIndex === item.colIndex && o.rowIndex < start && o.sectionChannel !== item.sectionChannel);
    if (above.length === 0) return item;
    const last = above.reduce((a, b) => (b.rowIndex > a.rowIndex ? b : a));
    if (start - last.rowIndex > CONTINUATION_GAP_ROWS || !ZONE_HEADING.test(last.destZone)) return item;
    const section = item.sectionChannel.replace(/[\s:]+$/, '');
    return { ...item, destZone: `${section} · ${last.destZone}`.slice(0, 65) };
  });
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

const WRITTEN_PER_KG = /\/\s*(?:1\s*)?kg(?![\p{L}])/iu;
const WRITTEN_MONEY = /(?:đ|vn[dđ])/iu;
/** Đắt gấp từng này lần mức mỗi kg ngay sau thì không thể là giá mỗi kg. */
const IMPLAUSIBLE_PER_KG = 5;

/** Cùng cột và cùng dịch vụ: mã dịch vụ bị cắt ngắn có thể trùng giữa hai cột, nên phải xét cả cột. */
const sameSeries = (a: ExtractedExcelItem, b: ExtractedExcelItem) => a.colIndex === b.colIndex && a.serviceCode === b.serviceCode;

/**
 * Cột có dòng ghi rõ "/kg" ở mức nặng: các dòng phía trên ghi số tiền không có "/kg" là giá trọn lô
 * ("900.000đ" cho 3–4kg đứng trên "150.000đ/kg"). Ô cùng dòng ở cột bên cạnh được hiểu như nhau.
 */
function asFlatAboveWrittenPerKg(items: ExtractedExcelItem[]): ExtractedExcelItem[] {
  const bare = (i: ExtractedExcelItem) =>
    i.rateUnit === 'PER_KG' && !WRITTEN_PER_KG.test(i.rawValue ?? '') && WRITTEN_MONEY.test(i.rawValue ?? '');
  const flatRows = new Set(
    items
      .filter(
        (i) =>
          bare(i) &&
          items.some((o) => sameSeries(o, i) && o.rowIndex > i.rowIndex && WRITTEN_PER_KG.test(o.rawValue ?? '')),
      )
      .map((i) => i.rowIndex),
  );
  return items.map((i) => (bare(i) && flatRows.has(i.rowIndex) ? { ...i, rateUnit: 'PER_SHIPMENT' } : i));
}

/** "Mỗi kg" mà đắt gấp nhiều lần mức nặng kế tiếp: file không nói rõ trọn lô hay mỗi kg, không tự chọn. */
function unclearUnit(item: ExtractedExcelItem, items: ExtractedExcelItem[], unclear: Set<ExtractedExcelItem>): boolean {
  // Chỉ xét dòng là một khoảng cân; "1 KG" đầu tiên của bảng bước 1kg không phải trường hợp này
  if (item.rateUnit !== 'PER_KG' || item.weightFrom >= item.weightTo || WRITTEN_PER_KG.test(item.rawValue ?? '')) return false;
  const next = items
    .filter((o) => !unclear.has(o) && sameSeries(o, item) && o.rateUnit === 'PER_KG' && o.weightFrom > item.weightFrom)
    .sort((a, b) => a.weightFrom - b.weightFrom)[0];
  return Boolean(next) && item.baseRate >= next.baseRate * IMPLAUSIBLE_PER_KG;
}

/**
 * Dòng cuối "21" sau các mức trọn lô tới 20kg, số tiền chỉ cỡ một kg: là giá mỗi kg từ 21kg.
 */
function asTrailingPerKg(item: ExtractedExcelItem, items: ExtractedExcelItem[]): ExtractedExcelItem {
  if (item.rateUnit !== 'PER_SHIPMENT' || item.weightFrom !== item.weightTo) return item;
  const column = items.filter((o) => sameSeries(o, item));
  if (column.some((o) => o.weightFrom > item.weightFrom)) return item;
  const prev = column.find((o) => o.rowIndex === item.rowIndex - 1 && o.rateUnit === 'PER_SHIPMENT' && o.weightTo < item.weightFrom);
  if (!prev || item.baseRate >= prev.baseRate / 4) return item;
  const perKg = prev.baseRate / prev.weightTo;
  const fits = item.baseRate >= perKg / 2 && item.baseRate <= perKg * 2;
  return fits ? { ...item, rateUnit: 'PER_KG', weightTo: 99999 } : item;
}

/** Cột không tên đứng cạnh cột giảm giá ("100% Off") là bảng phụ phí đặt cạnh, không phải tuyến. */
function besideDiscount(grid: Grid, item: ExtractedExcelItem): boolean {
  return /\d\s*%|\boff\b/i.test(grid[item.rowIndex]?.[item.colIndex - 1]?.val ?? '');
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
    const bad = PRICE_IN_HEADER.test(item.destZone) || rowIsNotPrice(grid, item) || underRedeliveryTitle(grid, item);
    if (bad) rejected.push(item.cellAddress);
    return !bad;
  });

  const tiers = palletTiers(grid, priced);
  const tiered = priced.map((i) => (tiers.has(i.cellAddress) ? { ...i, rateUnit: 'PER_SHIPMENT' as const } : i));
  const united = asFlatAboveWrittenPerKg(tiered).map((i, _index, all) => asTrailingPerKg(asOpenPerKg(i, all), all));
  // Xét từ mức nặng xuống: một ô đã bị giữ lại không được làm mốc so sánh, nếu không nó che ô nhẹ hơn
  const unclear = new Set<ExtractedExcelItem>();
  for (const item of [...united].sort((a, b) => b.weightFrom - a.weightFrom)) {
    if (unclearUnit(item, united, unclear)) unclear.add(item);
  }
  const kept: ExtractedExcelItem[] = [];
  for (const item of united) {
    if (unclear.has(item)) {
      rejected.push(item.cellAddress);
      continue;
    }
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
    if (alone || besideDiscount(grid, item)) rejected.push(item.cellAddress);
    else kept.push(item);
  }
  return { items: inheritZones(kept), rejected };
}

/**
 * "AIR-EU-UPS · ZONE 1 | ZONE 2 | ZONE 3": tiêu đề gộp chỉ ghi tên dịch vụ ở cột đầu.
 * Cột liền kề cùng dòng mang số vùng kế tiếp mà không có tên thì là cùng dịch vụ.
 * Chỉ nối khi cột trước ghi tên hãng: nhãn nước ("Zone 4 · NEPAL") không được lan sang cột sau.
 */
export function continueZoneRun(items: Array<{ rowIndex: number; colIndex: number; destZone: string }>): void {
  const bare = /^zone\s*(\d{1,2})$/i;
  const named = new Map(items.map((i) => [`${i.rowIndex}:${i.colIndex}`, i]));
  for (const item of [...items].sort((a, b) => a.colIndex - b.colIndex)) {
    const number = bare.exec(item.destZone)?.[1];
    if (!number) continue;
    const left = named.get(`${item.rowIndex}:${item.colIndex - 1}`)?.destZone ?? '';
    const previous = new RegExp(`(?<![\\p{L}])(zone\\s*)${Number(number) - 1}(?![\\d,])`, 'iu');
    if (/(?<![A-Za-z])(?:UPS|DHL|FEDEX|TNT)(?![A-Za-z])/i.test(left) && previous.test(left)) {
      item.destZone = left.replace(previous, `$1${number}`);
    }
  }
}
