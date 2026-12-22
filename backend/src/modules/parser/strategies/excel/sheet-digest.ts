import { ExcelSheetDigest } from '@infrastructure/ai-gateway/ai-gateway.service';

/** Ô chữ dài hơn mức này mới bị rút gọn (ghi chú dài cả đoạn vẫn gửi đủ) */
export const TEXT_CELL_CAP = 2000;
/** Dòng chỉ có số / mã ngắn mà code đã đọc: gửi vài dòng đầu và cuối cho AI thấy khung bảng */
const DATA_ROWS_HEAD = 12;
const DATA_ROWS_TAIL = 8;
/** Sheet vùng/ZIP nhỏ hơn mức này thì gửi đủ mọi dòng */
const ZONE_FULL_ROWS = 200;

const SYSTEM_CUT = 'hệ thống rút gọn';

export function formatDigestRows(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  rowNums: number[],
  maxCellChars: number,
  counter: { cutCells: number } = { cutCells: 0 },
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
      if (cleanVal.length > maxCellChars) {
        // Đánh dấu rõ chỗ hệ thống cắt để AI không tưởng file bị cắt
        counter.cutCells += 1;
        cells.push(`${cell.ref}:${cleanVal.slice(0, maxCellChars)}…[${SYSTEM_CUT} ô này, còn ${cleanVal.length - maxCellChars} ký tự — không phải file bị cắt]`);
      } else {
        cells.push(`${cell.ref}:${cleanVal}`);
      }
    }
    if (cells.length > 0) {
      out.push(`R${rNum} | ${cells.join(' | ')}`);
    }
  }
  return out;
}

/** Dòng có chữ ghi chú thật (câu, điều kiện), không chỉ số giá hay mã vùng ngắn */
const LETTERS = /\p{L}/gu;
function isNoteRow(row: Record<number, { val: string }> | undefined, keyword: RegExp): boolean {
  const vals = Object.values(row || {}).map((c) => (c.val || '').trim()).filter(Boolean);
  if (vals.length === 0) return false;
  if (keyword.test(vals.join(' '))) return true;
  return vals.some((v) => (v.match(LETTERS) ?? []).length >= 20);
}

function skippedLine(skipped: number): string | null {
  return skipped > 0
    ? `[${SYSTEM_CUT}: không gửi ${skipped} dòng chỉ có số giá / mã ngắn (code đã đọc đủ các dòng này). Đây KHÔNG phải file bị cắt.]`
    : null;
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

  // Sheet vùng nhỏ (vd danh mục 53 nước): gửi đủ, không chọn mẫu
  if (sortedRows.length <= ZONE_FULL_ROWS) {
    const counter = { cutCells: 0 };
    const rows = formatDigestRows(grid, sortedRows, TEXT_CELL_CAP, counter);
    return {
      sheetIndex,
      sheetName,
      extractedItemsCount: 0,
      extractedRulesCount,
      needsAiReview: rows.length > 0,
      sampleRowsText: rows,
      coverage: { rowsTotal: sortedRows.length, rowsSent: sortedRows.length, noteRowsTotal: sortedRows.length, noteRowsSent: sortedRows.length, cutCells: counter.cutCells },
    };
  }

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
  const counter = { cutCells: 0 };
  const sampleRowsText = formatDigestRows(grid, ordered, TEXT_CELL_CAP, counter);
  if (sampleRowsText.length > 0) {
    sampleRowsText.push(
      `[${SYSTEM_CUT}: sheet mã vùng/ZIP có ${sortedRows.length} dòng; chỉ gửi ${ordered.length} dòng gồm tiêu đề, mỗi kiểu phí/vùng một dòng và ghi chú cuối. Code đã đọc đủ mã. Đây KHÔNG phải file bị cắt.]`,
    );
  }

  return {
    sheetIndex,
    sheetName,
    extractedItemsCount: 0,
    extractedRulesCount,
    needsAiReview: sampleRowsText.length > 0,
    sampleRowsText,
    coverage: { rowsTotal: sortedRows.length, rowsSent: ordered.length, noteRowsTotal: null, noteRowsSent: null, cutCells: counter.cutCells },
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

  // Từ khóa nghiệp vụ trong ô ngắn (vd "DIM 6000", "MIN 21KG", "chưa gồm VAT")
  const noteRegex = /note|lưu ý|phụ thu|phụ phí|chưa bao gồm|đã bao gồm|bao gồm|vat|ppxd|fuel|dim|min|max|chia|miễn|giảm|cấm|msds|tpcn|go green|cao điểm|nhập từ|import|trả về|quá khổ|lưu kho|đền bù|bồi thường|chính sách|khiếu|phạt|tạm|bổ sung|hiệu lực|áp dụng|bảo hiểm|check|gbp|cad|aud|eur|usd|kiện|bill/i;

  // Sheet chính sách / ghi chú (code không đọc ra giá): gửi đủ mọi dòng.
  // Sheet giá / bảng phụ thu: gửi đủ mọi dòng có chữ ghi chú, dòng chỉ có số thì gửi vài dòng đầu cuối để thấy khung.
  const noteRows = isPolicyOrMetaSheet ? sortedRows : sortedRows.filter((r) => isNoteRow(grid[r], noteRegex));
  const noteSet = new Set(noteRows);
  const dataRows = sortedRows.filter((r) => !noteSet.has(r));
  const dataSent = dataRows.length <= DATA_ROWS_HEAD + DATA_ROWS_TAIL ? dataRows : [...dataRows.slice(0, DATA_ROWS_HEAD), ...dataRows.slice(-DATA_ROWS_TAIL)];
  const ordered = [...new Set([...noteRows, ...dataSent])].sort((a, b) => a - b);

  const counter = { cutCells: 0 };
  const sampleRowsText = formatDigestRows(grid, ordered, TEXT_CELL_CAP, counter);
  const skipped = skippedLine(dataRows.length - dataSent.length);
  if (skipped && sampleRowsText.length > 0) sampleRowsText.push(skipped);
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
    coverage: {
      rowsTotal: sortedRows.length,
      rowsSent: ordered.length,
      noteRowsTotal: noteRows.length,
      noteRowsSent: noteRows.length,
      cutCells: counter.cutCells,
    },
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
