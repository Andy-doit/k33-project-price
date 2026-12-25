import { createHash } from 'crypto';
import { FuelStatus } from '@domain/models';
import { partnerKey } from '@domain/partner-code';
import { parseVietnameseNumber } from '../money-text';
import { detectCurrencyToken, isAmbiguousForeignGrouping } from './excel/cells';
import { readSheetNotes } from './excel/rate-tables';

const CSV_CODE_MAX = 36;

/**
 * Mã dịch vụ CSV từ các phần định danh (đại lý, vùng, tên dịch vụ, cột). Engine chọn giá theo mã + mức cân,
 * nên hai dịch vụ khác nhau không được ra cùng mã. Mã ngắn giữ nguyên như cũ; mã dài thì cắt và thêm 6 ký tự
 * băm của mã đầy đủ, thay vì cắt mất phần cuối (vùng, cột) như trước.
 */
function csvServiceCode(parts: string[]): string {
  const full = parts.map(partnerKey).filter(Boolean).join('_');
  if (full.length <= CSV_CODE_MAX) return full;
  const hash = createHash('sha1').update(full).digest('hex').slice(0, 6).toUpperCase();
  return `${full.slice(0, CSV_CODE_MAX - 7).replace(/_+$/, '')}_${hash}`;
}

/** "1.250.000" -> 1250000 · "0,5" -> 0.5 · chữ lẫn số -> NaN */
function parseCsvNumber(raw: string | undefined): number {
  const cleaned = (raw || '').replace(/\s+/g, '').replace(/(?:vnđ|vnd|đ|usd|\$)$/i, '');
  return /^\d+(?:[.,]\d+)*$/.test(cleaned) ? parseVietnameseNumber(cleaned) : Number.NaN;
}

const MONEY_TOKEN = '(?:US\\$|C\\$|A\\$|\\$|€|£|USD|EUR|EURO|AUD|CAD|GBP|NZD|SGD|VNĐ|VND|Đ)';
const CSV_MONEY = new RegExp(`^(${MONEY_TOKEN})?(\\d+(?:[.,]\\d+)*)(${MONEY_TOKEN})?$`, 'iu');

/** Loại tiền ghi ở tiêu đề cột ("rate_usd", "Zone 1 (USD)"); không ghi thì là VND như trước. */
function headerCurrency(header: string | undefined): string {
  return detectCurrencyToken((header || '').normalize('NFC').toUpperCase().replace(/_/g, ' ')) ?? 'VND';
}

/**
 * Giá trong một ô CSV kèm loại tiền: "12.5 USD", "$15.25", "EUR 9", "125.000 đ".
 * Ô không ghi tiền thì theo tiêu đề cột. "4.125" ở cột ngoại tệ mơ hồ (4,125 hay 4125) nên không đọc.
 */
function parseCsvMoney(raw: string | undefined, columnCurrency: string): { value: number; currency: string } {
  const m = (raw || '').normalize('NFC').replace(/\s+/g, '').match(CSV_MONEY);
  if (!m || (m[1] && m[3])) return { value: Number.NaN, currency: columnCurrency };
  const token = (m[1] || m[3] || '').toUpperCase();
  const byToken: Record<string, string> = { 'US$': 'USD', 'C$': 'CAD', 'A$': 'AUD', VNĐ: 'VND', VND: 'VND', Đ: 'VND' };
  const currency = token ? byToken[token] ?? detectCurrencyToken(token) ?? columnCurrency : columnCurrency;
  if (currency !== 'VND' && isAmbiguousForeignGrouping(m[2])) return { value: Number.NaN, currency };
  return { value: parseVietnameseNumber(m[2]), currency };
}

/**
 * Đọc CSV thành từng bản ghi, giữ số dòng thật trong file (đếm từ 1) để "xem ô gốc" trỏ đúng chỗ.
 * Phân cách bằng dấu phẩy, chấm phẩy hoặc tab. Ô trong ngoặc kép được chứa dấu phân cách, xuống dòng (ô tiêu đề nhiều dòng Excel xuất ra) và "" (một dấu ").
 * Bản ghi trống bị bỏ nhưng không làm lệch số dòng của các bản ghi sau.
 */
