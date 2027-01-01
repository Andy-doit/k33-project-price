import { ExtractedSurchargeRule } from './types';
import { analyzeMoneyText } from '../../money-text';
import { detectRegion } from './cells';
import { detectSurchargeCurrency, FEE_RANGE } from './money-detect';

type Grid = Record<number, Record<number, { val: string; ref: string }>>;

const NAME_HEADER = /^(?:tên\s*)?(?:mặt\s*hàng|loại\s*hàng)/iu;
const FEE_HEADER = /^(?:phụ\s*thu\s*(?:an\s*ninh|hải\s*quan)|đơn\s*giá\s*phụ\s*thu)/iu;
const NOTE_HEADER = /^(?:note|ghi\s*chú|lưu\s*ý)/iu;
const CONTACT_HEADER = /^liên\s*hệ/iu;
const UNIT_HEADER = /^đơn\s*vị/iu;
/** Chữ cho thấy mức phí phụ thuộc điều kiện: không được lấy một con số làm mức chung. */
const CONDITIONAL = /check|kiểm\s*tra|tùy|tối\s*thiểu|không\s*nhận|từ\s*\d|dưới|trên|bao\s*(?:xuất|nhập)|\bmin\b|[<>≤≥]/iu;
/** Dòng tên mục trong danh sách không có hàng tiêu đề ("* Phụ thu chi An Ninh:"). */
const SECTION_LINE = /phụ\s*(?:phí|thu)/iu;
const CHECK_LIST_SHEET = /CHECK\s*PH[ỤU]\s*TH[UỤ]/;
const MIN_LIST_ITEMS = 5;
const NOTE_NEEDS_CHECK = /check/iu;
const FOOTER = /^(?:\*|👉|lưu\s*ý)/iu;
const FOOTER_FEE = /phụ\s*thu/iu;
const SEA_SECTION = /(?:phụ\s*(?:phí|thu)).{0,20}đường\s*biển/iu;

const clean = (value: string | undefined) => (value || '').normalize('NFC').replace(/\s+/g, ' ').trim();

function unitOf(text: string): 'PER_KG' | 'PER_ITEM' | 'PER_SHIPMENT' {
  const unit = text.toLowerCase().match(/\/\s*(?:1\s*)?(\p{L}+)/u)?.[1];
  if (!unit || ['bill', 'lô', 'đơn', 'shipment'].includes(unit)) return 'PER_SHIPMENT';
  return unit === 'kg' ? 'PER_KG' : 'PER_ITEM';
}

type Unit = 'PER_KG' | 'PER_ITEM' | 'PER_PACKAGE' | 'PER_SHIPMENT';

interface Columns {
  name: number;
  fees: Array<{ col: number; label: string }>;
  note?: number;
  contact?: number;
  unit?: number;
}

function headerOf(row: Grid[number]): Columns | undefined {
  const cells = Object.entries(row).map(([col, c]) => ({ col: Number(col), val: clean(c.val) }));
  const name = cells.find((c) => NAME_HEADER.test(c.val));
  const fees = cells.filter((c) => FEE_HEADER.test(c.val));
  if (!name || fees.length === 0) return undefined;
  const find = (pattern: RegExp) => cells.find((c) => pattern.test(c.val))?.col;
  return {
    name: name.col,
    fees: fees.map((c) => ({ col: c.col, label: c.val })),
    note: find(NOTE_HEADER),
    contact: find(CONTACT_HEADER),
    unit: find(UNIT_HEADER),
  };
}

/** Số tiền trong ô phí; ô chỉ có số trần ("30000") trong cột phụ thu là số tiền VND. */
function amountsOf(text: string): number[] {
  if (/^\d{4,9}$/.test(text)) return [Number(text)];
  return [...new Set(analyzeMoneyText(text).amounts.map((m) => m.value))];
}

/** Đơn vị ghi sau số tiền, nếu không có thì ở cột "Đơn vị tính"; không xác định được thì trả undefined. */
function unitFor(feeText: string, unitColumn: string | undefined): Unit | undefined {
  // "/100gram" hay "/kg/kiện": không quy được về một đơn vị
  if (/\/\s*\d{2,}/.test(feeText) || /\/\s*\p{L}+\s*\/\s*\p{L}+/u.test(feeText)) return undefined;
  const written = feeText.toLowerCase().match(/\/\s*(?:1\s*)?(\p{L}+)/u)?.[1];
  const unit = written ?? unitColumn?.toLowerCase();
  if (unit === undefined) return 'PER_SHIPMENT';
  if (!unit) return undefined;
  if (['bill', 'lô', 'đơn', 'shipment'].includes(unit)) return 'PER_SHIPMENT';
  // "/kiện" nhân ô Số kiện như phụ phí ảnh, không hỏi số món
  if (unit === 'kiện' || unit === 'kien') return 'PER_PACKAGE';
  return unit === 'kg' ? 'PER_KG' : 'PER_ITEM';
}

