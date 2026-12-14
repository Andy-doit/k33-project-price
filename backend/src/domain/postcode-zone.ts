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
  return zone ? { region: 'AU', zones: [`Zone ${zone[1]}`], codes: parts.slice(1) } : undefined;
}

/** Cùng một mã nhưng file đảo hai đuôi cuối: "AIR-AU-DL-BH-TOLL" ở bảng giá, "AIR-AU-DL-TOLL-BH" ở bảng tra */
export function codeSpellings(code: string): string[] {
  const parts = code.split('-');
  if (parts.length < 4) return [code];
  return [code, [...parts.slice(0, -2), parts[parts.length - 1], parts[parts.length - 2]].join('-')];
}
