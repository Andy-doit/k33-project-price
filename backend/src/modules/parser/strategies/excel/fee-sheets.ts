import { ExtractedSurchargeRule } from './types';
import { analyzeMoneyText } from '../../money-text';
import { detectSurchargeCurrency, findMinimumAmount, reviewIfUncertain, resolveMentionCurrency, detectUnitForAmount, parseSurchargeTiers, detectSurchargeUnit } from './money-detect';
import { detectRegion } from './cells';
import { readUkRemoteBlock } from '../uk-remote-block';

/**
 * Bảng phí, nhận theo tiêu đề cột chứ không theo tên sheet; mỗi dòng chờ người kiểm:
 * "TÊN PHÍ | SỐ TIỀN | ĐƠN VỊ | ĐIỀU KIỆN" hoặc "TÊN MẶT HÀNG | ĐƠN GIÁ PHỤ THU | NOTE".
 * Bỏ sót loại thứ hai thì số thứ tự bị đọc thành mức cân và tiền phụ thu thành giá cước.
 */
export function extractFeeScheduleSheet(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  sName: string,
  partnerId: string,
): ExtractedSurchargeRule[] {
  const rowNums = Object.keys(grid).map(Number).sort((a, b) => a - b);
  const clean = (row: number, col: number | undefined) =>
    col === undefined ? '' : (grid[row]?.[col]?.val || '').replace(/\s+/g, ' ').trim();
  const findCol = (row: number, pattern: RegExp): number | undefined => {
    const hit = Object.entries(grid[row]).find(([, c]) => pattern.test((c.val || '').trim()));
    return hit ? Number(hit[0]) : undefined;
  };

  const LAYOUTS = [
    { name: /^TÊN\s*PHÍ/i, amount: /^SỐ\s*TIỀN/i, category: 'CONDITION_NOTE' as const },
    { name: /^TÊN\s*MẶT\s*HÀNG/i, amount: /^ĐƠN\s*GIÁ\s*PHỤ\s*THU/i, category: 'COMMODITY' as const },
  ];
  const header = rowNums
    .flatMap((row) => LAYOUTS.map((layout) => ({ row, layout })))
    .find(({ row, layout }) => findCol(row, layout.name) !== undefined && findCol(row, layout.amount) !== undefined);
  if (!header) return [];
  const headerRow = header.row;
  const nameCol = findCol(headerRow, header.layout.name);
  const amountCol = findCol(headerRow, header.layout.amount);
  const unitCol = findCol(headerRow, /KIỆN|ĐƠN\s*VỊ/i);
  const noteCol = findCol(headerRow, /ĐIỀU\s*KIỆN|THÔNG\s*TIN|^NOTE$/i);

  const rules: ExtractedSurchargeRule[] = [];
  for (const r of rowNums.filter((n) => n > headerRow)) {
    const name = clean(r, nameCol);
    const amountText = clean(r, amountCol);
    const condition = clean(r, noteCol);
    const previous = rules[rules.length - 1];
    if (!name || !amountText) {
      if (previous && condition) previous.notes = `${previous.notes} ${condition}`.slice(0, 1500);
      continue;
    }
    const money = analyzeMoneyText(amountText).amounts;
    const amount = money[0]?.value ?? 0;
    const unitText = clean(r, unitCol);
    // Không có cột đơn vị thì đơn vị nằm ngay trong ô tiền ("30.000/kg", "100k/cái")
    const surchargeUnit =
      unitCol !== undefined
        ? /KIỆN/i.test(unitText) && !/LÔ/i.test(unitText) ? 'PER_PACKAGE' : 'PER_SHIPMENT'
        : /\/\s*(?:1\s*)?kiện/i.test(amountText) && !/\/\s*(?:1\s*)?kg/i.test(amountText)
          ? 'PER_PACKAGE'
          : detectSurchargeUnit(amountText);
    const rule: ExtractedSurchargeRule = {
      partnerId,
      ruleCategory: header.layout.category,
      chargeScope: 'SHIPMENT_CONDITIONAL',
      targetRegion: 'ALL',
      commodityCode: `FEE_TABLE_${r}`,
      commodityNameVi: name.slice(0, 80),
      surchargeAmount: amount,
      surchargeUnit,
      currency: detectSurchargeCurrency(amountText),
      sourceSheetName: sName,
      sourceRowIndex: r,
      ruleStatusOverride: 'NEED_REVIEW',
      notes: `Ô ${grid[r][amountCol!].ref}: ${[amountText, unitText, condition].filter(Boolean).join(' · ')}`.slice(0, 1500),
    };
    rules.push(header.layout.category === 'COMMODITY' ? reviewIfUncertain(rule, amountText) : rule);
  }
  return rules;
}

