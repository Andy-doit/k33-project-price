import { FuelStatus } from '@domain/models';
import { parseVietnameseNumber } from '../money-text';
import { detectCurrencyToken, isAmbiguousForeignGrouping } from './excel/cells';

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
  rowIndex: number;
  colIndex: number;
  cellAddress: string;
  rawValue: string;
  footnote: string;
}

export class CsvParserStrategy {
  /**
   * Parse CSV rate tables (supports both flat row format and 2D weight-matrix format).
   */
  public parseBuffer(buffer: Buffer, partnerName: string, partnerId: string): ExtractedCsvItem[] {
    const rawText = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length < 2) {
      return [];
    }

    const delimiter = this.detectDelimiter(lines[0]);
    const rows = lines.map((line) => this.splitCsvLine(line, delimiter));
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

        if (isNaN(weight) || isNaN(rate) || weight <= 0 || rate <= 0) continue;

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
          serviceCode: `${partnerId}_${region}_CSV`.substring(0, 30),
          serviceName: `${partnerName} · ${serviceTitle}`,
          regionCode: region,
          destZone: serviceTitle.substring(0, 40),
          weightFrom: weight,
          weightTo: weight,
          baseRate: rate,
          currency: money.currency,
          fuelStatus,
          rowIndex: r + 1,
          colIndex: rateColIdx + 1,
          cellAddress: `R${r + 1}C${rateColIdx + 1}`,
          rawValue: cols[rateColIdx] || String(rate),
          footnote: `Bóc tách từ file CSV (Dòng ${r + 1})`,
        });
      }

      return results;
    }

    // Fallback: 2D Matrix CSV (first numeric-weight column + rate columns)
    const fallbackWeightIdx = weightColIdx >= 0 ? weightColIdx : 0;
    for (let r = 1; r < rows.length; r++) {
      const cols = rows[r];
      const weight = parseCsvNumber(cols[fallbackWeightIdx]);
      if (isNaN(weight) || weight <= 0 || weight > 200) continue;

      for (let c = 0; c < cols.length; c++) {
        if (c === fallbackWeightIdx) continue;
        const money = parseCsvMoney(cols[c], headerCurrency(headers[c]));
        const rate = money.value;
        // Ngưỡng 1.000 chỉ để bỏ số không phải giá ở bảng tiền đồng; giá ngoại tệ thật chỉ vài chục
        if (isNaN(rate) || rate < (money.currency === 'VND' ? 1000 : 0.5)) continue;

        const headerLabel = headers[c] || `Cột ${c + 1}`;
        const region = this.detectRegion(headerLabel);
        const isIncluded = /(?:ĐÃ\s*(?:BAO\s*)?GỒM|INCL(?:UDED)?)\s*(?:PPXD|FUEL)/i.test(headerLabel);

        results.push({
          partnerId,
          partnerName,
          serviceCode: `${partnerId}_${region}_CSV_${c + 1}`.substring(0, 30),
          serviceName: `${partnerName} · ${headerLabel}`,
          regionCode: region,
          destZone: headerLabel.substring(0, 40),
          weightFrom: weight,
          weightTo: weight,
          baseRate: rate,
          currency: money.currency,
          fuelStatus: isIncluded ? 'INCLUDED' : 'UNKNOWN',
          rowIndex: r + 1,
          colIndex: c + 1,
          cellAddress: `R${r + 1}C${c + 1}`,
          rawValue: cols[c],
          footnote: `Bóc tách ma trận CSV (Dòng ${r + 1}, Cột ${headerLabel})`,
        });
      }
    }

    return results;
  }

  private detectDelimiter(headerLine: string): string {
    const commaCount = (headerLine.match(/,/g) || []).length;
    const semiCount = (headerLine.match(/;/g) || []).length;
    return semiCount > commaCount ? ';' : ',';
  }

  private splitCsvLine(line: string, delimiter: string): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === delimiter && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current.trim());
    return result;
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
