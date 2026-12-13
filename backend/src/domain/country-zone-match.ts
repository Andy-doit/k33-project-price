/**
 * Vùng của một nước áp cho cột giá nào. Đại lý có bảng vùng riêng theo dịch vụ (Saver, Expedited)
 * và theo chiều gửi; gộp chung thì khách thấy giá của vùng khác.
 */
export interface CountryZoneRow {
  serviceName: string | null;
  zoneCode: string;
  sourceSheetName: string;
}

export interface ZonedRate {
  serviceName: string;
  sheetName: string;
}

const PRODUCT = /saver|expedited/i;
/** Hàng nhập về: công ty báo giá chiều gửi đi */
const INBOUND = /chi[ềế]u\s*(?:đến|về)|\bimport\b/iu;

const plain = (text: string) => text.normalize('NFC').toUpperCase().replace(/\s+/g, ' ').trim();

/** "BẢNG ZONE UPS FWD" chỉ áp cho các sheet giá "UPS FWD …" */
const sheetScope = (zoneSheet: string) => plain(zoneSheet).replace(/(?<![\p{L}])(?:BẢNG|ZONE)(?![\p{L}])/gu, '').replace(/\s+/g, ' ').trim();

export function zonesForRate(rows: CountryZoneRow[], rate: ZonedRate): string[] {
  const zones = rows.filter((row) => {
    if (row.zoneCode === 'NOT_SERVICED') return false;
    const service = row.serviceName ?? '';
    if (INBOUND.test(service)) return false;
    const product = PRODUCT.exec(service);
    if (!product) return true;
    return plain(rate.serviceName).includes(plain(product[0])) && plain(rate.sheetName).includes(sheetScope(row.sourceSheetName));
  });
  return [...new Set(zones.map((row) => row.zoneCode.toUpperCase()))];
}

/** "Niger" không được khớp "Nigeria" */
export function namesCountry(countryName: string, term: string): boolean {
  const escaped = plain(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}])${escaped}(?![\\p{L}])`, 'u').test(plain(countryName));
}
