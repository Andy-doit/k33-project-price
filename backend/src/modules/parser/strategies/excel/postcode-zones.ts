import type { ExtractedSurchargeRule } from './types';

type Grid = Record<number, Record<number, { val: string; ref: string }>>;

/** "AIR-AU, AIR-AUF": mã dịch vụ mà một cột vùng áp cho */
const SERVICE_LIST = /^[A-Z]{2,}(?:-[A-Z]{1,6})+(?:\s*,\s*[A-Z]{2,}(?:-[A-Z]{1,6})+)*$/;

/**
 * Bảng tra "PostCode | State | … | AIR-AU, AIR-AUF | AIR-AU-DL" → số vùng của từng nhóm dịch vụ.
 * Chỉ nhận khi sheet ghi rõ mã dịch vụ cho cột vùng: không đoán vùng áp cho bảng giá nào.
 */
export function extractPostcodeZones(grid: Grid, sheetName: string, partnerId: string): ExtractedSurchargeRule[] {
  const rows = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const text = (r: number, c: number) => (grid[r]?.[c]?.val || '').replace(/\s+/g, ' ').trim();
  const headerRow = rows.slice(0, 5).find((r) => /^post\s*code$/i.test(text(r, 1)));
  if (headerRow === undefined) return [];
  const serviceRow = rows.find(
    (r) => r > headerRow && r <= headerRow + 2 && Object.keys(grid[r]).some((c) => SERVICE_LIST.test(text(r, Number(c)))),
  );
  if (serviceRow === undefined) return [];
  const columns = Object.keys(grid[serviceRow]).map(Number).flatMap((col) =>
    SERVICE_LIST.test(text(serviceRow, col)) ? [{ col, services: text(serviceRow, col).split(/\s*,\s*/) }] : [],
  );

  const rules: ExtractedSurchargeRule[] = [];
  for (const row of rows.filter((r) => r > serviceRow)) {
    const postcode = text(row, 1);
    if (!/^\d{3,4}$/.test(postcode)) continue;
    for (const { col, services } of columns) {
      const zone = text(row, col);
      if (!/^\d{1,2}$/.test(zone)) continue;
      rules.push({
        partnerId,
        ruleCategory: 'ZIP_ZONE_MAP',
        chargeScope: 'SHIPMENT_CONDITIONAL',
        targetRegion: 'AU',
        surchargeAmount: 0,
        surchargeUnit: 'PER_SHIPMENT',
        zipcodePattern: postcode.padStart(4, '0'),
        zoneType: `Zone ${zone}`,
        tiersJson: JSON.stringify({ services }),
        sourceSheetName: sheetName,
        sourceRowIndex: row,
      });
    }
  }
  return rules;
}