export function extractSurchargesFromSheet(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  sName: string,
  sUpper: string,
  partnerId: string,
): ExtractedSurchargeRule[] {
  const rules: ExtractedSurchargeRule[] = [];
  const sortedRows = Object.keys(grid)
    .map(Number)
    .sort((a, b) => a - b);

  // 1. Surcharge fee table (e.g. UPS - Phu Phi, MKLOG - Phu Phi Xuat HQ)
  if (sUpper.includes('PHU PHI') || sUpper.includes('PHỤ PHÍ') || sUpper.includes('SURCHARGE')) {
    let currentSectionGroup: 'AIR' | 'SEA_AU_CA_EU' | 'SEA_US' | 'SEA' = 'AIR';
    let currentTransportMode: 'AIR' | 'SEA' = 'AIR';
    let currentSectionRegion = 'MULTI_ZONE';
    let currentWeightBasis: 'ITEM_WEIGHT' | 'TOTAL_SHIPMENT_WEIGHT' = 'ITEM_WEIGHT';

    for (const rNum of sortedRows) {
      const rowCells = Object.values(grid[rNum] || {}).map((c) => c.val.trim()).filter(Boolean);
      if (rowCells.length === 0) continue;
      const rowJoined = rowCells.join(' ');
      const rowJoinedUpper = rowJoined.toUpperCase();

      // Track SEA vs AIR subsections in Phụ Phí Xuất HQ (e.g. R50 "SEA AUSTRALIA, CANADA, CHÂU ÂU", R67 "SEA VN - USA")
      if (/ĐƯỜNG\s*BIỂN|^\s*[12]\s*\/\s*PHỤ\s*PHÍ\s*HQ\s*ĐƯỜNG\s*BIỂN|\bSEA\s+(?:AUSTRALIA|VN\s*-\s*USA)/i.test(rowJoinedUpper)) {
        currentTransportMode = 'SEA';
        currentWeightBasis = 'TOTAL_SHIPMENT_WEIGHT';
        if (/AUSTRALIA|ÚC|CANADA|CHÂU\s*ÂU|\bEU\b/i.test(rowJoinedUpper)) {
          currentSectionGroup = 'SEA_AU_CA_EU';
          currentSectionRegion = 'AU,CANADA,EU';
        } else if (/USA|\bUS\b|MỸ/i.test(rowJoinedUpper)) {
          currentSectionGroup = 'SEA_US';
          currentSectionRegion = 'USA';
        } else {
          currentSectionGroup = 'SEA';
          currentSectionRegion = 'MULTI_ZONE';
        }
        continue;
      }

      if (rowCells.length < 2) continue;
      if (
        /^(STT|NO\.?|LƯU\s*Ý)\b/.test(rowJoinedUpper) ||
        /\b(MẶT HÀNG PHỤ THU|TÊN PHỤ PHÍ|LOẠI PHỤ PHÍ|TÊN MẶT HÀNG)\b/.test(rowJoinedUpper)
      ) {
        continue;
      }

      // Support both keyword-labeled rows (UPS) and STT | Item Name | Surcharge Formula rows (MKLOG)
      const nonIndexCells = rowCells.filter((v) => !/^\d{1,3}$/.test(v));
      if (nonIndexCells.length < 2) continue;

      const nameCell =
        nonIndexCells.find((v) => /phụ phí|surcharge|quá khổ|pallet|vùng sâu|địa chỉ/i.test(v)) ||
        nonIndexCells[0];
      const feeCell =
        [...nonIndexCells]
          .reverse()
          .find(
            (v) =>
              v !== nameCell &&
              !/(?:nêu dưới đây|tiêu chuẩn|vượt quá kích thước)/i.test(v) &&
              (/\d{1,3}([.,]\d{3})+/.test(v) ||
                /\d+\s*(k\b|tr\b|vnđ|vnd|đ\b|usd|\$|gbp|bảng|cad|aud|eur|€|\/\s*kg\b)/i.test(v)),
          ) ||
        [...nonIndexCells]
          .reverse()
          .find(
            (v) =>
              v !== nameCell &&
              (/\d{1,3}([.,]\d{3})+/.test(v) ||
                /\d+\s*(k\b|tr\b|vnđ|vnd|đ\b|usd|\$|gbp|bảng|cad|aud|eur|€|\/\s*kg\b)/i.test(v)),
          ) ||
        '';

      const isManualCheckCaseRow =
        !feeCell &&
        nonIndexCells.some((v) => v !== nameCell && /\bcheck\s*case\b|tùy\s*case|liên\s*hệ\s*báo\s*giá/i.test(v));

      if (nameCell && isManualCheckCaseRow) {
        const checkText = nonIndexCells.find((v) => v !== nameCell && /check\s*case/i.test(v)) || 'Check Case';
        rules.push({
          partnerId,
          ruleCategory: 'COMMODITY',
          chargeScope: 'SHIPMENT_CONDITIONAL',
          targetRegion: currentSectionRegion,
          commodityCode: `FEE_${currentSectionGroup}_${rNum}`.slice(0, 36),
          commodityNameVi: `${nameCell.substring(0, 55)} [Check Case]`,
          ruleStatusOverride: 'HOLD',
          surchargeAmount: 0,
          surchargeUnit: 'MANUAL_CHECK_CASE',
          currency: 'VND',
          tiersJson: JSON.stringify({
            sectionGroup: currentSectionGroup,
            transportMode: currentTransportMode,
            weightBasis: currentWeightBasis,
            manualCheckRequired: true,
          }),
          sourceSheetName: sName,
          sourceRowIndex: rNum,
          notes: `${checkText} · Nhóm ${currentSectionGroup}`,
        });
        continue;
      }

      if (nameCell && feeCell) {
        const noteCellText = nonIndexCells.find((v) => v !== nameCell && v !== feeCell) || '';
        const fullRowText = `${feeCell} ${noteCellText}`.trim();
        const detectedCurrency = detectSurchargeCurrency(feeCell);
        let cleanFee = feeCell;
        while (/(\d)[.,](\d{3})(?!\d)/.test(cleanFee)) {
          cleanFee = cleanFee.replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2');
        }
        // Check pure percentage rule like "tương đương 2,4% trên tổng thuế nhập khẩu, tối thiểu 228,264 VNĐ"
        const pctOnlyMatch =
          !/(\d+)\s*(?:k\b|tr\b|vnđ|vnd|đ\b|\/kg|\/kiện)/i.test(cleanFee.split(/tối thiểu|min/i)[0] || '') &&
          cleanFee.match(/(\d+(?:[.,]\d+)?)\s*%/);
        if (pctOnlyMatch) {
          const pctVal = parseFloat(pctOnlyMatch[1].replace(',', '.'));
          const minAmt = findMinimumAmount(feeCell);
          if (pctVal > 0) {
            rules.push(reviewIfUncertain({
              partnerId,
              ruleCategory: 'COMMODITY',
              chargeScope: 'SHIPMENT_CONDITIONAL',
              targetRegion: currentSectionRegion,
              commodityCode: `FEE_${currentSectionGroup}_${rNum}`.slice(0, 36),
              commodityNameVi: nameCell.substring(0, 80),
              surchargeAmount: pctVal,
              surchargeUnit: 'PERCENT',
              currency: detectedCurrency,
              minSurchargeAmount: minAmt,
              tiersJson: JSON.stringify({
                sectionGroup: currentSectionGroup,
                transportMode: currentTransportMode,
                weightBasis: currentWeightBasis,
              }),
              sourceSheetName: sName,
              sourceRowIndex: rNum,
              notes: fullRowText.substring(0, 180),
            }, fullRowText));
          }
          continue;
        }

        const allNums = Array.from(cleanFee.matchAll(/(\d+(?:[.,]\d+)?)\s*(k\b|tr\b)?/gi));
        // Pick the first realistic monetary figure (skip weights "<5kg", pieces ">5 Món", grams "1gr", percentages "2.4%")
        let amount = 0;
        for (const m of allNums) {
          const afterIdx = (m.index ?? 0) + m[0].length;
          const trailing = cleanFee.slice(afterIdx, afterIdx + 10).toLowerCase();
          if (/^\s*(%|kg|g|gr|món|mon|cm|cbm|m3|con|ngày)\b/.test(trailing)) continue;
          let val = parseFloat(m[1].replace(',', '.'));
          const mult = (m[2] || '').toLowerCase();
          if (mult === 'k' && detectedCurrency === 'VND') val *= 1000;
          else if (mult === 'tr' && detectedCurrency === 'VND') val *= 1000000;
          // Skip stray single/double-digit footnote indexes like "2" in VND descriptive cells without k/tr
          if (detectedCurrency === 'VND' && !mult && val < 1000 && !/(\/|usd|gbp|cad|eur|aud)/i.test(cleanFee)) {
            continue;
          }
          if (val > 0) {
            amount = val;
            break;
          }
        }
        const feeMoney = analyzeMoneyText(feeCell);
        let currency = detectedCurrency;
        if (feeMoney.amounts.length > 0) {
          amount = feeMoney.amounts[0].value;
          currency = resolveMentionCurrency(feeMoney.amounts[0], feeMoney.amounts, feeCell);
        }
        if (amount > 0) {
          const unit = detectUnitForAmount(feeCell, feeMoney.amounts, feeMoney.amounts[0]);
          // Trap guard: never flag "Phụ Phí Xuất HQ" rows as MANDATORY_BASELINE just because sheet/item says "hq xuất"
          const isMandatoryBaseline = /(?:^|\b)(?:phụ\s*phí\s*xăng\s*dầu|xăng\s*dầu|ppxd|\bfuel\b|\bpss\b|peak\s*season)/i.test(
            nameCell,
          );
          const hasTierOrRange = /(<|>|-|–|\+|tùy|kích thước|món|chai)/i.test(feeCell);
          const parsedTiersRaw = parseSurchargeTiers(feeCell, detectedCurrency);
          const parsedTiersObj = parsedTiersRaw ? (JSON.parse(parsedTiersRaw) as Record<string, unknown>) : {};
          const rowWeightBasis =
            currentTransportMode === 'SEA' || /cả\s*lô|kiện\s*hàng\s*đó|full\s*của\s*kiện/i.test(noteCellText)
              ? 'TOTAL_SHIPMENT_WEIGHT'
              : currentWeightBasis;
          const requiresItemCount =
            Boolean(parsedTiersObj.extraPerPiece) ||
            (Array.isArray(parsedTiersObj.itemTiers) && parsedTiersObj.itemTiers.length > 0) ||
            unit === 'PER_ITEM';
          const boundaryGapValues: number[] = [];
          if (Array.isArray(parsedTiersObj.weightTiers)) {
            const wt = parsedTiersObj.weightTiers as Array<{
              minKg: number;
              maxKg: number;
              inclusiveMin?: boolean;
              inclusiveMax?: boolean;
            }>;
            for (const t of wt) {
              if (t.maxKg < 999999 && t.inclusiveMax === false && !boundaryGapValues.includes(t.maxKg)) {
                boundaryGapValues.push(t.maxKg);
              }
              if (t.minKg > 0 && t.inclusiveMin === false && !boundaryGapValues.includes(t.minKg)) {
                boundaryGapValues.push(t.minKg);
              }
            }
          }
          if (Array.isArray(parsedTiersObj.itemTiers)) {
            const it = parsedTiersObj.itemTiers as Array<{
              minCount: number;
              maxCount: number;
              inclusiveMin?: boolean;
              inclusiveMax?: boolean;
            }>;
            for (const t of it) {
              if (t.maxCount < 999999 && t.inclusiveMax === false && !boundaryGapValues.includes(t.maxCount)) {
                boundaryGapValues.push(t.maxCount);
              }
              if (t.minCount > 0 && t.inclusiveMin === false && !boundaryGapValues.includes(t.minCount)) {
                boundaryGapValues.push(t.minCount);
              }
            }
          }
          const enrichedTiers = JSON.stringify({
            ...parsedTiersObj,
            sectionGroup: currentSectionGroup,
            transportMode: currentTransportMode,
            weightBasis: rowWeightBasis,
            ...(requiresItemCount ? { requiresItemCount: true } : {}),
            ...(boundaryGapValues.length > 0 ? { boundaryGapValues } : {}),
            ...(parsedTiersObj.rangeMax ? { rangeUpperFallback: true } : {}),
            ...(/check\s*case/i.test(fullRowText) ? { manualCheckNote: true } : {}),
          });
          const secPrefix = currentTransportMode === 'SEA' ? `[${currentSectionGroup}] ` : '';

          rules.push(reviewIfUncertain({
            partnerId,
            ruleCategory: 'COMMODITY',
            chargeScope: isMandatoryBaseline ? 'MANDATORY_BASELINE' : 'SHIPMENT_CONDITIONAL',
            targetRegion: currentSectionRegion,
            commodityCode:
              currentSectionGroup === 'AIR' ? `FEE_${rNum}` : `FEE_${currentSectionGroup}_${rNum}`.slice(0, 36),
            commodityNameVi: hasTierOrRange
              ? `${secPrefix}${nameCell.substring(0, 50)} [${feeCell.substring(0, 48)}]`
              : `${secPrefix}${nameCell}`.substring(0, 80),
            surchargeAmount: amount,
            surchargeUnit: unit,
            currency,
            tiersJson: enrichedTiers,
            sourceSheetName: sName,
            sourceRowIndex: rNum,
            notes: `${fullRowText.substring(0, 145)} (${currentSectionGroup}/${rowWeightBasis})`,
          }, fullRowText));
        }
      }
    }
    return rules;
  }

  // 2. Remote / DAS Zipcode sheets (Remote USA, REMOTE TOLL, REMOTE AUPOST, US_DAS, UK_REMOTE, CA_ZONE, AU_ZONE...)
  const region = detectRegion(sUpper, '');
  const isDasSheet = sUpper.includes('DAS');
  const defaultZoneType = isDasSheet ? 'DAS' : 'REMOTE';
  let explicitVndRemoteFee = 0;
  let sheetFeeNote = '';

  for (let rr = 1; rr <= Math.min(8, sortedRows[sortedRows.length - 1] || 8); rr++) {
    const rowMap = grid[rr];
    if (!rowMap) continue;
    const rowCols = Object.keys(rowMap).map(Number).sort((a, b) => a - b);
    for (const cc of rowCols) {
      const cellTxt = (rowMap[cc]?.val || '').trim();
      if (/vsvx|remote|das|vùng xa/i.test(cellTxt) && /vnd|vnđ|đ/i.test(cellTxt)) {
        const nextNum = parseFloat((rowMap[cc + 1]?.val || '').replace(/[.,]/g, ''));
        if (Number.isFinite(nextNum) && nextNum >= 50000) {
          explicitVndRemoteFee = Math.round(nextNum);
          sheetFeeNote = `${cellTxt}: ${explicitVndRemoteFee.toLocaleString('vi-VN')} VND`;
          break;
        }
      }
    }
    if (explicitVndRemoteFee > 0) break;
  }

  // Detect structured data table header (e.g. R9 in Remote USA, R12 in REMOTE TOLL/AUPOST, R1 in AU_ZONE/UK_REMOTE)
  let dataHeaderRow: number | null = null;
  let postcodeCols: number[] = [];
  let zoneClassCol: number | null = null;
  let stateCol: number | null = null;
  let noteCol: number | null = null;
  let feeCol: number | null = null;
  let unitCol: number | null = null;
  let feeColCurrency = 'VND';

  let bestHeaderScore = 0;

  for (const rNum of sortedRows) {
    if (rNum > 20) break;
    const rowMap = grid[rNum];
    if (!rowMap) continue;
    const cols = Object.keys(rowMap).map(Number).sort((a, b) => a - b);
    const foundPostCols: number[] = [];
    let descriptorCount = 0;
    for (const cc of cols) {
      const hVal = (rowMap[cc]?.val || '').trim().toUpperCase();
      if (/^(?:DESTINATION\s+)?POST[-\s]?CODE|POSTAL\s*CODE|\bZIP(?:\s*CODE)?\b/.test(hVal)) {
        foundPostCols.push(cc);
      } else if (
        /VÙNG|PHÂN LOẠI|TIER\s*ZONE|STATE|\bNOTE\b|GHI CHÚ|PHÍ|AMOUNT|BEYO?UND|UNIT|REGIONAL AREA/i.test(hVal)
      ) {
        descriptorCount++;
      }
    }
    if (foundPostCols.length > 0 && descriptorCount > 0) {
      const score = foundPostCols.length * 3 + descriptorCount;
      if (score >= bestHeaderScore) {
        bestHeaderScore = score;
        dataHeaderRow = rNum;
        postcodeCols = foundPostCols;
      }
    }
  }

  if (dataHeaderRow !== null) {
    const hRow = grid[dataHeaderRow] || {};
    const hCols = Object.keys(hRow).map(Number).sort((a, b) => a - b);
    for (const cc of hCols) {
      const hTxt = (hRow[cc]?.val || '').trim();
      const hUpper = hTxt.toUpperCase();
      if (
        !zoneClassCol &&
        /(^PHÂN LOẠI$|^VÙNG$|REGIONAL AREA|^BEYO?UND\s*CODE$|^NOTE$)/i.test(hUpper)
      ) {
        zoneClassCol = cc;
      }
      if (!stateCol && /^STATE$/i.test(hUpper)) {
        stateCol = cc;
      }
      if (!noteCol && /^GHI CHÚ$/i.test(hUpper)) {
        noteCol = cc;
      }
      if (!feeCol && /(PHÍ\s*VSVX|AMOUNT|SURCHARGE\s*FEE|MỨC PHÍ)/i.test(hUpper)) {
        feeCol = cc;
        feeColCurrency = detectSurchargeCurrency(hTxt);
      }
      if (!unitCol && /^UNIT|ĐƠN VỊ$/i.test(hUpper)) {
        unitCol = cc;
      }
    }
    if (!zoneClassCol && noteCol) {
      zoneClassCol = noteCol;
    }
  }

  const dataStartRow = dataHeaderRow !== null ? dataHeaderRow + 1 : 1;
  const seenZips = new Set<string>();

  // Track whether the sheet is a Metro+Remote / Zone mapping sheet (e.g. REMOTE TOLL, REMOTE AUPOST)
  const isZoneMapSheet =
    feeCol === null &&
    explicitVndRemoteFee === 0 &&
    (/toll|aupost/i.test(sUpper) ||
      sortedRows.some((rn) => {
        if (rn < dataStartRow || rn > dataStartRow + 40) return false;
        const zVal = zoneClassCol ? (grid[rn]?.[zoneClassCol]?.val || '').trim() : '';
        const stVal = stateCol ? (grid[rn]?.[stateCol]?.val || '').trim() : '';
        return /^\s*(?:metro|remote\s*[1-4]|beyond)\b/i.test(zVal) || /_(CAP|MET)\b/i.test(stVal);
      }));

  for (const rNum of sortedRows) {
    if (rNum < dataStartRow) continue;
    const rowMap = grid[rNum];
    if (!rowMap) continue;

    const rowClassText = zoneClassCol ? (rowMap[zoneClassCol]?.val || '').trim() : '';
    const rowStateText = stateCol ? (rowMap[stateCol]?.val || '').trim() : '';
    const rowNoteText = noteCol && noteCol !== zoneClassCol ? (rowMap[noteCol]?.val || '').trim() : '';

    // On combined Zone+Fee sheets (AU_ZONE & RAS TOLL), rows with empty RAS label and empty fee are normal Zone rows
    if (feeCol !== null && zoneClassCol !== null && !rowClassText && !(rowMap[feeCol]?.val || '').trim()) {
      continue;
    }
    // On fee-based Metro/Cap Zone sheets, skip Metro unless isZoneMapSheet (where Metro must be stored in ZIP_ZONE_MAP)
    if (!isZoneMapSheet && /^\s*metro\s*$/i.test(rowClassText) && !/remote/i.test(rowClassText)) {
      continue;
    }
    if (!isZoneMapSheet && stateCol !== null && /_(CAP|MET)\b/i.test(rowStateText) && !rowClassText) {
      continue;
    }

    let rowFeeResolved = explicitVndRemoteFee;
    let rowCurrency = 'VND';
    let rowUnit: 'PER_SHIPMENT' | 'PER_KG' | 'UNKNOWN_AMOUNT' | 'ZONE_MAP' =
      explicitVndRemoteFee > 0 ? 'PER_SHIPMENT' : isZoneMapSheet ? 'ZONE_MAP' : 'UNKNOWN_AMOUNT';

    if (feeCol && rowMap[feeCol]?.val) {
      const feeRaw = rowMap[feeCol].val.trim();
      let cleaned = feeRaw;
      while (/(\d)[.,](\d{3})(?!\d)/.test(cleaned)) {
        cleaned = cleaned.replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2');
      }
      const parsedFee = parseFloat(cleaned.replace(',', '.'));
      const minValid = feeColCurrency === 'VND' ? 10000 : 0.1;
      if (Number.isFinite(parsedFee) && parsedFee >= minValid) {
        rowFeeResolved = feeColCurrency === 'VND' ? Math.round(parsedFee) : Math.round(parsedFee * 100) / 100;
        rowCurrency = feeColCurrency;
        const unitRaw = unitCol ? (rowMap[unitCol]?.val || '').trim().toLowerCase() : '';
        rowUnit =
          unitRaw.includes('kg') || /\/kg\b/i.test(rowMap[feeCol]?.val || '') ? 'PER_KG' : 'PER_SHIPMENT';
      }
    }

    let rowZoneType = '';
    if (isZoneMapSheet) {
      if (/^\s*metro\s*$/i.test(rowClassText) || (/_(CAP|MET)\b/i.test(rowStateText) && !/remote/i.test(rowClassText))) {
        rowZoneType = 'METRO';
      } else if (/check\s*case/i.test(`${rowClassText} ${rowNoteText}`)) {
        rowZoneType = 'REMOTE_CHECK_CASE';
      } else {
        const rmMatch = `${rowClassText} ${rowNoteText}`.match(/remote\s*([1-4])/i);
        if (rmMatch) rowZoneType = `REMOTE_${rmMatch[1]}`;
        else if (/\bdas\b|vùng\s*sâu/i.test(rowClassText)) rowZoneType = 'DAS';
        else if (/remote|beyond|off\s*shore|regional/i.test(`${rowClassText} ${rowStateText}`)) rowZoneType = 'REMOTE';
        else rowZoneType = 'METRO';
      }
    } else {
      rowZoneType =
        rowFeeResolved > 0
          ? /\bdas\b|vùng sâu/i.test(rowClassText)
            ? 'DAS'
            : /remote|beyond|off\s*shore/i.test(rowClassText)
              ? 'REMOTE'
              : defaultZoneType
          : `${defaultZoneType}_NEEDS_FEE`;
    }

    const colsToScan = postcodeCols.length > 0 ? postcodeCols : Object.keys(rowMap).map(Number);

    for (const cIdx of colsToScan) {
      const raw = (rowMap[cIdx]?.val || '').trim();
      if (!raw) continue;
      // Support 1-5 digit US ZIPs (incl. PR 00606/00008 stored as 8, 12, 21, 48) when reading structured ZIP columns
      const isUsZip = region === 'USA' && (postcodeCols.length > 0 ? /^\d{1,5}$/.test(raw) : /^\d{4,5}$/.test(raw));
      const isAuZip = region === 'AU' && /^\d{3,4}$/.test(raw);
      const isPostalCode =
        (region === 'UK' || region === 'CANADA') &&
        /^[A-Z0-9]{2,4}(\s?[A-Z0-9]{2,4})?$/i.test(raw) &&
        /\d/.test(raw);

      if (isUsZip || isAuZip || isPostalCode) {
        const normalized =
          region === 'USA'
            ? raw.padStart(5, '0')
            : region === 'AU'
              ? raw.padStart(4, '0')
              : raw.replace(/\s+/g, '').toUpperCase();
        const dedupKey = `${normalized}::${rowZoneType}::${rowFeeResolved}`;
        if (!seenZips.has(dedupKey)) {
          seenZips.add(dedupKey);
          const detailLabel = [rowClassText, rowNoteText, rowStateText].filter(Boolean).join(' · ');
          const resolvedNote =
            rowFeeResolved > 0
              ? `${detailLabel || rowZoneType}: ${rowFeeResolved.toLocaleString('vi-VN')} ${rowCurrency}/${rowUnit === 'PER_KG' ? 'kg' : 'kiện'} (Sheet ${sName})`
              : isZoneMapSheet
                ? `Ánh xạ ZIP → ${rowZoneType}${detailLabel ? ` (${detailLabel})` : ''} (Sheet ${sName})`
                : detailLabel
                  ? `Vùng xa [${detailLabel}] — sheet ${sName} chưa nêu mức tiền VND`
                  : sheetFeeNote ||
                    `Thuộc vùng xa (${defaultZoneType}) — sheet ${sName} chỉ liệt kê mã Postcode, chưa nêu mức tiền VND`;

          rules.push({
            partnerId,
            ruleCategory: isZoneMapSheet ? 'ZIP_ZONE_MAP' : 'REMOTE_ZIPCODE',
            chargeScope: 'SHIPMENT_CONDITIONAL',
            targetRegion: region,
            surchargeAmount: rowFeeResolved,
            surchargeUnit: rowUnit,
            currency: rowCurrency,
            zipcodePattern: normalized,
            zoneType: rowZoneType,
            sourceSheetName: sName,
            sourceRowIndex: rNum,
            notes: resolvedNote.slice(0, 180),
          });
        }
      }
    }
  }

  return rules;
}

