import type { ExtractedSurchargeRule } from './types';
import { zoneLabel, zoneTableLabel } from '../../../../domain/postcode-zone';

type Grid = Record<number, Record<number, { val: string; ref: string }>>;

/** "AIR-AU, AIR-AUF": mã dịch vụ mà một cột vùng áp cho */
const SERVICE_LIST = /^[A-Z]{2,}(?:-[A-Z]{1,6})+(?:\s*,\s*[A-Z]{2,}(?:-[A-Z]{1,6})+)*$/;

const rule = (partnerId: string, region: string, postcode: string, zone: string, tiers: object, sheetName: string, row: number): ExtractedSurchargeRule => ({
  partnerId,
  ruleCategory: 'ZIP_ZONE_MAP',
  chargeScope: 'SHIPMENT_CONDITIONAL',
  targetRegion: region,
  surchargeAmount: 0,
  surchargeUnit: 'PER_SHIPMENT',
  zipcodePattern: postcode.padStart(4, '0'),
  zoneType: zone,
  tiersJson: JSON.stringify(tiers),
  sourceSheetName: sheetName,
  sourceRowIndex: row,
});

/** New Zealand: "SuburbName | Postcode | Location | Zone Guide", mã vùng là mã sân bay / đảo */
function extractZoneGuide(grid: Grid, sheetName: string, partnerId: string): ExtractedSurchargeRule[] {
  const rows = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const text = (r: number, c: number) => (grid[r]?.[c]?.val || '').replace(/\s+/g, ' ').trim();
  for (const header of rows.slice(0, 5)) {
    const cols = Object.keys(grid[header]).map(Number);
    const postcodeCol = cols.find((c) => /^post\s*code$/i.test(text(header, c)));
    const zoneCol = cols.find((c) => /^zone\s*guide$/i.test(text(header, c)));
    if (postcodeCol === undefined || zoneCol === undefined) continue;
    const seen = new Set<string>();
    return rows.filter((r) => r > header).flatMap((r) => {
      const postcode = text(r, postcodeCol);
      const zone = text(r, zoneCol).toUpperCase();
      if (!/^\d{3,4}$/.test(postcode) || !/^[A-Z]{3}$/.test(zone) || seen.has(`${postcode}|${zone}`)) return [];
      seen.add(`${postcode}|${zone}`);
      return [rule(partnerId, 'NZ', postcode, zone, { scheme: 'ZONE_GUIDE' }, sheetName, r)];
    });
  }
  return [];
}

/**
 * Bảng tra "PostCode | State | … | AIR-AU, AIR-AUF | AIR-AU-DL" → số vùng của từng nhóm dịch vụ.
 * Chỉ nhận khi sheet ghi rõ mã dịch vụ cho cột vùng: không đoán vùng áp cho bảng giá nào.
 */
