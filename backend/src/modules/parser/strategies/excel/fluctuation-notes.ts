import { ExtractedSurchargeRule } from './types';
import { FLUCTUATION_RULE_NAME, TRUCKING_RULE_NAME } from '../../../../domain/quote-coverage';
import type { CountryFee } from '../../../../domain/country-fees';

type Grid = Record<number, Record<number, { val: string; ref: string }>>;

/** "chưa/không (bao) gồm ..." trong cùng một vế; có chữ "đã" xen giữa thì khoản sau là khoản đã gồm. */
const NOT_INCLUDED = '(?:(?:chưa|không)\\s*(?:bao\\s*)?gồm|chưa(?=\\s*phí))(?:(?!đã)[^.\\n]){0,60}?';
/** Phụ phí theo kg, theo mùa hoặc theo nước đến: máy không tự tính được. */
const VARIABLE_FEE = '(?:phí\\s*biến\\s*đ(?:ộ|ô)ng|cao\\s*điểm|phí\\s*nhu\\s*cầu|phí\\s*môi\\s*trường|surge)';
const EXCLUDED_TEXT = new RegExp(
  `${NOT_INCLUDED}${VARIABLE_FEE}|^[^\\p{L}]*(?:phụ\\s*)?phí\\s*biến\\s*đ(?:ộ|ô)ng.{0,40}chưa\\s*(?:bao\\s*)?gồm`,
  'iu',
);
/** Phí giao/lấy hàng nội địa; "phí phát sinh" không thuộc nhóm này. */
const TRUCKING_EXCLUDED = new RegExp(`${NOT_INCLUDED}(?:trucking|phí\\s*ship(?!\\p{L})|phí\\s*pick\\s*up|phí\\s*phát\\s*tại)`, 'iu');
/** Tiêu đề cột số tiền của bảng phí biến động theo nước ("Phí ++ (VNĐ/kg)"). */
const AMOUNT_HEADER = /^phí\s*\+\+|phí\s*biến\s*đ(?:ộ|ô)ng.*chưa\s*(?:bao\s*)?gồm/iu;
const COUNTRY_HEADER = /nước|country/iu;
const MIN_TABLE_ROWS = 3;
const MAX_GAP_ROWS = 2;
const NAMES_PER_AMOUNT = 4;

