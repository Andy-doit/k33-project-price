import { ExtractedSurchargeRule } from './types';
import { FLUCTUATION_RULE_NAME } from '../../../../domain/quote-coverage';

type Grid = Record<number, Record<number, { val: string; ref: string }>>;

/** File nói rõ phí biến động nằm ngoài giá. "Đã có/đã gồm phí biến động" không khớp. */
const EXCLUDED_TEXT =
  /chưa\s*(?:(?:bao\s*)?gồm\s*)?phí\s*biến\s*đ(?:ộ|ô)ng|phí\s*biến\s*đ(?:ộ|ô)ng.{0,60}chưa\s*(?:bao\s*)?gồm/iu;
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
}

function readTable(grid: Grid, rows: number[], headerRow: number, col: number): FeeTable | undefined {
  const headerCells = grid[headerRow];
  const left = [1, 2, 3].map((step) => col - step).filter((c) => c >= 0);
  const countryCol = left.find((c) => COUNTRY_HEADER.test(clean(headerCells[c]?.val))) ?? left.find((c) => headerCells[c]);
  if (countryCol === undefined) return undefined;

  const byAmount = new Map<number, string[]>();
  let count = 0;
  let last = headerRow;
  for (const row of rows) {
    if (row <= headerRow) continue;
    if (row - last > MAX_GAP_ROWS + 1) break;
    const amount = amountOf(clean(grid[row][col]?.val));
    const country = clean(grid[row][countryCol]?.val);
    if (amount === undefined || !/\p{L}{2}/u.test(country)) continue;
    byAmount.set(amount, [...(byAmount.get(amount) ?? []), country]);
    count += 1;
    last = row;
  }
  if (count < MIN_TABLE_ROWS) return undefined;
  return { headerRef: headerCells[col].ref, header: clean(headerCells[col].val), byAmount };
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
 * Phí biến động tính theo kg và theo nước đến, file để ngoài giá. Máy không tự cộng (chưa rõ cách
 * ghép với xăng dầu, VAT và phần giảm giá) mà giữ một lưu ý cho sheet đó để báo giá cảnh báo.
 */
export function extractFluctuationNotes(grid: Grid, sName: string, partnerId: string): ExtractedSurchargeRule[] {
  const rows = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const tables: FeeTable[] = [];
  let statement: { ref: string; text: string; row: number } | undefined;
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
    }
  }

  const titleSaysExcluded = EXCLUDED_TEXT.test(clean(sName));
  if (tables.length === 0 && !statement && !titleSaysExcluded) return [];

  const notes = [
    ...(statement ? [`Ô ${statement.ref}: ${statement.text}`] : []),
    ...(titleSaysExcluded ? [`Tên sheet: ${clean(sName)}`] : []),
    ...tables.map(describe),
  ].join(' | ');

  return [
    {
      partnerId,
      ruleCategory: 'UNSUPPORTED_RULE',
      chargeScope: 'SHIPMENT_CONDITIONAL',
      targetRegion: 'MULTI_ZONE',
      commodityCode: `FLUCTUATION_${sName.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase().slice(0, 30)}`,
      commodityNameVi: FLUCTUATION_RULE_NAME,
      surchargeAmount: 0,
      surchargeUnit: 'NOTE_ONLY',
      currency: 'VND',
      ruleStatusOverride: 'NEED_REVIEW',
      sourceSheetName: sName,
      sourceRowIndex: headerRowFound ?? statement?.row ?? rows[0] ?? 1,
      notes: notes.slice(0, 1500),
    },
  ];
}
