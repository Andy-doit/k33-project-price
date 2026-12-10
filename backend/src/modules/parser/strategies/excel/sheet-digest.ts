import { ExcelSheetDigest } from '@infrastructure/ai-gateway/ai-gateway.service';

export function formatDigestRows(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  rowNums: number[],
  maxCellChars: number,
): string[] {
  const out: string[] = [];
  for (const rNum of rowNums) {
    const cells: string[] = [];
    const cols = Object.keys(grid[rNum] || {})
      .map(Number)
      .sort((a, b) => a - b);
    for (const cIdx of cols) {
      const cell = grid[rNum][cIdx];
      const cleanVal = (cell?.val || '').replace(/\s+/g, ' ').trim();
      if (!cleanVal || cleanVal.startsWith('=DISPIMG')) continue;
      cells.push(`${cell.ref}:${cleanVal.slice(0, maxCellChars)}`);
    }
    if (cells.length > 0) {
      out.push(`R${rNum} | ${cells.join(' | ')}`);
    }
  }
  return out;
}

/**
 * Build a compact structural digest for huge ZIP/Zone/Country sheets (e.g. 25,000+ rows):
 * captures top headers, notes, effective dates, and deduplicated distinct fee/zone templates
 * without blowing AI token budgets.
 */
export function buildCompactZoneMetaDigest(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  sheetIndex: number,
  sheetName: string,
  extractedRulesCount: number,
): ExcelSheetDigest {
  const sortedRows = Object.keys(grid)
    .map(Number)
    .sort((a, b) => a - b);

  const selectedRows = new Set<number>();
  for (const r of sortedRows.slice(0, 16)) selectedRows.add(r);

  const seenTemplates = new Set<string>();
  for (const r of sortedRows.slice(16)) {
    if (selectedRows.size >= 36) break;
    const nonZipVals = Object.values(grid[r] || {})
      .map((c) => c.val.replace(/\s+/g, ' ').trim())
      .filter((v) => v && !/^\d{3,6}$/.test(v) && !/^[A-Z]\d[A-Z](?:\s?[A-Z0-9]{2,3})?$/i.test(v));
    if (nonZipVals.length === 0) continue;
    const sig = nonZipVals.slice(0, 5).join('|').toLowerCase();
    if (!seenTemplates.has(sig)) {
      seenTemplates.add(sig);
      selectedRows.add(r);
    }
  }

  for (const r of sortedRows.slice(-4)) {
    const hasNote = Object.values(grid[r] || {}).some((c) =>
      /note|lưu ý|china|not serviced|remote|off shore|beyond/i.test(c.val),
    );
    if (hasNote) selectedRows.add(r);
  }

  const ordered = Array.from(selectedRows).sort((a, b) => a - b);
  const sampleRowsText = formatDigestRows(grid, ordered, 220);
  if (sampleRowsText.length > 0) {
    sampleRowsText.push(`[Tổng số dòng thực tế trong sheet: ${sortedRows.length}]`);
  }

  return {
    sheetIndex,
    sheetName,
    extractedItemsCount: 0,
    extractedRulesCount,
    needsAiReview: sampleRowsText.length > 0,
    sampleRowsText,
  };
}