interface RuleSource {
  partnerId: string;
  sheetName: string;
}

const slugOf = (sheetName: string) =>
  sheetName.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toUpperCase().slice(0, 20);

function ruleBase(src: RuleSource, key: string, row: number, name: string, notes: string, suffix: string) {
  return {
    partnerId: src.partnerId,
    ruleCategory: 'COMMODITY' as const,
    chargeScope: 'SHIPMENT_CONDITIONAL' as const,
    targetRegion: detectRegion(src.sheetName.toUpperCase(), ''),
    commodityCode: `HQ_${slugOf(src.sheetName)}_${key}`,
    commodityNameVi: `${name.slice(0, 80 - suffix.length)}${suffix}`,
    sourceSheetName: src.sheetName,
    sourceRowIndex: row,
    notes: notes.slice(0, 1500),
  };
}

const heldRule = (base: ReturnType<typeof ruleBase>): ExtractedSurchargeRule => ({
  ...base,
  surchargeAmount: 0,
  surchargeUnit: 'MANUAL_CHECK_CASE',
  currency: 'VND',
  ruleStatusOverride: 'HOLD',
});

const pricedRule = (base: ReturnType<typeof ruleBase>, feeText: string, amount: number, unit: Unit): ExtractedSurchargeRule => ({
  ...base,
  surchargeAmount: amount,
  surchargeUnit: unit,
  currency: detectSurchargeCurrency(feeText),
  ruleStatusOverride: 'NEED_REVIEW',
});

/**
 * Danh sách không có hàng tiêu đề: cột trái là tên hàng, một ô bên phải là mức phí,
 * chia mục bằng dòng "Phụ thu ...". Ít hơn 5 mặt hàng thì không coi là danh sách.
 */
function extractPlainList(grid: Grid, src: RuleSource): ExtractedSurchargeRule[] {
  const rules: ExtractedSurchargeRule[] = [];
  let section = '';
  for (const row of Object.keys(grid).map(Number).sort((x, y) => x - y)) {
    const cells = Object.keys(grid[row])
      .map(Number)
      .sort((x, y) => x - y)
      .map((col) => ({ ref: grid[row][col].ref, text: clean(grid[row][col].val) }))
      .filter((c) => c.text);
    if (cells.length === 1 && SECTION_LINE.test(cells[0].text) && analyzeMoneyText(cells[0].text).amounts.length === 0) {
      section = ` (${cells[0].text.replace(/^[^\p{L}]+|[\s:]+$/gu, '').replace(/^phụ\s*(?:phí|thu)\s*(?:chi\s*)?/iu, '').slice(0, 30)})`;
      continue;
    }
    if (cells.length !== 2) continue;
    const [name, fee] = cells;
    const amounts = amountsOf(fee.text);
    const isFee = amounts.length > 0 || /check/iu.test(fee.text);
    if (!isFee || !/\p{L}{2}/u.test(name.text)) continue;
    const base = ruleBase(src, String(row), row, name.text, `Ô ${fee.ref}: ${fee.text}`, section);
    const unit = unitFor(fee.text, undefined);
    rules.push(
      amounts.length === 1 && unit && !CONDITIONAL.test(fee.text) && !FEE_RANGE.test(fee.text) ? pricedRule(base, fee.text, amounts[0], unit) : heldRule(base),
    );
  }
  return rules.length >= MIN_LIST_ITEMS ? rules : [];
}

/** Danh sách chỉ có tên hàng phải hỏi phí ("DS HÀNG CẦN CHECK PHỤ THU"): giữ HOLD từng mặt hàng. */
function extractCheckList(grid: Grid, src: RuleSource): ExtractedSurchargeRule[] {
  const rowNums = Object.keys(grid).map(Number).sort((x, y) => x - y);
  return rowNums.flatMap((headerRow) =>
    Object.entries(grid[headerRow])
      .filter(([, c]) => NAME_HEADER.test(clean(c.val)))
      .flatMap(([col]) =>
        rowNums
          .filter((row) => row > headerRow)
          .flatMap((row) => {
            const cell = grid[row][Number(col)];
            const name = clean(cell?.val);
            if (!name) return [];
            const notes = `Ô ${cell.ref}: file yêu cầu hỏi mức phụ thu trước khi nhận`;
            return [heldRule(ruleBase(src, `${row}_${col}`, row, name, notes, ' (cần check)'))];
          }),
      ),
  );
}