export function readCsvRecords(text: string): { delimiter: string; records: Array<{ line: number; cells: string[] }> } {
  const body = text.replace(/^\uFEFF/, '');
  const firstLine = body.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  // Dấu phân cách xuất hiện nhiều nhất ở dòng đầu (Excel "lưu dạng tab" ra file .csv/.txt phân cách bằng tab); hoà thì dấu phẩy như cũ
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const delimiter = [';', '\t'].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ',');
  const records: Array<{ line: number; cells: string[] }> = [];
  let cells: string[] = [];
  let current = '';
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;
  const endRecord = () => {
    cells.push(current.trim());
    if (cells.some((c) => c.length > 0)) records.push({ line: recordLine, cells });
    cells = [];
    current = '';
  };
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '"') {
      if (inQuotes && body[i + 1] === '"') {
        current += '"';
        i++;
      } else inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && body[i + 1] === '\n') i++;
      endRecord();
      line++;
      recordLine = line;
    } else {
      if (ch === '\n') line++;
      if (!(ch === '\r' && body[i + 1] === '\n')) current += ch;
    }
  }
  if (current.length > 0 || cells.length > 0) endRecord();
  return { delimiter, records };
}

export interface ExtractedCsvItem {
  partnerId: string;
  partnerName: string;
  serviceCode: string;
  serviceName: string;
  regionCode: string;
  destZone: string;
  weightFrom: number;
  weightTo: number;
  baseRate: number;
  currency: string;
  fuelStatus: FuelStatus;
  /** Từ dòng ghi chú của file ("Giá đã bao gồm … VAT"); không có ghi chú thì để trống như cũ */
  vatStatus?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  vatRatePercent?: number | null;
  vatCondition?: string | null;
  fuelSource?: string | null;
  vatSource?: string | null;
  rowIndex: number;
  colIndex: number;
  cellAddress: string;
  rawValue: string;
  footnote: string;
}

/** Ô có chữ/số mà không đọc thành giá: phải báo ra, không bỏ âm thầm */
export interface SkippedCsvCell {
  line: number;
  /** Cột (đếm từ 1) của ô bị bỏ, để mở đúng ô ở file gốc (địa chỉ R{dòng}C{cột} như các giá CSV) */
  col: number;
  raw: string;
}

/** Ô trống hoặc chỉ là dấu gạch/"x" (không có dịch vụ) thì không tính là ô bị bỏ */
const isBlankCell = (raw: string | undefined): boolean => /^[\s\-–—x/]*$/i.test(raw ?? '') || /^n\/?a$/i.test((raw ?? '').trim());

/**
 * Điền PPXD/VAT còn "chưa rõ" từ dòng ghi chú của file, đọc bằng đúng bộ đọc ghi chú của Excel.
 * Chỉ đọc dòng ghi chú đứng riêng (một ô có chữ): tiêu đề cột "Zone 1 (đã gồm PPXD)" là của riêng cột đó,
 * ô dịch vụ ở dòng giá cũng vậy, nên không được áp cho cả bảng.
 */
function fillCsvNoteTax(items: ExtractedCsvItem[], records: Array<{ line: number; cells: string[] }>): void {
  const grid: Record<number, Record<number, { val: string; ref: string }>> = {};
  for (const rec of records) {
    const filled = rec.cells.map((val, i) => ({ val, col: i + 1 })).filter((c) => c.val.trim().length > 0);
    if (filled.length !== 1 || !/\p{L}/u.test(filled[0].val)) continue;
    grid[rec.line] = { [filled[0].col]: { val: filled[0].val, ref: `R${rec.line}C${filled[0].col}` } };
  }
  if (!Object.keys(grid).length) return;
  const notes = readSheetNotes(grid, 'CSV');
  for (const item of items) {
    if (item.fuelStatus === 'UNKNOWN' && (notes.sheetHasFuelIncluded || notes.sheetHasFuelExcl)) {
      item.fuelStatus = notes.sheetHasFuelIncluded ? 'INCLUDED' : 'EXCL';
      item.fuelSource = notes.sheetFuelSource;
    }
    if ((item.vatStatus ?? 'UNKNOWN') === 'UNKNOWN' && notes.sheetVatStatus !== 'UNKNOWN') {
      item.vatStatus = notes.sheetVatStatus;
      item.vatRatePercent = notes.sheetVatStatus === 'INCLUDED' ? 0 : notes.sheetVatRatePercent;
      item.vatCondition = notes.sheetVatCondition;
      item.vatSource = notes.sheetVatSource;
    }
  }
}

