import { XMLParser } from 'fast-xml-parser';
import { normalizeCurrencyCode } from '../money-text';
import { ExtractedExcelItem, WorkbookParseResult, ExtractedSurchargeRule, ExtractedCountryZone, SheetCatalogEntry, SpecialCellMarker } from './excel/types';
import AdmZip from 'adm-zip';
import { ExcelSheetDigest } from '@infrastructure/ai-gateway/ai-gateway.service';
import { colToIndex, parseCellRef, parseCellNumericRate, detectCurrencyToken, parseWeightToken, detectRegion } from './excel/cells';
import { extractEffectiveDateHint, buildCompactZoneMetaDigest, buildSheetDigest } from './excel/sheet-digest';
import { isCountryZoneSheet, extractCountryZonesFromSheet, hasEmbeddedCountryZoneTable } from './excel/country-zones';
import { extractPostcodeZones, extractTitledPostcodeZones } from './excel/postcode-zones';
import { isSurchargeSheet, detectCarrierCode } from './excel/money-detect';
import { extractItemFeeTable } from './excel/item-fee-table';
import { dropChargedFees, extractFluctuationNotes, truckColumnNotes } from './excel/fluctuation-notes';
import { extractSurchargesFromSheet, extractFeeScheduleSheet, extractUkRemoteRules } from './excel/fee-sheets';
import { extractInlineFootnoteSurcharges } from './excel/footnote-surcharges';
import { extractCommodityBlock } from './excel/commodity-block';
import { addNextKgSteps, extractStepTable } from './excel/step-table';
import { extractHorizontalBands } from './excel/horizontal-bands';
import { extractRateTablesFromSheet, readSheetNotes } from './excel/rate-tables';
import { separateAmbiguousServices } from './excel/service-identity';
import { readUkRemoteBlock } from './uk-remote-block';
import { findUnreadPriceCells, findUncapturedMoneyText, findReadbackMismatches, findSilentSheet } from '../unread-cells';

export type { ExtractedExcelItem, ExtractedSurchargeRule, ExtractedCountryZone, SheetCatalogEntry, SpecialCellMarker, WorkbookParseResult } from './excel/types';

type SheetGrid = Record<number, Record<number, { val: string; ref: string }>>;

function splitRateAboveFees(grid: SheetGrid, feeStartRow: number | undefined): { rateGrid: SheetGrid; hasRateAboveFees: boolean } {
  if (!feeStartRow) return { rateGrid: grid, hasRateAboveFees: false };
  const rows = Object.keys(grid).map(Number).sort((a, b) => a - b).filter((row) => row < feeStartRow - 1);
  const startsWith = (row: number, pattern: RegExp) => Object.values(grid[row]).some((c) => pattern.test(c.val.normalize('NFC').trim()));
  const headerRow = rows.find((row) => startsWith(row, /^(?:weight|trọng lượng|mức cân|khối lượng|số kg|cân nặng)/i));
  if (headerRow === undefined) return { rateGrid: grid, hasRateAboveFees: false };
  const noteRow = rows.find((row) => row > headerRow && startsWith(row, /^(?:ghi\s*chú|lưu\s*ý)/i)) ?? feeStartRow - 1;
  return { rateGrid: Object.fromEntries(rows.filter((row) => row < noteRow).map((row) => [row, grid[row]])), hasRateAboveFees: true };
}

/**
 * Sheet có bảng phụ thu thường kèm bảng phụ cạnh bảng cước (phụ phí theo zone, xe tải vài ô).
 * Bỏ cột "CHECK ZONE" và cột chỉ có số ở dưới một nửa số mức cân; các ô đó vẫn được báo là chưa đọc.
 */
function dropSideTables(items: ExtractedExcelItem[]): ExtractedExcelItem[] {
  const freight = items.filter((i) => !/check\s*zone/i.test(i.destZone));
  const perColumn = new Map<number, number>();
  for (const i of freight) perColumn.set(i.colIndex, (perColumn.get(i.colIndex) ?? 0) + 1);
  const fullest = Math.max(0, ...perColumn.values());
  return freight.filter((i) => perColumn.get(i.colIndex)! * 2 >= fullest);
}

/** Bộ đọc XML giữ nguyên "&#10;" (xuống dòng) trong ô chữ, nếu không giải mã nó lọt vào tên cột. */
const decodeNumericEntities = (text: string): string =>
  text.replace(/&#(x[0-9a-f]+|\d+);/gi, (whole, code: string) => {
    const point = /^x/i.test(code) ? parseInt(code.slice(1), 16) : Number(code);
    return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });

const XML_ENTITIES: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const decodeXmlText = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (whole, code: string) => {
      if (code[0] !== '#') return XML_ENTITIES[code.toLowerCase()] ?? whole;
      const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
    });

/**
 * Chữ trong sharedStrings.xml, giữ đúng như file (mỗi <si> một chuỗi, nối các đoạn <t>, bỏ phiên âm <rPh>).
 * Bộ đọc XML cắt dấu cách và đổi từng đoạn rich-text thành số, nên "125." + "000" thành "1250".
 */
export function readSharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const si of xml.matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)) {
    const body = (si[1] ?? '').replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '');
    const parts = [...body.matchAll(/<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g)].map((t) => t[1] ?? '');
    out.push(decodeXmlText(parts.join('')));
  }
  return out;
}

/**
 * Ô chữ ghi ngay trong sheet (t="inlineStr") viết bằng nhiều đoạn (rich-text): bộ đọc XML ép số từng đoạn
 * và không ghép, ô thành trống. Đọc chữ gốc theo địa chỉ ô, cùng cách với sharedStrings.
 */
