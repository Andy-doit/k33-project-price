/** Mã vùng bảng tra New Zealand dùng và tên cột giá cũng ghi ("WLG + CHC") */
const NZ_ZONE = /(?<![A-Z])(AKL|WLG|CHC|NIO|SIO)(?![A-Z])/g;

export interface ZonedColumn {
  region: 'AU' | 'NZ';
  /** Các vùng cột giá này phục vụ */
  zones: string[];
  /** Chỉ bảng Úc: mã dịch vụ, bảng tra phải ghi đúng mã mới áp */
  codes: string[];
}

/**
 * Úc: "Zone 2 · AIR-AU · gửi từ Hà Nội", mã phải trùng nguyên văn ("AIR-AU" không phải "AIR-AU-TOLL").
 * New Zealand: "WLG + CHC · gửi từ TP.HCM".
 */
export function zonedColumn(destZone: string, regionCode: string): ZonedColumn | undefined {
  const text = destZone.normalize('NFC');
  if (regionCode === 'NZ') {
    const zones = text.toUpperCase().match(NZ_ZONE);
    return zones ? { region: 'NZ', zones: [...new Set(zones)], codes: [] } : undefined;
  }
  if (regionCode !== 'AU') return undefined;
  const parts = text.split('·').map((p) => p.trim());
  const zone = /^zone\s*(\d{1,2})$/i.exec(parts[0] ?? '');
  if (zone) return { region: 'AU', zones: [`Zone ${zone[1]}`], codes: parts.slice(1) };
  // "BAY THẲNG VN -MEL · Zone 1", "20-35 Days · METRO 1": không có mã dịch vụ, chỉ bảng vùng cùng tên sheet mới áp
  const label = parts.slice(1).map(zoneLabel).find(Boolean);
  return label ? { region: 'AU', zones: [label], codes: [] } : undefined;
}

/** Nhãn vùng Úc viết thống nhất: "zone 1" → "Zone 1", "Metro 2" → "METRO 2", "other"/"remote" → chữ hoa */
export function zoneLabel(text: string): string | undefined {
  const t = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  const zone = /^zone\s*(\d{1,2})$/i.exec(t);
  if (zone) return `Zone ${zone[1]}`;
  const metro = /^metro\s*(\d)$/i.exec(t);
  if (metro) return `METRO ${metro[1]}`;
  return /^(other|remote)$/i.test(t) ? t.toUpperCase() : undefined;
}

/** Sheet "ZONE ÚC MEL" là bảng vùng của sheet giá có tên chứa "ÚC MEL" ("CT ÚC MEL"); không phải "ZONE…" thì không phải bảng vùng */
export function zoneTableLabel(sheetName: string): string | undefined {
  const m = /^\s*zone\s+(.+)$/i.exec(sheetName.normalize('NFC'));
  return m ? m[1].replace(/\s+/g, ' ').trim().toUpperCase() : undefined;
}

export function zoneTableServesSheet(tableSheetName: string, rateSheetName: string): boolean {
  const label = zoneTableLabel(tableSheetName);
  if (!label) return false;
  const words = (s: string) => s.normalize('NFC').toUpperCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const rate = words(rateSheetName);
  const want = words(label);
  // Các chữ của nhãn phải đứng liền nhau trong tên sheet giá: "AUS" khớp "SEA AUS", không khớp "AUSTRIA"
  return want.length > 0 && rate.some((_, i) => want.every((w, j) => rate[i + j] === w));
}

/** Cùng một mã nhưng file đảo hai đuôi cuối: "AIR-AU-DL-BH-TOLL" ở bảng giá, "AIR-AU-DL-TOLL-BH" ở bảng tra */
export function codeSpellings(code: string): string[] {
  const parts = code.split('-');
  if (parts.length < 4) return [code];
  return [code, [...parts.slice(0, -2), parts[parts.length - 1], parts[parts.length - 2]].join('-')];
}