const clean = (value: string | undefined) => (value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
const amountOf = (value: string) => (/^\d+(?:\.\d+)?$/.test(value) ? Number(value) : undefined);

interface FeeTable {
  headerRef: string;
  header: string;
  /** số tiền/kg → tên nước */
  byAmount: Map<number, string[]>;
  /** Đủ mọi nước, để báo giá nêu đúng mức của nước nhận */
  fees: CountryFee[];
}

function readTable(grid: Grid, rows: number[], headerRow: number, col: number): FeeTable | undefined {
  const headerCells = grid[headerRow];
  const left = [1, 2, 3].map((step) => col - step).filter((c) => c >= 0);
  const countryCol = left.find((c) => COUNTRY_HEADER.test(clean(headerCells[c]?.val))) ?? left.find((c) => headerCells[c]);
  if (countryCol === undefined) return undefined;

  const byAmount = new Map<number, string[]>();
  const fees: CountryFee[] = [];
  const allInCol = /all\s*in/i.test(clean(headerCells[col + 1]?.val)) ? col + 1 : undefined;
  let count = 0;
  let last = headerRow;
  for (const row of rows) {
    if (row <= headerRow) continue;
    if (row - last > MAX_GAP_ROWS + 1) break;
    const amount = amountOf(clean(grid[row][col]?.val));
    const country = clean(grid[row][countryCol]?.val);
    if (amount === undefined || !/\p{L}{2}/u.test(country)) continue;
    byAmount.set(amount, [...(byAmount.get(amount) ?? []), country]);
    const allIn = allInCol === undefined ? undefined : amountOf(clean(grid[row][allInCol]?.val));
    fees.push({ country, perKg: amount, ...(allIn === undefined ? {} : { allInPerKg: allIn }), cell: grid[row][col]!.ref });
    count += 1;
    last = row;
  }
  if (count < MIN_TABLE_ROWS) return undefined;
  return { headerRef: headerCells[col].ref, header: clean(headerCells[col].val), byAmount, fees };
}

const describe = (table: FeeTable) =>
  `Bảng "${table.header}" bắt đầu ở ô ${table.headerRef}: ` +
  [...table.byAmount]
    .sort(([a], [b]) => a - b)
    .map(([amount, names]) => {
      const more = names.length > NAMES_PER_AMOUNT ? `… (${names.length} nước)` : '';
      return `${amount.toLocaleString('vi-VN')}/kg — ${names.slice(0, NAMES_PER_AMOUNT).join(', ')}${more}`;
    })
    .join('; ');

/**
 * Khoản file nói là nằm ngoài giá mà máy không tính được: phụ phí biến động/cao điểm/nhu cầu/môi
 * trường, và phí trucking. Không tự cộng, chỉ giữ một lưu ý cho sheet đó để báo giá khóa gửi khách.
 */
export function extractFluctuationNotes(grid: Grid, sName: string, partnerId: string): ExtractedSurchargeRule[] {
  const rows = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const tables: FeeTable[] = [];
  let statement: { ref: string; text: string; row: number } | undefined;
  let trucking: { ref: string; text: string; row: number } | undefined;
  let headerRowFound: number | undefined;

  for (const row of rows) {
    for (const [col, cell] of Object.entries(grid[row])) {
      const text = clean(cell.val);
      if (AMOUNT_HEADER.test(text)) {
        const table = readTable(grid, rows, row, Number(col));
        if (table) {
          tables.push(table);
          headerRowFound ??= row;
          continue;
        }
      }
      if (!statement && EXCLUDED_TEXT.test(text)) statement = { ref: cell.ref, text, row };
      if (!trucking && TRUCKING_EXCLUDED.test(text)) trucking = { ref: cell.ref, text, row };
    }
  }

  const titleSaysExcluded = EXCLUDED_TEXT.test(clean(sName));
  const rule = (code: string, name: string, row: number, notes: string): ExtractedSurchargeRule => ({
    partnerId,
    ruleCategory: 'UNSUPPORTED_RULE',
    chargeScope: 'SHIPMENT_CONDITIONAL',
    targetRegion: 'MULTI_ZONE',
    commodityCode: `${code}_${sName.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase().slice(0, 30)}`,
    commodityNameVi: name,
    surchargeAmount: 0,
    surchargeUnit: 'NOTE_ONLY',
    currency: 'VND',
    ruleStatusOverride: 'NEED_REVIEW',
    sourceSheetName: sName,
    sourceRowIndex: row,
    notes: notes.slice(0, 1500),
  });
  const found = trucking ? [rule('TRUCKING', TRUCKING_RULE_NAME, trucking.row, `Ô ${trucking.ref}: ${trucking.text}`)] : [];
  if (tables.length === 0 && !statement && !titleSaysExcluded) return found;

  const notes = [
    ...(statement ? [`Ô ${statement.ref}: ${statement.text}`] : []),
    ...(titleSaysExcluded ? [`Tên sheet: ${clean(sName)}`] : []),
    ...tables.map(describe),
  ].join(' | ');

  const fees = tables.flatMap((table) => table.fees);
  const fluctuation = rule('FLUCTUATION', FLUCTUATION_RULE_NAME, headerRowFound ?? statement?.row ?? rows[0] ?? 1, notes);
  return [...found, fees.length ? { ...fluctuation, tiersJson: JSON.stringify({ countryFees: fees }) } : fluctuation];
}

/** Khoản mà sheet đã có mức cao điểm để máy tự cộng thì không còn nằm ngoài giá. */
export function dropChargedFees(rules: ExtractedSurchargeRule[]): ExtractedSurchargeRule[] {
  const peakSheets = new Set(
    rules.filter((r) => r.ruleCategory === 'MANDATORY_FEE' && r.commodityCode?.includes('PEAK') && r.surchargeAmount > 0).map((r) => r.sourceSheetName),
  );
  return rules.filter(
    (r) => r.commodityNameVi !== FLUCTUATION_RULE_NAME || !peakSheets.has(r.sourceSheetName) || /biến\s*đ(?:ộ|ô)ng|môi\s*trường/iu.test(r.notes || ''),
  );
}

/** Tiêu đề cột giá ghi phí xe tải nằm ngoài cước: "CƯỚC /KG + PHÍ TRUCK", "check phí giao hàng xe tải". */
const TRUCK_IN_HEADER = /\+\s*phí\s*(?:truck(?:ing)?|xe\s*tải)(?![\p{L}])|check\s*phí\s*giao\s*hàng\s*xe\s*tải/iu;

/**
 * Cột giá mà tiêu đề nói còn cộng phí xe tải: gắn lưu ý cho đúng dịch vụ của cột đó, để báo giá
 * dịch vụ ấy bị khóa gửi khách, còn các cột khác cùng sheet thì không.
 */
export function truckColumnNotes(
  items: Array<{ sheetName: string; serviceCode: string; destZone?: string; serviceName?: string; rowIndex: number; cellAddress: string }>,
  rules: ExtractedSurchargeRule[],
  partnerId: string,
): ExtractedSurchargeRule[] {
  const sheetWide = new Set(rules.filter((r) => r.commodityNameVi === TRUCKING_RULE_NAME && !r.serviceCode).map((r) => r.sourceSheetName));
  const first = new Map<string, (typeof items)[number]>();
  for (const item of items) {
    if (sheetWide.has(item.sheetName)) continue;
    if (!TRUCK_IN_HEADER.test(`${item.destZone || ''} ${item.serviceName || ''}`.normalize('NFC'))) continue;
    const key = `${item.sheetName}\u0000${item.serviceCode}`;
    const seen = first.get(key);
    if (!seen || item.rowIndex < seen.rowIndex) first.set(key, item);
  }
  return [...first.values()].map((item) => ({
    partnerId,
    ruleCategory: 'UNSUPPORTED_RULE',
    chargeScope: 'SHIPMENT_CONDITIONAL',
    targetRegion: 'MULTI_ZONE',
    serviceCode: item.serviceCode,
    commodityCode: `TRUCKING_${item.serviceCode.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase().slice(-40)}`,
    commodityNameVi: TRUCKING_RULE_NAME,
    surchargeAmount: 0,
    surchargeUnit: 'NOTE_ONLY',
    currency: 'VND',
    ruleStatusOverride: 'NEED_REVIEW',
    sourceSheetName: item.sheetName,
    sourceRowIndex: item.rowIndex,
    notes: `Cột của ô ${item.cellAddress} ghi: ${(item.destZone || item.serviceName || '').slice(0, 200)}. Giá cột này chưa gồm phí xe tải.`,
  }));
}