export class CsvParserStrategy {
  /**
   * Parse CSV rate tables (supports both flat row format and 2D weight-matrix format).
   */
  public parseBuffer(buffer: Buffer, partnerName: string, partnerId: string): ExtractedCsvItem[] {
    return this.parseWithSkipped(buffer, partnerName, partnerId).items;
  }

  /** Như parseBuffer, kèm các ô có nội dung mà không đọc thành giá */
  public parseWithSkipped(buffer: Buffer, partnerName: string, partnerId: string): { items: ExtractedCsvItem[]; skipped: SkippedCsvCell[] } {
    const skipped: SkippedCsvCell[] = [];
    const { records } = readCsvRecords(buffer.toString('utf8'));
    if (records.length < 2) {
      return { items: [], skipped };
    }

    const rows = records.map((rec) => rec.cells);
    // Số dòng thật trong file của từng bản ghi (dòng trống, ô nhiều dòng không làm lệch)
    const lineOf = records.map((rec) => rec.line);
    const headers = rows[0].map((h) => h.trim());

    // Try flat-table detection first: look for Weight column + Rate column
    const weightColIdx = headers.findIndex((h) =>
      /^(weight|kg|muc_can|can_nang|trọng lượng|mức cân)/i.test(h),
    );
    const rateColIdx = headers.findIndex((h) =>
      /^(rate|price|base_rate|cuoc|cước|giá|amount)/i.test(h),
    );

    const results: ExtractedCsvItem[] = [];

    if (weightColIdx >= 0 && rateColIdx >= 0) {
      const serviceColIdx = headers.findIndex((h) =>
        /^(service|dich_vu|dịch vụ|tuyến|route)/i.test(h),
      );
      const regionColIdx = headers.findIndex((h) =>
        /^(region|country|quoc_gia|quốc gia|vùng)/i.test(h),
      );
      const fuelColIdx = headers.findIndex((h) => /^(fuel|ppxd|xang_dau)/i.test(h));

      for (let r = 1; r < rows.length; r++) {
        const cols = rows[r];
        const weight = parseCsvNumber(cols[weightColIdx]);
        const money = parseCsvMoney(cols[rateColIdx], headerCurrency(headers[rateColIdx]));
        const rate = money.value;

        if (isNaN(weight) || isNaN(rate) || weight <= 0 || rate <= 0) {
          // Ô giá có nội dung mà dòng không thành giá (giá là chữ/âm, hay cân không đọc được) thì báo; ô giá trống hay "-" thì thôi
          const rawRate = cols[rateColIdx];
          if (!isBlankCell(rawRate)) {
            const badRate = isNaN(rate) || rate <= 0;
            skipped.push({ line: lineOf[r], col: (badRate ? rateColIdx : weightColIdx) + 1, raw: (badRate ? rawRate : cols[weightColIdx] ?? '').trim() });
          }
          continue;
        }

        const serviceTitle =
          serviceColIdx >= 0 && cols[serviceColIdx]
            ? cols[serviceColIdx].trim()
            : 'Dịch vụ CSV';
        const region =
          regionColIdx >= 0 && cols[regionColIdx]
            ? cols[regionColIdx].trim().toUpperCase()
            : this.detectRegion(serviceTitle);
        const fuelRaw = fuelColIdx >= 0 ? (cols[fuelColIdx] || '').toUpperCase() : '';
        const fuelStatus: FuelStatus =
          fuelRaw.includes('INCL') || fuelRaw.includes('BAO')
            ? 'INCLUDED'
            : fuelRaw.includes('EXCL')
              ? 'EXCL'
              : 'UNKNOWN';

        results.push({
          partnerId,
          partnerName,
          // Cột dịch vụ có ghi tên thì mỗi dịch vụ một mã; không có cột dịch vụ thì như cũ
          serviceCode: csvServiceCode(serviceColIdx >= 0 && cols[serviceColIdx]?.trim() ? [partnerId, region, 'CSV', serviceTitle] : [partnerId, region, 'CSV']),
          serviceName: `${partnerName} · ${serviceTitle}`,
          regionCode: region,
          destZone: serviceTitle.substring(0, 40),
          weightFrom: weight,
          weightTo: weight,
          baseRate: rate,
          currency: money.currency,
          fuelStatus,
          rowIndex: lineOf[r],
          colIndex: rateColIdx + 1,
          cellAddress: `R${lineOf[r]}C${rateColIdx + 1}`,
          rawValue: cols[rateColIdx] || String(rate),
          footnote: `Bóc tách từ file CSV (Dòng ${lineOf[r]})`,
        });
      }

      fillCsvNoteTax(results, records);
      return { items: results, skipped };
    }

    // Fallback: 2D Matrix CSV (first numeric-weight column + rate columns)
    const fallbackWeightIdx = weightColIdx >= 0 ? weightColIdx : 0;
    for (let r = 1; r < rows.length; r++) {
      const cols = rows[r];
      const weight = parseCsvNumber(cols[fallbackWeightIdx]);
      if (isNaN(weight) || weight <= 0 || weight > 200) {
        // Dòng có giá mà cân không đọc được (hay quá 200 kg) thì giá đó bị bỏ: báo ra. Dòng ghi chú (không có giá) thì thôi.
        const priced = cols.find((c, i) => i !== fallbackWeightIdx && parseCsvMoney(c, headerCurrency(headers[i])).value >= 1000);
        if (priced) skipped.push({ line: lineOf[r], col: fallbackWeightIdx + 1, raw: (cols[fallbackWeightIdx] ?? '').trim() || priced.trim() });
        continue;
      }

      for (let c = 0; c < cols.length; c++) {
        if (c === fallbackWeightIdx) continue;
        const money = parseCsvMoney(cols[c], headerCurrency(headers[c]));
        const rate = money.value;
        // Ngưỡng 1.000 chỉ để bỏ số không phải giá ở bảng tiền đồng; giá ngoại tệ thật chỉ vài chục
        if (isNaN(rate) || rate < (money.currency === 'VND' ? 1000 : 0.5)) {
          if (!isBlankCell(cols[c])) skipped.push({ line: lineOf[r], col: c + 1, raw: cols[c].trim() });
          continue;
        }

        const headerLabel = headers[c] || `Cột ${c + 1}`;
        const region = this.detectRegion(headerLabel);
        const isIncluded = /(?:ĐÃ\s*(?:BAO\s*)?GỒM|INCL(?:UDED)?)\s*(?:PPXD|FUEL)/i.test(headerLabel);

        results.push({
          partnerId,
          partnerName,
          serviceCode: csvServiceCode([partnerId, region, 'CSV', String(c + 1)]),
          serviceName: `${partnerName} · ${headerLabel}`,
          regionCode: region,
          destZone: headerLabel.substring(0, 40),
          weightFrom: weight,
          weightTo: weight,
          baseRate: rate,
          currency: money.currency,
          fuelStatus: isIncluded ? 'INCLUDED' : 'UNKNOWN',
          rowIndex: lineOf[r],
          colIndex: c + 1,
          cellAddress: `R${lineOf[r]}C${c + 1}`,
          rawValue: cols[c],
          footnote: `Bóc tách ma trận CSV (Dòng ${lineOf[r]}, Cột ${headerLabel})`,
        });
      }
    }

    fillCsvNoteTax(results, records);
    return { items: results, skipped };
  }

  private detectRegion(text: string): string {
    const upper = text.normalize('NFC').toUpperCase();
    // So theo từ trọn vẹn; không nhận ra thì để đa vùng, không mặc định là Mỹ
    const has = (words: string) => new RegExp(`(?<![\\p{L}])(?:${words})(?![\\p{L}])`, 'u').test(upper);
    if (has('AU|AUS|AUSTRALIA|ÚC')) return 'AU';
    if (has('CA|CAN|CANADA')) return 'CANADA';
    if (has('UK|ANH|ENGLAND')) return 'UK';
    if (has('EU|EUROPE|CHÂU ÂU')) return 'EU';
    if (has('NZ|NEW ZEALAND')) return 'NZ';
    if (has('US|USA|MỸ')) return 'USA';
    return 'MULTI_ZONE';
  }
}