export function extractUkRemoteRules(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  sheetName: string,
  partnerId: string,
): Array<ExtractedSurchargeRule> {
  const block = readUkRemoteBlock(grid);
  if (!block) return [];
  const base = {
    partnerId,
    chargeScope: 'SHIPMENT_CONDITIONAL',
    targetRegion: 'UK',
    surchargeUnit: 'PER_PACKAGE',
    currency: 'VND',
    sourceSheetName: sheetName,
  } as const;
  const rules: Array<ExtractedSurchargeRule> = block.districts.map((d) => ({
    ...base,
    ruleCategory: 'REMOTE_ZIPCODE',
    surchargeAmount: block.amount,
    zipcodePattern: d.code,
    zoneType: 'REMOTE',
    sourceRowIndex: d.rowIndex,
    notes: `${d.areaName} (ô ${d.cellRef}); mức phí mỗi kiện ở ô ${block.feeCellRef || '(không thấy)'}`,
  }));
  if (block.unreadCellRefs.length > 0) {
    rules.push({
      ...base,
      ruleCategory: 'CONDITION_NOTE',
      surchargeAmount: 0,
      sourceRowIndex: 0,
      notes: `Khối vùng xa UK còn ô chưa đọc được dải mã: ${block.unreadCellRefs.join(', ')}`,
    });
  }
  return rules;
}