export function buildSheetDigest(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  sheetIndex: number,
  sheetName: string,
  extractedItemsCount: number,
  extractedRulesCount: number,
  needsAiReview = true,
): ExcelSheetDigest {
  if (!needsAiReview) {
    return {
      sheetIndex,
      sheetName,
      extractedItemsCount,
      extractedRulesCount,
      needsAiReview: false,
      sampleRowsText: [],
    };
  }

  const sortedRows = Object.keys(grid)
    .map(Number)
    .sort((a, b) => a - b);

  const isParsedSurchargeTable = extractedItemsCount === 0 && extractedRulesCount >= 10;
  const isPolicyOrMetaSheet = extractedItemsCount === 0 && !isParsedSurchargeTable;
  const maxRowsForDigest = isParsedSurchargeTable ? 34 : isPolicyOrMetaSheet ? 90 : 28;
  const maxCellChars = isPolicyOrMetaSheet ? 750 : 190;

  const selectedRows = new Set<number>();
  const topTake = isParsedSurchargeTable ? 14 : isPolicyOrMetaSheet ? 40 : 12;
  const botTake = isParsedSurchargeTable ? 10 : isPolicyOrMetaSheet ? 18 : 8;
  for (const r of sortedRows.slice(0, topTake)) selectedRows.add(r);
  for (const r of sortedRows.slice(-botTake)) selectedRows.add(r);

  // Include rows containing text notes/rules/keywords (e.g. UPS - Phu Phi, Chinh sach den bu, Phu Phi Xuat HQ disclaimers)
  const noteRegex = isParsedSurchargeTable
    ? /note|lưu ý|chưa bao gồm|đã bao gồm|vat|ppxd|dim|miễn phí|miễn|giảm|tạm|bổ sung|hiệu lực|áp dụng|tất cả/i
    : /note|lưu ý|phụ thu|phụ phí|chưa bao gồm|đã bao gồm|vat|ppxd|dim|chia|miễn phí|miễn|giảm|cấm|msds|tpcn|go green|cao điểm|nhập từ|import|trả về|quá khổ|lưu kho|đền bù|bồi thường|chính sách|miễn khiếu|phạt|sơn gel|thuốc tây|nước hoa|khí nén|chất lỏng|loa|pin|bảng|gbp|cad|aud|eur|usd|tạm|bổ sung|hiệu lực|bảo hiểm|check/i;
  for (const r of sortedRows) {
    if (selectedRows.size >= maxRowsForDigest) break;
    const rowText = Object.values(grid[r] || {})
      .map((c) => c.val)
      .join(' ');
    if (noteRegex.test(rowText)) {
      selectedRows.add(r);
    }
  }

  const orderedSelected = Array.from(selectedRows).sort((a, b) => a - b);
  const sampleRowsText = formatDigestRows(grid, orderedSelected, maxCellChars);
  if (isParsedSurchargeTable && sampleRowsText.length > 0) {
    sampleRowsText.unshift(
      `[Hệ thống Code đã bóc sẵn ${extractedRulesCount} dòng phụ thu từ sheet này. AI không cần liệt kê lại từng mặt hàng chuẩn, chỉ kiểm tra tiêu đề/hiệu lực/VAT/PPXD/điều kiện miễn giảm hoặc quy tắc chưa bóc]`,
    );
  }

  return {
    sheetIndex,
    sheetName,
    extractedItemsCount,
    extractedRulesCount,
    needsAiReview: sampleRowsText.length > 0,
    sampleRowsText,
  };
}

export function extractEffectiveDateHint(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  sName: string,
): { effectiveFromHint?: string; effectiveNote?: string } {
  const monthNames: Record<string, number> = {
    january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
    july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  };
  for (let r = 1; r <= 15; r++) {
    for (const cIdx in grid[r] || {}) {
      const val = (grid[r][cIdx]?.val || '').replace(/\s+/g, ' ').trim();
      const ref = grid[r][cIdx]?.ref || `A${r}`;
      if (!val) continue;

      const mEn = val.match(
        /\bEffective\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i,
      );
      if (mEn) {
        const month = monthNames[mEn[1].toLowerCase()];
        const day = parseInt(mEn[2], 10);
        const year = parseInt(mEn[3], 10);
        if (month && day >= 1 && day <= 31) {
          return {
            effectiveFromHint: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
            effectiveNote: `Ô ${ref} (${sName}): ${val}`,
          };
        }
      }

      const m = val.match(
        /ÁP\s*DỤNG\s*TỪ\s*(?:NGÀY\s*)?(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?/i,
      );
      if (m) {
        const day = parseInt(m[1], 10);
        const month = parseInt(m[2], 10);
        const now = new Date();
        let year = now.getFullYear();
        if (m[3]) {
          const rawYr = parseInt(m[3], 10);
          year = rawYr < 100 ? 2000 + rawYr : rawYr;
        } else if (month > now.getMonth() + 3) {
          year -= 1;
        }
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
          const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          return {
            effectiveFromHint: iso,
            effectiveNote: `Ô ${ref} (${sName}): ${val}`,
          };
        }
        return { effectiveNote: `Ô ${ref} (${sName}): ${val}` };
      }

      const mSlash = r <= 3 ? val.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/) : null;
      if (mSlash) {
        const day = parseInt(mSlash[1], 10);
        const month = parseInt(mSlash[2], 10);
        const year = parseInt(mSlash[3], 10);
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
          return {
            effectiveFromHint: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
            effectiveNote: `Ô ${ref} (${sName}): ${val}`,
          };
        }
      }
    }
  }
  return {};
}