export function extractPostcodeZones(grid: Grid, sheetName: string, partnerId: string): ExtractedSurchargeRule[] {
  const guide = extractZoneGuide(grid, sheetName, partnerId);
  if (guide.length > 0) return guide;
  const rows = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const text = (r: number, c: number) => (grid[r]?.[c]?.val || '').replace(/\s+/g, ' ').trim();
  const headerRow = rows.slice(0, 5).find((r) => /^post\s*code$/i.test(text(r, 1)));
  if (headerRow === undefined) return extractSheetZoneTable(grid, sheetName, partnerId);
  const serviceRow = rows.find(
    (r) => r > headerRow && r <= headerRow + 2 && Object.keys(grid[r]).some((c) => SERVICE_LIST.test(text(r, Number(c)))),
  );
  if (serviceRow === undefined) return extractSheetZoneTable(grid, sheetName, partnerId);
  const columns = Object.keys(grid[serviceRow]).map(Number).flatMap((col) =>
    SERVICE_LIST.test(text(serviceRow, col)) ? [{ col, services: text(serviceRow, col).split(/\s*,\s*/) }] : [],
  );

  const rules: ExtractedSurchargeRule[] = [];
  const seen = new Set<string>();
  for (const row of rows.filter((r) => r > serviceRow)) {
    const postcode = text(row, 1);
    if (!/^\d{3,4}$/.test(postcode)) continue;
    for (const { col, services } of columns) {
      const zone = text(row, col);
      if (!/^\d{1,2}$/.test(zone)) continue;
      const key = `${postcode}|${zone}|${col}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rules.push(rule(partnerId, 'AU', postcode, `Zone ${zone}`, { services }, sheetName, row));
    }
  }
  return rules;
}

/**
 * Bảng "ZONE ÚC MEL": các khối "Postcode | Khu vực | Zone" không ghi mã dịch vụ.
 * Chỉ nhận nhãn vùng rõ ràng (Zone N, METRO N, OTHER, REMOTE); vùng áp cho sheet giá cùng tên (xem zoneTableServesSheet).
 */
function extractSheetZoneTable(grid: Grid, sheetName: string, partnerId: string): ExtractedSurchargeRule[] {
  const label = zoneTableLabel(sheetName);
  if (!label || !/(?:^|\s)(?:ÚC|UC|AUS|AU|AUSTRALIA)(?:\s|$)/.test(label)) return [];
  const rows = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const text = (r: number, c: number) => (grid[r]?.[c]?.val || '').replace(/\s+/g, ' ').trim();
  for (const header of rows.slice(0, 5)) {
    const cols = Object.keys(grid[header]).map(Number).sort((a, b) => a - b);
    const postcodeCols = cols.filter((c) => /^post\s*code$/i.test(text(header, c)));
    const pairs = postcodeCols.flatMap((postcodeCol, i) => {
      const next = postcodeCols[i + 1] ?? Infinity;
      const zoneCol = cols.find((c) => c > postcodeCol && c < next && /^zone$/i.test(text(header, c)));
      return zoneCol === undefined ? [] : [{ postcodeCol, zoneCol }];
    });
    if (pairs.length === 0) continue;
    const seen = new Set<string>();
    const rules = rows.filter((r) => r > header).flatMap((r) =>
      pairs.flatMap(({ postcodeCol, zoneCol }) => {
        const postcode = text(r, postcodeCol);
        const zone = zoneLabel(text(r, zoneCol));
        if (!/^\d{3,4}$/.test(postcode) || !zone || seen.has(`${postcode}|${zone}`)) return [];
        seen.add(`${postcode}|${zone}`);
        return [rule(partnerId, 'AU', postcode, zone, { scheme: 'SHEET_ZONES', table: label }, sheetName, r)];
      }),
    );
    if (rules.length > 0) return rules;
  }
  return [];
}

/**
 * Sheet Toll: "DỊCH VỤ: AIR-AU-TOLL" đặt trên khối "Postcode … | … | ( Zone - Toll Standard )".
 * Chỉ thêm liên kết theo mã dịch vụ; phần vùng xa của sheet vẫn do bộ đọc phụ phí xử lý.
 */
export function extractTitledPostcodeZones(grid: Grid, sheetName: string, partnerId: string): ExtractedSurchargeRule[] {
  const rows = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const text = (r: number, c: number) => (grid[r]?.[c]?.val || '').replace(/\s+/g, ' ').trim();
  for (const header of rows.slice(1, 6)) {
    const cols = Object.keys(grid[header]).map(Number).sort((a, b) => a - b);
    const found = cols.flatMap((postcodeCol) => {
      const title = /^DỊCH VỤ\s*:\s*(.+)$/i.exec(text(header - 1, postcodeCol).normalize('NFC'));
      if (!title || !/^post\s*code/i.test(text(header, postcodeCol)) || !SERVICE_LIST.test(title[1])) return [];
      const zoneCol = cols.find((c) => c > postcodeCol && /\(\s*zone\s*-/i.test(text(header, c)));
      return zoneCol === undefined ? [] : [{ postcodeCol, zoneCol, services: title[1].split(/\s*,\s*/) }];
    });
    if (found.length === 0) continue;
    const seen = new Set<string>();
    return found.flatMap(({ postcodeCol, zoneCol, services }) =>
      rows.filter((r) => r > header).flatMap((r) => {
        const postcode = text(r, postcodeCol);
        const zone = text(r, zoneCol);
        const key = `${postcodeCol}|${postcode}|${zone}`;
        if (!/^\d{3,4}$/.test(postcode) || !/^\d{1,2}$/.test(zone) || seen.has(key)) return [];
        seen.add(key);
        return [rule(partnerId, 'AU', postcode, `Zone ${zone}`, { services }, sheetName, r)];
      }),
    );
  }
  return [];
}