/**
 * Bảng phụ thu theo mặt hàng nhận ra qua tiêu đề cột "MẶT HÀNG/LOẠI HÀNG" + "PHỤ THU .../ĐƠN GIÁ PHỤ THU".
 * Một sheet có thể có nhiều bảng nối tiếp (đường bay, đường biển). Mỗi mặt hàng thành một quy tắc.
 * Chỉ khi đúng MỘT ô phí ghi đúng MỘT số tiền, rõ đơn vị, không kèm điều kiện, mới lấy số
 * (vẫn chờ người duyệt); còn lại giữ HOLD kèm nguyên văn để báo giá thủ công.
 * Trả mảng rỗng nếu sheet không có dạng bảng này.
 */
export function extractItemFeeTable(grid: Grid, sName: string, partnerId: string): ExtractedSurchargeRule[] {
  const rowNums = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const src: RuleSource = { partnerId, sheetName: sName };
  const upper = sName.normalize('NFC').toUpperCase();
  if (CHECK_LIST_SHEET.test(upper)) return extractCheckList(grid, src);

  const rules: ExtractedSurchargeRule[] = [];
  let columns: Columns | undefined;
  let section = '';
  const base = (row: number, name: string, notes: string) => ruleBase(src, String(row), row, name, notes, section);
  const held = (row: number, name: string, notes: string) => heldRule(base(row, name, notes));

  for (const row of rowNums) {
    const cells = grid[row];
    const header = headerOf(cells);
    if (header) {
      columns = header;
      continue;
    }
    const firstCol = Math.min(...Object.keys(cells).map(Number).filter((col) => clean(cells[col].val)));
    const first = cells[firstCol];
    const firstText = clean(first?.val);
    if (SEA_SECTION.test(firstText)) {
      section = ' (đường biển)';
      continue;
    }
    if (!columns) continue;
    // Đoạn lưu ý cuối bảng: khoản phụ thu viết thành câu vẫn phải được giữ lại
    if (FOOTER.test(firstText)) {
      if (FOOTER_FEE.test(firstText)) rules.push(held(row, 'Lưu ý phụ thu cuối bảng', `Ô ${first.ref}: ${firstText}`));
      continue;
    }
    const at = (col: number | undefined) => (col === undefined ? '' : clean(cells[col]?.val));
    const name = at(columns.name);
    // Bỏ dòng đánh mã cột "C1 | C2 | C3"
    if (!name || /^C\d+$/i.test(name)) continue;

    const fees = columns.fees
      .map(({ col, label }) => ({ label, ref: cells[col]?.ref, text: at(col) }))
      .filter((f) => f.text);
    const note = at(columns.note);
    const contact = at(columns.contact);
    const unitColumn = columns.unit === undefined ? undefined : at(columns.unit);
    // Dòng tên nhóm ("Phụ Phí HQ đường bay -HCM"): không phí, không đơn vị, không liên hệ
    if (columns.unit !== undefined && fees.length === 0 && !unitColumn && !contact) continue;
    const quoted = [
      ...fees.map((f) => `${f.label} (ô ${f.ref}): ${f.text}`),
      ...(contact ? [`Liên hệ: ${contact}`] : []),
      ...(note ? [`Ghi chú: ${note}`] : []),
    ].join(' | ');

    if (fees.length === 0) {
      rules.push(held(row, name, quoted || `Ô ${cells[columns.name].ref}: không ghi mức phí`));
      continue;
    }
    const amounts = amountsOf(fees[0].text);
    const unit = unitFor(fees[0].text, unitColumn);
    const single =
      fees.length === 1 &&
      amounts.length === 1 &&
      !contact &&
      !CONDITIONAL.test(fees[0].text) &&
      !FEE_RANGE.test(fees[0].text) &&
      !NOTE_NEEDS_CHECK.test(note) &&
      analyzeMoneyText(note).amounts.every((m) => m.value === amounts[0]);
    if (!single || !unit) {
      rules.push(held(row, name, quoted));
      continue;
    }
    rules.push(pricedRule(base(row, name, quoted), fees[0].text, amounts[0], unit));
  }
  if (!columns && /PH[ỤU]\s*TH[UỤ]/.test(upper)) return extractPlainList(grid, src);
  return rules;
}