export function readRichInlineStrings(sheetXml: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of sheetXml.matchAll(/<(?:\w+:)?c\b([^>]*[^/>])>\s*<(?:\w+:)?is>([\s\S]*?)<\/(?:\w+:)?is>/g)) {
    const attrs = c[1];
    const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
    if (!ref || !/\bt="inlineStr"/.test(attrs) || !/<(?:\w+:)?r>/.test(c[2])) continue;
    out.set(ref, readSharedStrings(`<si>${c[2]}</si>`)[0] ?? '');
  }
  return out;
}

/** '400.000', '12.500', '1.200.000': dấu chấm ngăn nghìn kiểu Việt Nam, không phải số thập phân */
const THOUSANDS_GROUPED = /^\d{1,3}(?:\.\d{3})+$/;
/** Ô số có đúng 3 số lẻ ("4.125", "12345.678"): xlsx luôn ghi dấu chấm thập phân, không phải dấu nghìn */
const NUMERIC_THREE_DECIMALS = /^-?\d+\.\d{3}$/;
const unmarkGrouped = (val: string) => (val.startsWith(' ') && THOUSANDS_GROUPED.test(val.slice(1)) ? val.slice(1) : val);

export class ExcelParserStrategy {
  private xmlParser: XMLParser;

  constructor() {
    this.xmlParser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      // Bộ đọc XML tự đổi chữ trông như số thành số; giữ cách đó (tiêu đề vùng "06" → 6),
      // trừ số tiền phân nhóm nghìn: "400.000" mà thành 400 thì giá sai mà không ai biết.
      // Trả chuỗi khác đi (thêm dấu cách đầu) thì bộ đọc để nguyên; dấu cách bỏ đi khi đặt vào lưới ô.
      tagValueProcessor: (_tag: string, value: string) => (THOUSANDS_GROUPED.test(value.trim()) ? ` ${value.trim()}` : value),
      // "0x1A", "2E10" là mã hàng / ghi chú, không phải số 26 hay 20 tỷ
      numberParseOptions: { hex: false, leadingZeros: true, eNotation: false },
    });
  }

  public parseBuffer(buffer: Buffer, partnerName: string, partnerId: string): ExtractedExcelItem[] {
    return this.parseWorkbook(buffer, partnerName, partnerId).items;
  }

  public parseWorkbook(
    buffer: Buffer,
    partnerName: string,
    partnerId: string,
  ): WorkbookParseResult {
    const admZipModule = AdmZip as unknown as { default?: typeof AdmZip };
    const ZipConstructor = admZipModule.default || AdmZip;
    const zip = new ZipConstructor(buffer);
    const zipEntries: AdmZip.IZipEntry[] = zip.getEntries();

    // 1. Parse Shared Strings
    const sharedStrings: string[] = [];
    const ssEntry = zipEntries.find((e) => e.entryName === 'xl/sharedStrings.xml');
    if (ssEntry) {
      const ssXml = ssEntry.getData().toString('utf8');
      const parsedSs = this.xmlParser.parse(ssXml);
      const siList = parsedSs.sst?.si || [];
      const normalizedSi = Array.isArray(siList) ? siList : [siList];
      // Chữ nhiều đoạn (rich-text) lấy thẳng từ XML: bộ đọc XML đổi từng đoạn thành số và cắt dấu cách,
      // nên "125." + "000" thành "1250". Chỉ dùng khi đếm khớp với bộ đọc, nếu không giữ cách cũ.
      const rawTexts = readSharedStrings(ssXml);
      const rawAligned = rawTexts.length === normalizedSi.length;

      normalizedSi.forEach((si, index) => {
        if (typeof si.t === 'string' || typeof si.t === 'number') {
          sharedStrings.push(String(si.t));
        } else if (si.t && (typeof si.t['#text'] === 'string' || typeof si.t['#text'] === 'number')) {
          sharedStrings.push(String(si.t['#text']));
        } else if (si.r) {
          if (rawAligned) {
            sharedStrings.push(rawTexts[index]);
            return;
          }
          const runs = (Array.isArray(si.r) ? si.r : [si.r]) as Array<{ t?: string | number | { '#text'?: string | number } }>;
          const text = runs
            .map((r) => (typeof r.t === 'object' ? String(r.t?.['#text'] ?? '') : String(r.t ?? '')))
            .join('');
          sharedStrings.push(text);
        } else {
          sharedStrings.push('');
        }
      });
    }

    // 2. Parse Workbook for Sheet Names
    const wbEntry = zipEntries.find((e) => e.entryName === 'xl/workbook.xml');
    if (!wbEntry) {
      return { items: [], surcharges: [], countryZones: [], sheetCatalog: [], sheetDigests: [] };
    }

    const wbXml = wbEntry.getData().toString('utf8');
    const parsedWb = this.xmlParser.parse(wbXml);
    const sheetsNode = parsedWb.workbook?.sheets?.sheet || [];
    const sheetArr = Array.isArray(sheetsNode) ? sheetsNode : [sheetsNode];

    // Map r:id -> worksheet archive path via xl/_rels/workbook.xml.rels so reordered sheets never misalign
    const relTargetMap = new Map<string, string>();
    const wbRelsEntry = zipEntries.find((e) => e.entryName === 'xl/_rels/workbook.xml.rels');
    if (wbRelsEntry) {
      const parsedRels = this.xmlParser.parse(wbRelsEntry.getData().toString('utf8'));
      const relNodesRaw = parsedRels?.Relationships?.Relationship || [];
      const relNodes = Array.isArray(relNodesRaw) ? relNodesRaw : [relNodesRaw];
      for (const rel of relNodes) {
        const id = String(rel?.['@_Id'] || '');
        const tgt = String(rel?.['@_Target'] || '');
        if (id && tgt) {
          const normalizedPath = tgt.startsWith('/')
            ? tgt.slice(1)
            : `xl/${tgt.replace(/^\.\//, '').replace(/^xl\//, '')}`;
          relTargetMap.set(id, normalizedPath);
        }
      }
    }

    const sortedSheetEntries = zipEntries
      .filter((e) => e.entryName.startsWith('xl/worksheets/sheet') && e.entryName.endsWith('.xml'))
      .sort((a, b) => {
        const numA = parseInt(a.entryName.replace('xl/worksheets/sheet', '').replace('.xml', ''), 10);
        const numB = parseInt(b.entryName.replace('xl/worksheets/sheet', '').replace('.xml', ''), 10);
        return numA - numB;
      });

    const hiddenSheetNames = new Set<string>();
    const orderedSheets: Array<{ name: string; entry: AdmZip.IZipEntry }> = [];
    for (let i = 0; i < sheetArr.length; i++) {
      const node = sheetArr[i];
      // Tên sheet ghi bằng mã ký tự ("AIR &#272;&#7912;C") phải giải mã như chữ trong ô, kẻo không nhận ra nước / khu vực
      const name = decodeNumericEntities(String(node?.['@_name'] || `Sheet${i + 1}`));
      const rId = String(node?.['@_r:id'] || '');
      if (['hidden', 'veryHidden'].includes(String(node?.['@_state'] || ''))) hiddenSheetNames.add(name);
      const relTarget = relTargetMap.get(rId);
      const matchedEntry =
        (relTarget ? zipEntries.find((e) => e.entryName === relTarget) : undefined) ||
        sortedSheetEntries[i];
      if (matchedEntry) {
        orderedSheets.push({ name, entry: matchedEntry });
      }
    }

    const items: ExtractedExcelItem[] = [];
    const surcharges: ExtractedSurchargeRule[] = [];
    const countryZones: ExtractedCountryZone[] = [];
    const sheetCatalog: SheetCatalogEntry[] = [];
    const sheetDigests: ExcelSheetDigest[] = [];
    const sheetGrids: Array<{ sheetName: string; grid: Record<number, Record<number, { val: string; ref: string }>> }> = [];
    const ukRemoteFeeCells: Array<{ sheetName: string; cellAddress: string }> = [];
    const specialCellMarkers: SpecialCellMarker[] = [];
    /** Ô có số tiền bị loại khỏi bảng giá ("sheet!ô"): phải được báo là chưa đọc. */
    const rejectedRateCells = new Set<string>();
    const fixedFxHints: NonNullable<WorkbookParseResult['fixedFxHints']> = [];
    let globalVatPolicy: WorkbookParseResult['globalVatPolicy'] = null;
    const zeroItemGrids: Record<string, { sheetIndex: number; grid: Record<number, Record<number, { val: string; ref: string }>> }> = {};
    // Ngày hiệu lực chỉ tự nhận từ sheet có giá cước; ngày ở sheet vùng xa/phụ lục chỉ để tham khảo
    const rateSheetDates = new Map<string, string>();
    // Sheet giá không ghi ngày: ngày ghi ở sheet khác chỉ là của sheet đó, không phải của cả file
    let undatedRateSheets = 0;
    let otherEffectiveNote: string | undefined;
    /** Ô công thức ra số mà file không lưu kết quả: đọc thành trống, nên phải báo ra. */
    const uncalculatedFormulas: NonNullable<WorkbookParseResult['uncalculatedFormulas']> = [];

    // 3. Scan each sheet
    for (let sIdx = 0; sIdx < orderedSheets.length; sIdx++) {
      const sFile = orderedSheets[sIdx].entry;
      const sName = orderedSheets[sIdx].name;
      const sXmlStr = sFile.getData().toString('utf8');
      const parsedSheet = this.xmlParser.parse(sXmlStr);
      const richInline = /<(?:\w+:)?is>\s*<(?:\w+:)?r>/.test(sXmlStr) ? readRichInlineStrings(sXmlStr) : null;

      const rowsNode = parsedSheet.worksheet?.sheetData?.row || [];
      const rows = Array.isArray(rowsNode) ? rowsNode : [rowsNode];

      // Build grid map: row -> colIdx -> { val, ref }
      const grid: Record<number, Record<number, { val: string; ref: string }>> = {};
      let maxColIdx = 0;
      const uncalculated: string[] = [];

      for (const r of rows) {
        const rNum = parseInt(r['@_r'] || '0', 10);
        if (!rNum) continue;
        grid[rNum] = {};
        const colsNode = r.c || [];
        const cols = Array.isArray(colsNode) ? colsNode : [colsNode];

        for (const c of cols) {
          const ref = String(c['@_r'] || '');
          const t = String(c['@_t'] || '');
          const rawV = c.v !== undefined ? String(c.v) : '';
          // Công thức ra chữ rỗng thì Excel không lưu <v> (bình thường); công thức ra số mà không có <v> là file chưa tính lại
          if (c.f !== undefined && c.v === undefined && !['str', 's', 'inlineStr', 'b', 'e'].includes(t) && ref) uncalculated.push(ref);
          let val = rawV;

          if (t === 's' && rawV !== '') {
            const ssIdx = parseInt(rawV, 10);
            val = sharedStrings[ssIdx] ?? '';
          } else if (t === 'inlineStr' && richInline?.has(ref)) {
            val = richInline.get(ref) ?? '';
          } else if (t === 'inlineStr' && c.is?.t !== undefined) {
            // Bộ đọc XML tự đổi "<t>6</t>" thành số 6: phải giữ lại, nếu không ô cân nặng thành trống
            val = typeof c.is.t === 'object' ? String(c.is.t['#text'] ?? '') : String(c.is.t);
          } else if ((t === '' || t === 'n') && NUMERIC_THREE_DECIMALS.test(rawV.trim())) {
            // Ô số: xlsx luôn ghi dấu chấm thập phân, "4.125" là 4,125 và "12345.678" là 12345,678 (Excel ghi 4125 thành "4125").
            // Thêm số 0 cuối để các bước sau không đọc nhầm thành 4.125 nghìn; giá trị không đổi.
            val = `${rawV.trim()}0`;
          }

          const colMatch = ref.match(/^[A-Z]+/);
          if (colMatch) {
            const cIdx = colToIndex(colMatch[0]);
            if (cIdx > maxColIdx) maxColIdx = cIdx;
            grid[rNum][cIdx] = { val: decodeNumericEntities(unmarkGrouped(val)), ref };
          }
        }
      }

      if (uncalculated.length) uncalculatedFormulas.push({ sheetName: sName, cells: uncalculated.slice(0, 5), count: uncalculated.length });

      // Propagate Merged Cells + track horizontal span width & vertical blank merge blocks (MERGED_EMPTY)
      const mergeGrid: Record<number, Record<number, string>> = {};
      const mergeSpanGrid: Record<number, Record<number, number>> = {};
      const verticalMergeChildGrid: Record<number, Record<number, boolean>> = {};
      const mergesNode = parsedSheet.worksheet?.mergeCells?.mergeCell || [];
      const merges = Array.isArray(mergesNode) ? mergesNode : [mergesNode];
      for (const m of merges) {
        const mRef = m?.['@_ref'];
        if (!mRef || !mRef.includes(':')) continue;
        const [startRef, endRef] = mRef.split(':');
        const start = parseCellRef(startRef);
        const end = parseCellRef(endRef);
        if (!start || !end) continue;

        const topLeftVal = grid[start.row]?.[start.col]?.val?.trim() || '';
        const spanCols = end.col - start.col + 1;

        for (let rr = start.row; rr <= end.row; rr++) {
          if (!mergeGrid[rr]) mergeGrid[rr] = {};
          if (!mergeSpanGrid[rr]) mergeSpanGrid[rr] = {};
          if (!verticalMergeChildGrid[rr]) verticalMergeChildGrid[rr] = {};
          for (let cc = start.col; cc <= end.col; cc++) {
            if (topLeftVal) {
              mergeGrid[rr][cc] = topLeftVal;
              mergeSpanGrid[rr][cc] = spanCols;
            }
            if (end.row > start.row && !(rr === start.row && cc === start.col)) {
              verticalMergeChildGrid[rr][cc] = true;
            }
          }
        }
      }

      const sUpper = sName.toUpperCase();
      const sheetRowNums = Object.keys(grid).map(Number);
      let rawNonEmptyRows = 0;
      let rawNumericCells = 0;
      let sheetCurrencyContextText = `${sName} `;
      const sheetFxHints: string[] = [];

      for (const rn of sheetRowNums) {
        const rowCells = grid[rn] || {};
        const vals = Object.entries(rowCells)
          .map(([ci, cell]) => ({ col: Number(ci), val: (cell.val || '').trim(), ref: cell.ref }))
          .filter((x) => x.val.length > 0);
        if (vals.length === 0) continue;
        rawNonEmptyRows++;
        for (const x of vals) {
          sheetCurrencyContextText += `${x.val.toUpperCase()} `;
          if (x.col > 1 && parseCellNumericRate(x.val, true) !== null) {
            rawNumericCells++;
          }
          // Capture company-wide VAT rule from CHÍNH SÁCH ĐỀN BÙ (Điều 4)
          if (
            (!globalVatPolicy || sUpper.includes('CHÍNH SÁCH') || sUpper.includes('ĐỀN BÙ')) &&
            /4\s*\/\.\s*BẢNG\s*GIÁ\s*CHƯA\s*(?:BAO\s*)?GỒM\s*VAT\s*(\d+(?:[.,]\d+)?)\s*%/i.test(x.val)
          ) {
            const mVat = x.val.match(/VAT\s*(\d+(?:[.,]\d+)?)\s*%/i);
            const rateNum = mVat ? parseFloat(mVat[1].replace(',', '.')) : 8;
            if (!globalVatPolicy || sUpper.includes('CHÍNH SÁCH') || sUpper.includes('ĐỀN BÙ')) {
              globalVatPolicy = {
                status: 'EXCL',
                rate: rateNum,
                sourceSheet: sName,
                sourceCell: x.ref,
                quote: x.val.split(/\r?\n/)[0].trim().slice(0, 120),
              };
            }
          }
          // Capture Fixed FX hints (e.g. "Tỷ Giá Cố Định : 26.500", "20.000Vnd")
          const fxM = x.val.match(/TỶ\s*GIÁ(?:\s*CỐ\s*ĐỊNH)?\s*[:=]?\s*(\d{2}[.,]\d{3})\s*(VNĐ|VND|Đ)?/i);
          if (fxM) {
            const fxVal = parseFloat(fxM[1].replace(/[.,]/g, ''));
            if (fxVal >= 10000 && fxVal <= 50000) {
              const explicitFxCur = detectCurrencyToken(x.val.toUpperCase());
              const sheetCtxCur =
                explicitFxCur ||
                (sUpper.includes('SEA US') || /\$\s*\/\s*KIỆN|\bUSD\b/i.test(sheetCurrencyContextText)
                  ? sUpper.includes('CAN')
                    ? null
                    : 'USD'
                  : sUpper.includes('ÚC') || sUpper.includes('AU')
                    ? 'AUD'
                    : null);
              fixedFxHints.push({
                sheetName: sName,
                cellAddress: x.ref,
                rateValue: fxVal,
                inferredCurrency: explicitFxCur || sheetCtxCur,
                rawText: x.val.replace(/\s+/g, ' ').trim().slice(0, 120),
              });
              sheetFxHints.push(`${x.ref}: ${x.val.replace(/\s+/g, ' ').trim().slice(0, 60)}`);
            }
          }
        }
      }

      sheetGrids.push({ sheetName: sName, grid });
      surcharges.push(...extractFluctuationNotes(grid, sName, partnerId));
      const effMeta = extractEffectiveDateHint(grid, sName);
      if (effMeta.effectiveNote && !otherEffectiveNote) {
        otherEffectiveNote = effMeta.effectiveNote;
      }

      surcharges.push(...extractTitledPostcodeZones(grid, sName, partnerId));
      const postcodeZones = extractPostcodeZones(grid, sName, partnerId);
      if (postcodeZones.length > 0) {
        surcharges.push(...postcodeZones);
        sheetCatalog.push({
          sheetIndex: sIdx,
          sheetName: sName,
          category: 'ZONE_REMOTE',
          extractedItems: 0,
          extractedRules: postcodeZones.length,
          rawNonEmptyRows,
          rawNumericCells,
          reconciliationNote: `Bóc ${postcodeZones.length} dòng mã bưu chính → vùng`,
          ...(effMeta.effectiveNote ? { effectiveNote: effMeta.effectiveNote } : {}),
        });
        sheetDigests.push(buildCompactZoneMetaDigest(grid, sIdx, sName, postcodeZones.length));
        continue;
      }

      // Check if this is a Country-to-Zone mapping sheet (e.g. DHL - ZONE, UPS - Zone)
      if (isCountryZoneSheet(grid, sUpper)) {
        const czRules = extractCountryZonesFromSheet(
          grid,
          mergeGrid,
          maxColIdx,
          sName,
          sUpper,
          partnerId,
        );
        countryZones.push(...czRules);
        sheetCatalog.push({
          sheetIndex: sIdx,
          sheetName: sName,
          category: 'COUNTRY_ZONE',
          extractedItems: 0,
          extractedRules: czRules.length,
          rawNonEmptyRows,
          rawNumericCells,
          reconciliationNote: `Bóc ${czRules.length} ánh xạ quốc gia→zone từ ${rawNonEmptyRows} dòng dữ liệu`,
          ...(effMeta.effectiveFromHint ? { effectiveFromHint: effMeta.effectiveFromHint } : {}),
          ...(effMeta.effectiveNote ? { effectiveNote: effMeta.effectiveNote } : {}),
        });
        sheetDigests.push(buildCompactZoneMetaDigest(grid, sIdx, sName, czRules.length));
        continue;
      }

      // Check if this is a Zone / Remote / DAS / Surcharge sheet
      if (isSurchargeSheet(sUpper)) {
        const rules = extractSurchargesFromSheet(
          grid,
          sName,
          sUpper,
          partnerId,
        );
        surcharges.push(...rules);
        const isSurchargeTable =
          sUpper.includes('PHU PHI') || sUpper.includes('PHỤ PHÍ') || sUpper.includes('SURCHARGE');
        sheetCatalog.push({
          sheetIndex: sIdx,
          sheetName: sName,
          category: isSurchargeTable ? 'SURCHARGE' : 'ZONE_REMOTE',
          extractedItems: 0,
          extractedRules: rules.length,
          rawNonEmptyRows,
          rawNumericCells,
          reconciliationNote: isSurchargeTable
            ? `Bóc ${rules.length} dòng phụ phí từ ${rawNonEmptyRows} dòng dữ liệu`
            : `Bóc ${rules.length} mã vùng/ZIP từ ${rawNonEmptyRows} dòng dữ liệu`,
          ...(effMeta.effectiveFromHint ? { effectiveFromHint: effMeta.effectiveFromHint } : {}),
          ...(effMeta.effectiveNote ? { effectiveNote: effMeta.effectiveNote } : {}),
        });
        if (isSurchargeTable) {
          sheetDigests.push(buildSheetDigest(grid, sIdx, sName, 0, rules.length, true));
        } else {
          sheetDigests.push(buildCompactZoneMetaDigest(grid, sIdx, sName, rules.length));
        }
        continue;
      }

      // Bảng phụ thu theo mặt hàng (tiêu đề cột "MẶT HÀNG | PHỤ THU ..."): không phải bảng cước
      // Chỉ xét sheet mang tên phụ thu/phụ phí: không bao giờ bỏ qua cước của một sheet bảng giá
      const itemFeeRules = /PH[ỤU]\s*(?:TH[UỤ]|PH[IÍ])/.test(sUpper) ? extractItemFeeTable(grid, sName, partnerId) : [];
      if (itemFeeRules.length > 0) {
        surcharges.push(...itemFeeRules);
        sheetCatalog.push({
          sheetIndex: sIdx,
          sheetName: sName,
          category: 'SURCHARGE',
          extractedItems: 0,
          extractedRules: itemFeeRules.length,
          rawNonEmptyRows,
          rawNumericCells,
          reconciliationNote: `Bóc ${itemFeeRules.length} mặt hàng phụ thu, tất cả cần người kiểm`,
          ...(effMeta.effectiveNote ? { effectiveNote: effMeta.effectiveNote } : {}),
        });
        sheetDigests.push(buildSheetDigest(grid, sIdx, sName, 0, itemFeeRules.length, true));
        continue;
      }

      const feeTableRules = extractFeeScheduleSheet(grid, sName, partnerId);
      // Bảng phụ thu đặt dưới bảng cước: vẫn đọc cước. Chỉ lấy phần nằm trên dòng ghi chú đầu tiên,
      // vì các bảng phụ phía dưới ghi chú (phí giao lại, beyond COD) không phải cước.
      const { rateGrid, hasRateAboveFees } = splitRateAboveFees(grid, feeTableRules[0]?.sourceRowIndex);
      if (feeTableRules.length > 0 && !hasRateAboveFees) {
        surcharges.push(...feeTableRules);
        sheetCatalog.push({
          sheetIndex: sIdx,
          sheetName: sName,
          category: 'SURCHARGE',
          extractedItems: 0,
          extractedRules: feeTableRules.length,
          rawNonEmptyRows,
          rawNumericCells,
          reconciliationNote: `Bóc ${feeTableRules.length} loại phí từ bảng phí phụ trội, tất cả cần người kiểm`,
          ...(effMeta.effectiveNote ? { effectiveNote: effMeta.effectiveNote } : {}),
        });
        sheetDigests.push(buildSheetDigest(grid, sIdx, sName, 0, feeTableRules.length, true));
        continue;
      }

      // 4. Rate Table Extraction (supports side-by-side + stacked tables + footnotes + embedded CountryZone)
      const embeddedZones = hasEmbeddedCountryZoneTable(grid)
        ? extractCountryZonesFromSheet(grid, mergeGrid, maxColIdx, sName, sUpper, partnerId)
        : [];
      if (embeddedZones.length > 0) {
        countryZones.push(...embeddedZones);
      }

      const blockRules = extractCommodityBlock(grid, sName, partnerId);
      // Dòng đã thuộc khối phụ thu thì không đọc lại lần nữa như ghi chú lẻ
      const blockRows = new Set([...blockRules, ...feeTableRules].map((r) => r.sourceRowIndex));
      const inlineRules = [
        ...extractInlineFootnoteSurcharges(grid, sName, partnerId).filter((r) => !blockRows.has(r.sourceRowIndex)),
        ...blockRules,
        ...feeTableRules,
      ];
      const sheetDiag: { specialCellMarkers: SpecialCellMarker[]; mergedEmptyCells: string[]; rejectedCells: string[] } = {
        specialCellMarkers: [],
        mergedEmptyCells: [],
        rejectedCells: [],
      };
      let sheetItems = extractRateTablesFromSheet(
        rateGrid,
        mergeGrid,
        mergeSpanGrid,
        maxColIdx,
        sName,
        sIdx,
        partnerId,
        partnerName,
        inlineRules,
        verticalMergeChildGrid,
        sheetDiag,
      );

      if (hasRateAboveFees) sheetItems = dropSideTables(sheetItems);
      // Sheet tên "PHỤ THU": bảng mặt hàng chịu phụ thu (STT, tên hàng, mức phí), không phải bảng cước.
      // Số thứ tự bị đọc thành cân nặng và mức phí thành giá cước nếu để lọt; các ô số này sẽ được hỏi lại ở bước "ô chưa đọc".
      if (/PH[ỤU]\s*TH[UỤ]/.test(sUpper)) sheetItems = [];
      // Sheet "PHÍ PHÁT …": phí giao chặng cuối trọn theo kiện, cộng thêm vào cước chứ không phải một dịch vụ để chọn
      if (/^\s*PH[ÍI]\s*(?:PH[ÁA]T|GIAO)/.test(sUpper.normalize('NFC'))) sheetItems = [];
      addNextKgSteps(rateGrid, sheetItems);
      // Ô nằm dưới tiêu đề mức cân ngang thuộc bảng ngang: mức cân lấy từ tiêu đề, không lấy từ cột cân của bảng bên cạnh
      const horizontal = extractHorizontalBands(rateGrid, sName, sIdx, partnerId, partnerName, mergeGrid);
      const horizontalCells = new Set(horizontal.map((i) => i.cellAddress));
      // Tiêu đề bảng ngang không ghi tiền thì giữ đơn vị đã đọc được ở chính cột đó
      const known = new Map(sheetItems.filter((i) => horizontalCells.has(i.cellAddress)).map((i) => [i.colIndex, i.currency]));
      for (const item of horizontal) if (item.currency === 'UNKNOWN') item.currency = known.get(item.colIndex) ?? 'UNKNOWN';
      sheetItems = [...sheetItems.filter((i) => !horizontalCells.has(i.cellAddress)), ...horizontal];

      const stepped = sheetItems.length === 0 ? extractStepTable(rateGrid, sName, sIdx, partnerId, partnerName) : [];
      sheetItems.push(...stepped);
      // Bảng mức cân ngang và bảng bậc thang: PPXD/VAT lấy theo ghi chú của cả sheet, như bảng cột cân
      if (horizontal.length > 0 || stepped.length > 0) fillSheetTax([...horizontal, ...stepped], readSheetNotes(rateGrid, sName));

      surcharges.push(...inlineRules);
      if (/\bUK\b/.test(sUpper)) {
        const feeCell = readUkRemoteBlock(grid);
        if (feeCell?.amount) ukRemoteFeeCells.push({ sheetName: sName, cellAddress: feeCell.feeCellRef });
        surcharges.push(...extractUkRemoteRules(grid, sName, partnerId));
      }
      specialCellMarkers.push(...sheetDiag.specialCellMarkers);

      items.push(...sheetItems);
      for (const ref of sheetDiag.rejectedCells) rejectedRateCells.add(`${sName}!${ref}`);
      const specialTokens = Array.from(
        new Set(sheetDiag.specialCellMarkers.map((m) => `${m.cellAddress}:${m.kind}(${m.token})`)),
      ).slice(0, 20);
      const reconParts: string[] = [
        sheetItems.length > 0
          ? `Bóc ${sheetItems.length} dòng cước / ~${rawNumericCells} ô số thô`
          : `0 dòng cước (${rawNonEmptyRows} dòng văn bản/chính sách)`,
      ];
      if (sheetDiag.mergedEmptyCells.length > 0) {
        reconParts.push(`${sheetDiag.mergedEmptyCells.length} ô gộp trống (MERGED_EMPTY)`);
      }
      if (embeddedZones.length > 0) {
        reconParts.push(`${embeddedZones.length} dòng quốc gia→zone nhúng`);
      }
      if (sheetFxHints.length > 0) {
        reconParts.push(`Tỷ giá ghi chú: ${sheetFxHints.join('; ')}`);
      }

      sheetCatalog.push({
        sheetIndex: sIdx,
        sheetName: sName,
        category: sheetItems.length > 0 ? 'RATE_TABLE' : 'META',
        extractedItems: sheetItems.length,
        extractedRules: inlineRules.length,
        rawNonEmptyRows,
        rawNumericCells,
        ...(sheetDiag.mergedEmptyCells.length > 0 ? { mergedEmptyCells: sheetDiag.mergedEmptyCells } : {}),
        ...(specialTokens.length > 0 ? { specialTokens } : {}),
        ...(sheetFxHints.length > 0 ? { fixedFxHints: sheetFxHints } : {}),
        reconciliationNote: reconParts.join(' · '),
        ...(effMeta.effectiveFromHint ? { effectiveFromHint: effMeta.effectiveFromHint } : {}),
        ...(effMeta.effectiveNote ? { effectiveNote: effMeta.effectiveNote } : {}),
      });

      if (sheetItems.length > 0 && effMeta.effectiveFromHint && !rateSheetDates.has(effMeta.effectiveFromHint)) {
        rateSheetDates.set(effMeta.effectiveFromHint, effMeta.effectiveNote || sName);
      }
      if (sheetItems.length > 0 && !effMeta.effectiveFromHint) undatedRateSheets += 1;

      // Read 100% of Rate Table & Meta sheets with AI so footnotes, VAT/fuel cues, commodities, and missed rows are never blind-skipped
      sheetDigests.push(
        buildSheetDigest(grid, sIdx, sName, sheetItems.length, inlineRules.length, true),
      );
      if (sheetItems.length === 0) {
        zeroItemGrids[sName] = { sheetIndex: sIdx, grid };
      }
    }

    separateAmbiguousServices(items);
    surcharges.push(...truckColumnNotes(items, surcharges, partnerId));

    const unreadCells = sheetGrids.flatMap(({ sheetName, grid }) => {
      const category = sheetCatalog.find((c) => c.sheetName === sheetName)?.category;
      // Sheet mã bưu chính / vùng quốc gia toàn số không phải giá
      if (category === 'ZONE_REMOTE' || category === 'COUNTRY_ZONE') {
        // Đọc được dòng nào rồi thì đây không phải ô giá bị sót; nhưng sheet đầy số mà không đọc được dòng nào phải được báo
        const entry = sheetCatalog.find((c) => c.sheetName === sheetName);
        if (!entry || entry.extractedRules > 0 || (entry.rawNumericCells ?? 0) < 50) return [];
        const numeric = Object.values(grid).flatMap((row) => Object.values(row)).filter((c) => /^\d[\d.,]*$/.test(c.val.trim()));
        return [{
          kind: 'ZONE' as const,
          sheetName,
          region: /AUS?\s?POST/i.test(sheetName) ? 'AU' : detectRegion(sheetName.toUpperCase(), ''),
          count: numeric.length,
          sample: numeric.slice(0, 12).map((c) => ({ cellAddress: c.ref, value: c.val.trim() })),
        }];
      }
      // Sheet danh bạ: số điện thoại trông như số tiền
      if (/(?<![\p{L}])(?:SĐT|SDT|LIÊN\s*HỆ)(?![\p{L}])/iu.test(sheetName.normalize('NFC'))) return [];
      const found = findUnreadPriceCells({
        sheetName,
        grid,
        usedCells: new Set([
          ...items.filter((i) => i.sheetName === sheetName).map((i) => i.cellAddress),
          // Ô mức phí của khối vùng xa đã thành quy tắc, không phải ô sót
          ...ukRemoteFeeCells.filter((c) => c.sheetName === sheetName).map((c) => c.cellAddress),
        ]),
        suspectCells: new Set(
          [...rejectedRateCells].filter((k) => k.startsWith(`${sheetName}!`)).map((k) => k.slice(sheetName.length + 1)),
        ),
        ruleCells: new Set(
          surcharges
            .filter((r) => r.sourceSheetName === sheetName && r.commodityCode?.startsWith('HQ_'))
            .flatMap((r) => r.notes?.match(/^Ô ([A-Z]+\d+):/)?.[1] ?? []),
        ),
        // Chỉ ở sheet phụ phí dạng bảng thì cả dòng mới thuộc về một khoản phí. Ở sheet cước,
        // ghi chú và bảng zone nằm cạnh bảng giá nên không được che cả dòng.
        usedRows: new Set(
          category === 'SURCHARGE'
            ? surcharges.filter((r) => r.sourceSheetName === sheetName).map((r) => r.sourceRowIndex)
            : [],
        ),
      });
      const uncaptured = findUncapturedMoneyText({
        sheetName,
        grid,
        usedCells: new Set(items.filter((i) => i.sheetName === sheetName).map((i) => i.cellAddress)),
        rules: surcharges.filter((r) => r.sourceSheetName === sheetName),
      });
      const readback = findReadbackMismatches(
        sheetName,
        grid,
        items.filter((i) => i.sheetName === sheetName),
      );
      const silent =
        !found && !uncaptured && !items.some((i) => i.sheetName === sheetName) && !surcharges.some((r) => r.sourceSheetName === sheetName)
          ? findSilentSheet(sheetName, grid)
          : null;
      return [found, uncaptured, readback, silent].flatMap((u) => (u ? [u] : []));
    });

    // Inherit company-wide VAT policy (CHÍNH SÁCH ĐỀN BÙ Điều 4) onto UNKNOWN-VAT items with FROM_FILE provenance
    if (globalVatPolicy) {
      const inheritedSource = `Kế thừa Điều 4 ${globalVatPolicy.sourceSheet} (${globalVatPolicy.sourceCell})`;
      for (const item of items) {
        if (item.vatStatus === 'UNKNOWN') {
          item.vatStatus = globalVatPolicy.status;
          item.vatRatePercent = globalVatPolicy.rate;
          item.vatSource = inheritedSource;
          item.vatCondition = item.vatCondition || 'COMPANY_DEFAULT_SCOPE_UNCONFIRMED';
          item.confidence = 'FROM_FILE';
        }
      }
    }

    return {
      items,
      surcharges: dropChargedFees(surcharges),
      countryZones,
      sheetCatalog,
      sheetDigests,
      zeroItemGrids,
      specialCellMarkers,
      fixedFxHints,
      globalVatPolicy,
      // Các sheet cước ghi khác ngày nhau thì không tự chọn, để người nhập giá quyết
      // Chỉ tự chọn khi mọi sheet giá ghi cùng một ngày; còn lại để người nhập giá chọn (có gợi ý ngày trong tên file)
      effectiveFromHint: rateSheetDates.size === 1 && undatedRateSheets === 0 ? [...rateSheetDates.keys()][0] : undefined,
      effectiveNote: rateSheetDates.size > 0 ? [...rateSheetDates.values()].join(' | ') : otherEffectiveNote,
      unreadCells,
      uncalculatedFormulas,
      hiddenSheets: [...hiddenSheetNames].flatMap((sheetName) => {
        const priceCount = items.filter((i) => i.sheetName === sheetName).length;
        return priceCount > 0 ? [{ sheetName, priceCount }] : [];
      }),
    };
  }

  /**
   * Two-pass Coordinate Extractor: Code reads exact numeric cells using coordinates mapped by AI.
   */
  public extractRateTableByCoordinates(
    grid: Record<number, Record<number, { val: string; ref: string }>>,
    sheetName: string,
    sheetIndex: number,
    mapping: {
      dataStartRow: number;
      dataEndRow: number;
      weightColIndex: number;
      zoneCols: Array<{ colIndex: number; zoneName: string; regionCode?: string; rateUnit?: 'PER_SHIPMENT' | 'PER_KG' }>;
      currency: string;
      serviceName?: string;
    },
    partnerId: string,
    partnerName: string,
  ): ExtractedExcelItem[] {
    const out: ExtractedExcelItem[] = [];
    const carrierCode = detectCarrierCode(`${sheetName} ${mapping.serviceName || ''}`);
    const serviceBase = (mapping.serviceName || sheetName).trim().slice(0, 60);
    const sortedRows = Object.keys(grid)
      .map(Number)
      .filter((r) => r >= mapping.dataStartRow && r <= mapping.dataEndRow)
      .sort((a, b) => a - b);

    for (const rNum of sortedRows) {
      const wCell = grid[rNum]?.[mapping.weightColIndex];
      if (!wCell || !wCell.val.trim()) continue;
      const wParsed = parseWeightToken(wCell.val.trim());
      if (!wParsed) continue;

      for (const zCol of mapping.zoneCols) {
        const rateCell = grid[rNum]?.[zCol.colIndex];
        if (!rateCell || !rateCell.val.trim()) continue;
        let cleanNumStr = rateCell.val.trim();
        while (/(\d)[.,](\d{3})(?!\d)/.test(cleanNumStr)) {
          cleanNumStr = cleanNumStr.replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2');
        }
        const numM = cleanNumStr.match(/(\d+(?:[.,]\d+)?)/);
        if (!numM) continue;
        const baseRate = parseFloat(numM[1].replace(',', '.'));
        if (!Number.isFinite(baseRate) || baseRate <= 0) continue;

        const regionCode = zCol.regionCode || detectRegion(sheetName.toUpperCase(), zCol.zoneName.toUpperCase());
        const unit = zCol.rateUnit || (wParsed.from >= 21 ? 'PER_KG' : 'PER_SHIPMENT');
        const zoneSlug = zCol.zoneName.replace(/[^A-Za-z0-9]/g, '_').toUpperCase().slice(0, 20);
        out.push({
          partnerId,
          partnerName,
          carrierCode,
          serviceCode: `${carrierCode}_${sheetName.replace(/[^A-Za-z0-9]/g, '_').toUpperCase().slice(0, 14)}_${zoneSlug}`,
          serviceName: `${serviceBase} (${zCol.zoneName})`,
          regionCode,
          destZone: zCol.zoneName.slice(0, 40),
          weightFrom: wParsed.from,
          weightTo: wParsed.to,
          minBillableWeight: null,
          rateUnit: unit,
          currency: normalizeCurrencyCode(mapping.currency),
          baseRate,
          fuelStatus: 'UNKNOWN',
          vatStatus: 'UNKNOWN',
          vatRatePercent: null,
          sheetName,
          cellAddress: rateCell.ref,
          sheetIndex,
          rowIndex: rNum,
          colIndex: zCol.colIndex,
          rawValue: rateCell.val.trim(),
          footnote: '[AI Structure Mapper + Code đọc tọa độ]',
        });
      }
    }
    return out;
  }
}

/** Điền PPXD/VAT còn "chưa rõ" theo ghi chú cấp sheet; không đè giá trị đã đọc được ở chính bảng */
function fillSheetTax(items: ExtractedExcelItem[], notes: ReturnType<typeof readSheetNotes>): void {
  for (const item of items) {
    if (item.fuelStatus === 'UNKNOWN' && (notes.sheetHasFuelIncluded || notes.sheetHasFuelExcl)) {
      item.fuelStatus = notes.sheetHasFuelIncluded ? 'INCLUDED' : 'EXCL';
      item.fuelSource = notes.sheetFuelSource;
    }
    if (item.vatStatus === 'UNKNOWN' && notes.sheetVatStatus !== 'UNKNOWN') {
      item.vatStatus = notes.sheetVatStatus;
      item.vatRatePercent = notes.sheetVatStatus === 'INCLUDED' ? 0 : notes.sheetVatRatePercent;
      item.vatCondition = notes.sheetVatCondition;
      item.vatSource = notes.sheetVatSource;
    }
  }
}
