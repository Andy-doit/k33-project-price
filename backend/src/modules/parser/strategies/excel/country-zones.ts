import { ExtractedCountryZone } from './types';

export function isCountryZoneSheet(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  sUpper: string,
): boolean {
  if (!sUpper.includes('ZONE')) return false;
  // Check top 4 rows for country headers ("Countries", "Quốc gia")
  for (let r = 1; r <= 4; r++) {
    const vals = Object.values(grid[r] || {}).map((c) => c.val.toUpperCase());
    if (vals.some((v) => v.includes('COUNTRIES') || v.includes('QUỐC GIA'))) {
      return true;
    }
  }
  return false;
}

export function hasEmbeddedCountryZoneTable(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
): boolean {
  for (let r = 1; r <= 5; r++) {
    const cols = grid[r] || {};
    const entries = Object.entries(cols).map(([cIdx, cell]) => ({
      col: Number(cIdx),
      val: (cell.val || '').trim().toUpperCase(),
    }));
    const countryCol = entries.find((e) => e.col > 10 && /^(COUNTRY|COUNTRIES|QUỐC GIA)$/.test(e.val));
    if (countryCol) return true;
  }
  return false;
}

export function extractCountryZonesFromSheet(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  mergeGrid: Record<number, Record<number, string>>,
  maxColIdx: number,
  sName: string,
  sUpper: string,
  partnerId: string,
): ExtractedCountryZone[] {
  const results: ExtractedCountryZone[] = [];
  const carrierCode = sUpper.includes('DHL')
    ? 'DHL'
    : sUpper.includes('UPS')
      ? 'UPS'
      : sUpper.includes('FEDEX')
        ? 'FEDEX'
        : 'CARRIER';

  const sortedRows = Object.keys(grid)
    .map(Number)
    .sort((a, b) => a - b);

  // Format C: Embedded country-to-zone table inside a rate sheet (e.g. UPS R3: T=IATA | U=COUNTRY | V=WXS | W=XPR | X=XPD)
  for (const rNum of sortedRows.slice(0, 6)) {
    const rowCells = grid[rNum] || {};
    const colsSorted = Object.keys(rowCells).map(Number).sort((a, b) => a - b);
    const embCountryCol = colsSorted.find(
      (cc) => cc > 10 && /^(COUNTRY|COUNTRIES|QUỐC GIA)$/.test((rowCells[cc]?.val || '').trim().toUpperCase()),
    );
    if (embCountryCol) {
      const iataCol = colsSorted.find(
        (cc) => cc >= embCountryCol - 2 && cc < embCountryCol && /^IATA$/i.test((rowCells[cc]?.val || '').trim()),
      );
      const zoneServiceCols = colsSorted.filter(
        (cc) => cc > embCountryCol && (rowCells[cc]?.val || '').trim().length > 0,
      );
      if (zoneServiceCols.length > 0) {
        for (const dr of sortedRows) {
          if (dr <= rNum) continue;
          const cName = (grid[dr]?.[embCountryCol]?.val || '').replace(/\u00a0/g, ' ').trim();
          if (!cName || /^(COUNTRY|COUNTRIES|QUỐC GIA)$/i.test(cName)) continue;
          const iata = iataCol ? (grid[dr]?.[iataCol]?.val || '').trim() : undefined;
          for (const zc of zoneServiceCols) {
            const svcLabel = (rowCells[zc]?.val || '').trim();
            const zRaw = (grid[dr]?.[zc]?.val || '').trim();
            if (!zRaw) continue;
            const normalizedZone = zRaw === '-' ? 'NOT_SERVICED' : `Zone ${zRaw.replace(/^Zone\s*/i, '')}`;
            results.push({
              partnerId,
              carrierCode,
              serviceName: svcLabel,
              countryName: cName,
              countryCode: iata && /^[A-Z0-9]{2}$/.test(iata) ? iata : undefined,
              zoneCode: normalizedZone,
              sourceSheetName: sName,
              sourceRowIndex: dr,
            });
          }
        }
        return results;
      }
    }
  }

  // Find header row with Countries / Quốc gia
  let headerRow = 2;
  for (const rNum of sortedRows.slice(0, 6)) {
    const rowVals = Object.values(grid[rNum] || {}).map((c) => c.val.toUpperCase());
    if (rowVals.some((v) => v.includes('COUNTRIES') || v.includes('QUỐC GIA') || v.includes('UPS SAVER'))) {
      headerRow = rNum;
      break;
    }
  }

  // Format A: Multi-pair side-by-side (DHL - ZONE: Countries & Territories | Zone)
  // Handles merged header columns like L2:N2 ("Zone") whose actual data sits in M3:N60!
  const countryCols: Array<{ cCol: number; zCol: number }> = [];
  const hCells = grid[headerRow] || {};
  const hCols = Object.keys(hCells)
    .map(Number)
    .sort((a, b) => a - b);

  for (const c of hCols) {
    const txt = (hCells[c]?.val || '').toUpperCase();
    if (txt.includes('COUNTRIES') || txt.includes('QUỐC GIA')) {
      const candidateZoneCols: number[] = [];
      for (let zCand = c + 1; zCand <= Math.min(maxColIdx + 2, c + 5); zCand++) {
        const zHeader = (hCells[zCand]?.val || mergeGrid[headerRow]?.[zCand] || '').toUpperCase();
        if (zHeader.includes('ZONE')) {
          candidateZoneCols.push(zCand);
        }
      }
      if (candidateZoneCols.length > 0) {
        // Pick the candidate column that actually holds zone values in rows below headerRow
        let bestZCol = candidateZoneCols[0];
        let bestHits = -1;
        const sampleRows = sortedRows.filter((r) => r > headerRow && r <= headerRow + 10);
        for (const zCand of candidateZoneCols) {
          let hits = 0;
          for (const sr of sampleRows) {
            if ((grid[sr]?.[zCand]?.val || '').trim()) {
              hits++;
            }
          }
          if (hits > bestHits) {
            bestHits = hits;
            bestZCol = zCand;
          }
        }
        countryCols.push({ cCol: c, zCol: bestZCol });
      }
    }
  }

  if (countryCols.length > 0) {
    let inServiceAreaFooter = false;
    const serviceAreaMap = new Map<string, string>();

    for (const rNum of sortedRows) {
      if (rNum <= headerRow) continue;

      const firstCountryCell = (grid[rNum]?.[countryCols[0].cCol]?.val || '').trim();
      const firstZoneCell = (grid[rNum]?.[countryCols[0].zCol]?.val || '').trim();
      if (
        /^(countries|quốc gia)/i.test(firstCountryCell) &&
        /service\s*area/i.test(firstZoneCell)
      ) {
        inServiceAreaFooter = true;
        continue;
      }

      if (inServiceAreaFooter) {
        if (firstCountryCell && firstZoneCell) {
          serviceAreaMap.set(firstCountryCell.toUpperCase(), firstZoneCell);
        }
        continue;
      }

      for (const { cCol, zCol } of countryCols) {
        const countryRaw = (grid[rNum]?.[cCol]?.val || '').replace(/\u00a0/g, ' ').trim();
        const zoneRaw = (grid[rNum]?.[zCol]?.val || '').trim();
        if (!countryRaw || !zoneRaw || zoneRaw === '-') continue;

        const codeMatch = countryRaw.match(/\(([A-Z]{2})\)/);
        results.push({
          partnerId,
          carrierCode,
          countryName: countryRaw,
          countryCode: codeMatch ? codeMatch[1] : undefined,
          zoneCode: `Zone ${zoneRaw.replace(/^Zone\s*/i, '')}`,
          sourceSheetName: sName,
          sourceRowIndex: rNum,
        });
      }
    }

    if (serviceAreaMap.size > 0) {
      for (const item of results) {
        const areaDesc = serviceAreaMap.get(item.countryName.toUpperCase());
        if (areaDesc) {
          item.serviceName = `Service Area: ${areaDesc}`;
        }
      }
    }

    return results;
  }

  // Format B: Single country column (A) + service columns (UPS Saver, UPS Expedited...)
  const serviceCols = hCols.filter((c) => c > 1 && (hCells[c]?.val || '').trim().length > 0);
  for (const rNum of sortedRows) {
    if (rNum <= headerRow) continue;
    const countryRaw = (grid[rNum]?.[1]?.val || '').trim();
    if (!countryRaw || /tên quốc gia/i.test(countryRaw)) continue;

    for (const sCol of serviceCols) {
      const zoneRaw = (grid[rNum]?.[sCol]?.val || '').trim();
      if (!zoneRaw || zoneRaw === '-') continue;
      results.push({
        partnerId,
        carrierCode,
        serviceName: hCells[sCol]?.val?.trim(),
        countryName: countryRaw,
        zoneCode: `Zone ${zoneRaw.replace(/^Zone\s*/i, '')}`,
        sourceSheetName: sName,
        sourceRowIndex: rNum,
      });
    }
  }

  return results;
}
