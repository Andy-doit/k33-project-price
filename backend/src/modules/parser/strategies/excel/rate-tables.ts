import { ExtractedSurchargeRule, SpecialCellMarker, ExtractedExcelItem } from './types';
import { detectCurrencyToken, parseWeightToken, parseCellNumericRate, isContactOrBannerNoise, indexToCol, parseCellRateDetailed, detectRegion, isAmbiguousForeignGrouping } from './cells';
import { detectCarrierCode, buildVariantToken } from './money-detect';
import { FuelStatus } from '@domain/models';
import { continueZoneRun, repairRateItems } from './rate-repair';
import { distinguishColumns } from './column-labels';

// Cột phụ phí đứng cạnh bảng cước; "Phí ALLIN" là giá nên không thuộc nhóm này
const FEE_HEADER = /^(?:BẢNG\s+)?PHỤ\s*(?:PHÍ|THU)(?![\p{L}])|^PHÍ\s*(?:VSVX|BIẾN\s*ĐỘNG|\+\+)/iu;
// Tiêu đề mục phụ phí ("* Phụ phí giao hàng…"): bảng ngắn ngay dưới nó là bảng phí, không phải cước
const FEE_SECTION = /^[*+•\s]*PHỤ\s*(?:PHÍ|THU)(?![\p{L}])/iu;

export function extractRateTablesFromSheet(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  mergeGrid: Record<number, Record<number, string>>,
  mergeSpanGrid: Record<number, Record<number, number>>,
  maxColIdx: number,
  sName: string,
  sIdx: number,
  partnerId: string,
  partnerName: string,
  inlineRules: ExtractedSurchargeRule[],
  verticalMergeChildGrid?: Record<number, Record<number, boolean>>,
  diag?: { specialCellMarkers: SpecialCellMarker[]; mergedEmptyCells: string[]; rejectedCells?: string[] },
): ExtractedExcelItem[] {
  // Sheet phí vùng xa (bảng phí, danh sách mã bưu điện, ô tính thử) không phải bảng cước; ô tiền được báo là chưa đọc
  if (/^\s*VÙNG\s*(?:SÂU\s*)?XA/i.test(sName.normalize('NFC'))) return [];

  const results: ExtractedExcelItem[] = [];
  // Tiêu đề dài của cột không có tên ngắn, theo "dòng|cột": chỉ dùng sau các bước sửa (xem renameLongHeaded)
  const longTitles = new Map<string, string>();
  // Ô con của ô đơn giá /kg gộp dọc đã được trải thành khoảng cân: không báo là ô chưa đọc
  const mergedRateChildren = new Set<string>();
  const sortedRows = Object.keys(grid)
    .map(Number)
    .sort((a, b) => a - b);

  interface TableSegment {
    sectionTitle: string;
    headerRowNum: number | null;
    rows: Array<{ rowNum: number; from: number; to: number; unitHint?: 'KG' | 'CBM' }>;
  }

  // Pre-scan sheet-level currency, VAT %, min weight, and fuel flags before row extraction
  const sNameUpper = sName.toUpperCase();
  const { sheetHasFuelIncluded, sheetHasFuelExcl, sheetFuelSource, sheetVatStatus, sheetVatRatePercent, sheetVatCondition, sheetVatSource, sheetVatBelow21, sheetVatAbove21, sheetMinBillableWeight, sheetCurrency, topBannerText } = readSheetNotes(grid, sName);
  const allowSmallRates = sheetCurrency !== 'VND';

  // Find all columns that act as weight columns, splitting stacked vertical sub-tables into independent segments
  const weightColScores: Record<number, { segments: TableSegment[]; hasHeader: boolean }> = {};

  const lookupCols: number[] = [];

  for (let c = 1; c <= maxColIdx; c++) {
    let hasHeader = false;
    const segments: TableSegment[] = [];
    let pendingRows: Array<{ rowNum: number; from: number; to: number; unitHint?: 'KG' | 'CBM' }> = [];
    let currentSectionTitle = '';
    let currentHeaderRowNum: number | null = null;

    const flushSegment = () => {
      if (pendingRows.length > 0) {
        segments.push({
          sectionTitle: currentSectionTitle,
          headerRowNum: currentHeaderRowNum,
          rows: pendingRows,
        });
        pendingRows = [];
      }
    };

    for (const rNum of sortedRows) {
      const rawW = (grid[rNum]?.[c]?.val || '').trim();
      const mergedW = (mergeGrid[rNum]?.[c] || '').trim();
      const cellVal = rawW || mergedW;

      const wParsed = rawW ? parseWeightToken(rawW) : null;
      const isDomesticTruckingSeg = /GIAO\s*NỘI\s*ĐỊA|LOCAL\s*TRUCKING/i.test(currentSectionTitle);
      const allowRowSmallRates =
        allowSmallRates || isDomesticTruckingSeg || (wParsed?.unitHint === 'CBM');

      let hasRateInRow = false;
      for (let rc = c + 1; rc <= Math.min(maxColIdx, c + 15); rc++) {
        const rawRateStr = grid[rNum]?.[rc]?.val || '';
        const parsedRate = parseCellNumericRate(rawRateStr, allowRowSmallRates);
        if (parsedRate !== null) {
          hasRateInRow = true;
          break;
        }
      }

      const normalizedRawW = rawW.replace(/\s+/g, ' ').trim();
      if (
        normalizedRawW &&
        /^(weight|kg|khối lượng|trọng lượng|mức cân|số kg|cân nặng)/i.test(normalizedRawW)
      ) {
        hasHeader = true;
        if (pendingRows.length > 0) {
          flushSegment();
          currentSectionTitle = '';
        }
        currentHeaderRowNum = rNum;
        // Check immediate row above the Weight header for stacked sub-table titles (e.g. SEA US: SEA UST, SEA USK, PHÍ GIAO NỘI ĐỊA US)
        const aboveTitle = ((grid[rNum - 1]?.[c]?.val || mergeGrid[rNum - 1]?.[c] || '') as string)
          .replace(/\s+/g, ' ')
          .trim();
        if (
          aboveTitle &&
          aboveTitle.length <= 55 &&
          !/^(services?|line|weight|kg|country|countries|stt)$/i.test(aboveTitle) &&
          !isContactOrBannerNoise(aboveTitle) &&
          !isTaxNote(aboveTitle)
        ) {
          currentSectionTitle = aboveTitle;
        }
        continue;
      }

      if (
        !hasRateInRow &&
        cellVal &&
        cellVal.length <= 60 &&
        /^(tài liệu|hàng hóa|hàng hoá|document|parcel|\bdoc\b|\bwp\b|non[- ]?doc|chứng từ|sea\s+us[tk]?|phí\s*giao\s*nội\s*địa)/i.test(cellVal)
      ) {
        if (pendingRows.length > 0) {
          flushSegment();
          currentHeaderRowNum = null;
        }
        currentSectionTitle = cellVal.replace(/\s+/g, ' ').trim();
        continue;
      }

      if (!rawW) continue;

      // Dòng đánh số vùng ("Zone Giao Hàng | 1 2 3 4 …") không phải dòng cước
      // Chỉ số nguyên trơn mới có thể là số zone: "21-44" đứng cạnh bảng ghi "Zone 5, 6, 7" vẫn là mức cân
      const isZoneNumberRow =
        !!wParsed &&
        /^\d{1,3}$/.test(rawW) &&
        ([1, 2].every((step) => (grid[rNum]?.[c + step]?.val || '').trim() === String(wParsed.from + step)) ||
          [1, 2].every((step) => (grid[rNum]?.[c - step]?.val || '').trim() === String(wParsed.from - step)) ||
          Array.from({ length: c }, (_, left) => grid[rNum]?.[left]?.val || '').some((v) => /^\s*zone(?![\p{L}])/iu.test(v)));

      if (wParsed && hasRateInRow && !isZoneNumberRow) {
        pendingRows.push({ rowNum: rNum, from: wParsed.from, to: wParsed.to, unitHint: wParsed.unitHint });
      }
    }

    flushSegment();
    if (verticalMergeChildGrid) {
      for (const seg of segments) {
        for (const row of seg.rows) {
          const span = perKgMergeSpan(grid, verticalMergeChildGrid, c, row.rowNum, maxColIdx, allowSmallRates);
          if (!span) continue;
          row.to = span.to;
          span.cells.forEach((addr) => mergedRateChildren.add(addr));
        }
      }
    }
    // Scan un-matched weight rows that only contain MERGED_EMPTY vertical cells (e.g. AIR CAN 5.5-20kg, AIR EU freezing <10kg)
    if (verticalMergeChildGrid && diag) {
      for (const rNum of sortedRows) {
        const rawW = (grid[rNum]?.[c]?.val || '').trim();
        const wP = rawW ? parseWeightToken(rawW) : null;
        if (!wP) continue;
        for (let rc = c + 1; rc <= Math.min(maxColIdx, c + 10); rc++) {
          const cellVal = (grid[rNum]?.[rc]?.val || '').trim();
          if (!cellVal && verticalMergeChildGrid[rNum]?.[rc]) {
            const addr = `${indexToCol(rc)}${rNum}`;
            if (!mergedRateChildren.has(addr) && !diag.mergedEmptyCells.includes(addr)) {
              diag.mergedEmptyCells.push(addr);
              diag.specialCellMarkers.push({
                sheetName: sName,
                cellAddress: addr,
                rowIndex: rNum,
                colIndex: rc,
                destZone: `Col ${indexToCol(rc)}`,
                token: mergeGrid[rNum]?.[rc] ? `MERGED(${mergeGrid[rNum][rc].slice(0, 25)})` : 'MERGED_BLANK',
                kind: 'MERGED_EMPTY',
              });
            }
          }
        }
      }
    }
    // Tighten strictly increasing open-ended brackets ("TỪ 30KG" -> 30..99.99, "TỪ 100KG" -> 100..499.99)
    for (const seg of segments) {
      for (let i = 0; i < seg.rows.length - 1; i++) {
        if (seg.rows[i].to >= 9999 && seg.rows[i + 1].from > seg.rows[i].from) {
          seg.rows[i].to = Math.round((seg.rows[i + 1].from - 0.01) * 100) / 100;
        }
      }
    }
    // Dãy "< 250Kg", "< 500Kg", "< 750Kg"…: mỗi dòng là mốc trên cộng dồn, nên mức sau bắt đầu từ mốc của dòng trước
    // (250..499.99, 500..749.99), không phải mọi mức đều bắt đầu từ 0.1 rồi chồng lên nhau.
    const isUpperBoundLabel = (rowNum: number) => /^(?:<|DƯỚI)/i.test((grid[rowNum]?.[c]?.val || '').replace(/\s+/g, '').toUpperCase());
    for (const seg of segments) {
      const originalTo = seg.rows.map((r) => r.to);
      for (let i = 0; i < seg.rows.length - 1; i++) {
        const [here, next] = [seg.rows[i], seg.rows[i + 1]];
        if (isUpperBoundLabel(here.rowNum) && isUpperBoundLabel(next.rowNum) && originalTo[i + 1] > originalTo[i]) {
          next.from = originalTo[i];
          here.to = Math.round((originalTo[i] - 0.01) * 100) / 100;
          // Dòng cuối của dãy cũng là "dưới mốc", không gồm đúng mốc đó
          next.to = Math.round((originalTo[i + 1] - 0.01) * 100) / 100;
        }
      }
    }
    const totalMatched = segments.reduce((acc, s) => acc + s.rows.length, 0);
    // Cột số vùng của bảng tra mã bưu chính (1..9 lặp hàng nghìn dòng) không phải cột mức cân
    const distinctWeights = new Set(segments.flatMap((s) => s.rows.map((r) => r.from))).size;
    const looksLikeLookup = !hasHeader && totalMatched >= 12 && distinctWeights * 4 < totalMatched;
    const hasAuthenticWeightShape = segments.some((s) =>
      s.rows.some((r) => {
        const rw = (grid[r.rowNum]?.[c]?.val || '').trim();
        return /kg|cbm|[-–+<>]|[.,]/i.test(rw) || r.from < 50;
      }),
    );
    // Cột có tiêu đề "Zone" chứa số vùng của bảng tra, không phải mức cân
    const isZoneColumn =
      !hasHeader &&
      segments.length > 0 &&
      segments.every((seg) => seg.rows.every((r) => /^\d{1,2}$/.test((grid[r.rowNum]?.[c]?.val || '').trim()))) &&
      [1, 2, 3, 4].some((up) => /^zone(?:\s*code)?$/i.test((grid[segments[0].rows[0].rowNum - up]?.[c]?.val || '').trim()));
    // Cột có tiêu đề ghi loại tiền trong ngoặc ("Zone 1 (USD)") mà không nhắc cân/kg là cột giá, không phải cột mức cân
    const isPriceColumn =
      !hasHeader &&
      segments.length > 0 &&
      // Chỉ loại khi bên trái đã có cột cân cho đúng các dòng này
      Object.values(weightColScores).some((other) =>
        other.segments.some((o) => o.rows.some((row) => row.rowNum === segments[0].rows[0].rowNum)),
      ) &&
      [1, 2, 3].some((up) => {
        const above = (grid[segments[0].rows[0].rowNum - up]?.[c]?.val || '').normalize('NFC');
        // Phải là loại tiền trong ngoặc: "CAD-YEN SAO BH" là tên bảng Canada, cột đó đúng là cột cân
        return /\(\s*(?:USD|EUR|GBP|AUD|CAD)\s*\)/i.test(above) && !/kg|cân|weight|lượng/i.test(above);
      });
    if (looksLikeLookup || isZoneColumn) lookupCols.push(c);
    if (!looksLikeLookup && !isZoneColumn && !isPriceColumn && ((totalMatched >= 2 && (hasHeader || hasAuthenticWeightShape)) || (hasHeader && totalMatched >= 1))) {
      weightColScores[c] = { segments, hasHeader };
    }
  }

  const weightCols = Object.keys(weightColScores)
    .map(Number)
    .sort((a, b) => a - b);

  if (weightCols.length === 0) return [];

  const carrierCode = detectCarrierCode(topBannerText);
  const feeFootnoteHint =
    inlineRules.length > 0
      ? ` | Lưu ý ô A${inlineRules[0].sourceRowIndex}: có ${inlineRules.length} phụ phí/quy tắc từ ghi chú`
      : '';

  let recordedDimRuleForSheet = false;

  // Process each weight column & its vertical segments
  for (let wIdx = 0; wIdx < weightCols.length; wIdx++) {
    const wCol = weightCols[wIdx];
    const segments = weightColScores[wCol].segments;

    for (let segIdx = 0; segIdx < segments.length; segIdx++) {
      const seg = segments[segIdx];
      const weightRows = seg.rows;
      if (weightRows.length === 0) continue;

      const prevSegmentEndRow =
        segIdx > 0 ? segments[segIdx - 1].rows[segments[segIdx - 1].rows.length - 1].rowNum : 0;

      const isDomesticTruckingSeg = /GIAO\s*NỘI\s*ĐỊA|LOCAL\s*TRUCKING/i.test(seg.sectionTitle || '');

      // Cột mức cân bên phải chỉ chặn những dòng nó thật sự có bảng: bảng phí nhỏ đặt lệch
      // một cột ở cuối sheet không được làm mất cả bảng cước phía trên.
      const lastDataRow = weightRows[weightRows.length - 1].rowNum;
      const sameRows = (col: number) =>
        weightColScores[col].segments.some(
          (s) => s.rows[0].rowNum <= lastDataRow && s.rows[s.rows.length - 1].rowNum >= weightRows[0].rowNum,
        );
      // Cột tra cứu là ranh giới: số từ đó trở đi không thuộc bảng cước bên trái
      const nextWCol = Math.min(
        weightCols.find((col) => col > wCol && sameRows(col)) ?? maxColIdx + 1,
        ...lookupCols.filter((c) => c > wCol),
      );
      // Khối có nhắc DIM nhưng không nêu hệ số cước thì không mượn hệ số của khối khác
      const dimHeader = { mergeSpanGrid, fromRow: prevSegmentEndRow + 1, toRow: weightRows[0].rowNum - 1 };
      const blockDim = findDimDivisor(grid, wCol, nextWCol, dimHeader);
      // DIM dính liền chữ trong tiêu đề của một cột giá (vd. "Door - DoorDim/5500") chỉ áp cho đúng cột đó, không suy ra cả sheet
      const dimDivisor =
        blockDim.value ?? (blockDim.mentioned ? undefined : findDimDivisor(grid, 1, maxColIdx + 1, dimHeader).value);

      // Determine rate columns between wCol+1 and nextWCol-1 for this segment
      const rateColsSet = new Set<number>();
      const segRowSet = new Set<number>();
      for (const { rowNum, unitHint } of weightRows) {
        segRowSet.add(rowNum);
        for (let rc = wCol + 1; rc < nextWCol; rc++) {
          const rawCell = (grid[rowNum]?.[rc]?.val || '').trim();
          if (rawCell && /^(?:OFF|-+|CHECK\s*CASE(?:\s*BY\s*CASE)?)$/i.test(rawCell)) {
            const kind = /^OFF$/i.test(rawCell) ? 'OFF' : /CHECK/i.test(rawCell) ? 'CHECK_CASE' : 'DASH';
            diag?.specialCellMarkers.push({
              sheetName: sName,
              cellAddress: grid[rowNum][rc]?.ref || `${indexToCol(rc)}${rowNum}`,
              rowIndex: rowNum,
              colIndex: rc,
              destZone: `Col ${indexToCol(rc)}`,
              token: rawCell,
              kind,
            });
          }
          const parsedRate = parseCellNumericRate(
            rawCell,
            allowSmallRates || isDomesticTruckingSeg || unitHint === 'CBM',
          );
          if (parsedRate !== null) {
            rateColsSet.add(rc);
          }
        }
      }

      // Cột danh sách mã bưu điện / ghi chú có lẫn một số tiền (AIR UK E17 "1.200.000/Kiện") không phải cột giá
      for (const rc of Array.from(rateColsSet)) {
        let rates = 0;
        let texts = 0;
        for (const { rowNum, unitHint } of weightRows) {
          const raw = (grid[rowNum]?.[rc]?.val || '').trim();
          if (!raw) continue;
          if (parseCellNumericRate(raw, allowSmallRates || isDomesticTruckingSeg || unitHint === 'CBM') !== null) rates += 1;
          else if (/\p{L}/u.test(raw) && !/^(?:OFF|CHECK|LIÊN\s*HỆ|CONTACT|LH\b|N\/A)/i.test(raw)) texts += 1;
        }
        if (rates <= 2 && texts > rates) {
          rateColsSet.delete(rc);
          for (const { rowNum, unitHint } of weightRows) {
            const cell = grid[rowNum]?.[rc];
            const small = allowSmallRates || isDomesticTruckingSeg || unitHint === 'CBM';
            if (cell && parseCellNumericRate(cell.val.trim(), small) !== null) diag?.rejectedCells?.push(cell.ref);
          }
        }
      }

      const sortedRateCols = Array.from(rateColsSet).sort((a, b) => a - b);
      if (sortedRateCols.length === 0) continue;

      // Cột "No./STT" là số thứ tự (danh sách nước, mặt hàng), không phải cột cân nặng
      const numberedList = [1, 2, 3, 4].some((up) =>
        /^(?:no\.?|stt|#)$/i.test((grid[weightRows[0].rowNum - up]?.[wCol]?.val || '').trim()),
      );
      if (numberedList) {
        for (const { rowNum } of weightRows) {
          for (const rc of sortedRateCols) {
            const cell = grid[rowNum]?.[rc];
            if (cell && parseCellNumericRate(cell.val.trim(), true) !== null) diag?.rejectedCells?.push(cell.ref);
          }
        }
        continue;
      }

      const underFeeHeading =
        weightRows.length <= 12 &&
        sortedRows.some(
          (row) =>
            row < weightRows[0].rowNum &&
            row >= weightRows[0].rowNum - 5 &&
            Object.entries(grid[row]).some(([col, c]) => {
              const text = c.val.normalize('NFC').trim();
              // Chỉ tiêu đề phía trái bảng; "Phụ Phí Giao Hàng" của cột nằm bên phải không tính
              return Number(col) <= wCol + 1 && text.length <= 60 && FEE_SECTION.test(text);
            }),
        );
      if (underFeeHeading) {
        for (const { rowNum } of weightRows) {
          for (const rc of sortedRateCols) {
            const cell = grid[rowNum]?.[rc];
            if (cell && parseCellNumericRate(cell.val.trim(), true) !== null) diag?.rejectedCells?.push(cell.ref);
          }
        }
        continue;
      }
      const feeCols = new Set<number>();

      const firstDataRow = weightRows[0].rowNum;
      const headerFloorRow = Math.max(
        prevSegmentEndRow + 1,
        seg.headerRowNum ? Math.max(1, seg.headerRowNum - 2) : Math.max(1, firstDataRow - 4),
      );

      // Reconstruct clean headers for each column, preserving long inline policy strings for VAT/Fuel detection
      const headers: Record<number, string> = {};
      const colPolicyContext: Record<number, string> = {};
      // "UPS SAVER 1" chỉ ghi ở cột đầu nhưng áp cho các cột bên phải tới nhãn kế tiếp
      const serviceLabels: Record<number, string> = {};
      for (let hr = headerFloorRow; hr < firstDataRow; hr++) {
        let current = '';
        for (let rc = wCol + 1; rc < nextWCol; rc++) {
          const label = (grid[hr]?.[rc]?.val || '').replace(/\s+/g, ' ').trim();
          if (/^(?:UPS|DHL|FEDEX)\s+(?:SAVER|EXP[A-Z]*|WWEF)(?:\s+\d)?$/i.test(label)) current = label;
          if (current) serviceLabels[rc] = current;
        }
      }
      for (const rc of sortedRateCols) {
        const parts: string[] = [];
        const ctxParts: string[] = [];
        // Tiêu đề dài riêng của cột (vd "Nova Scotia (NS), Prince Edward Island (PE), …"): dùng khi cột không còn tên nào khác
        let longOwnHeader = '';
        if (seg.sectionTitle) ctxParts.push(seg.sectionTitle.toUpperCase());
        for (let hr = headerFloorRow; hr < firstDataRow; hr++) {
          const directVal = grid[hr]?.[rc]?.val?.trim();
          const mergedVal = mergeGrid[hr]?.[rc]?.trim();
          const spanCols = mergeSpanGrid[hr]?.[rc] || 1;
          const hVal = (directVal || mergedVal || '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
          const rawMulti = (directVal || mergedVal || '').trim();
          if (!hVal) continue;
          // Số trơn dưới dòng ghi "Zone" là số vùng: ghi đủ "Zone 3" để khớp với danh mục nước.
          // Chữ "Zone" nằm bên phải cột này là của bảng nước → vùng đặt cạnh, không phải nhãn dòng.
          const labelledZone = (row: number) =>
            Object.entries(grid[row] ?? {}).some(([c, cell]) => Number(c) <= rc && ZONE_ROW_LABEL.test(cell.val));
          // Số trên dòng "Phụ phí giao hàng…" là tiền phụ phí của cột, không thuộc tên cột
          if (/^\d+(?:[.,]\d+)?$/.test(hVal) && Object.entries(grid[hr] ?? {}).some(([c, cell]) => Number(c) < rc && /^\s*phụ phí/iu.test(cell.val.normalize('NFC')))) continue;
          if (/^\d{1,2}$/.test(hVal) && [hr, hr - 1].some(labelledZone)) {
            if (!parts.includes(`Zone ${hVal}`)) parts.push(`Zone ${hVal}`);
            continue;
          }
          // Số tiền của dòng phía trên không phải tiêu đề cột; ô đó được báo là chưa đọc nếu không bảng nào lấy
          if (/^\d+(?:[.,]\d+)*$/.test(hVal) && Number(/^\d{1,3}(?:[.,]\d{3})+$/.test(hVal) ? hVal.replace(/[.,]/g, '') : hVal) >= 1000) {
            if (directVal && grid[hr]?.[rc]) diag?.rejectedCells?.push(grid[hr][rc].ref);
            continue;
          }
          const deliveryPartnerM = hVal.match(/\(\s*Delivery\s+By\s+([A-Za-z]+)\s*\)/i);
          if (deliveryPartnerM) {
            ctxParts.push(hVal.toUpperCase());
            const dp = deliveryPartnerM[1].toUpperCase();
            if (!parts.includes(dp)) parts.unshift(dp);
          }
          if (!directVal && spanCols >= 6) continue;
          ctxParts.push(hVal.toUpperCase());
          if (hVal.length >= 45) {
            // Keep concise channel line for multi-line headers like AIR US D4 ("CHANNEL : UST - Ngoài Cali\n7 - 15 Ngày...") & AIR EU J5
            if (/^\s*(?:CHANNEL\s*:|EU\s*ĐÔNG\s*LẠNH|SEA\s*BAO\s*THUẾ|USA?\s*HÀNG|USA?\s*HOÀN|USA?\s*CÂY)/i.test(rawMulti)) {
              const firstLine = (rawMulti.split(/\r?\n/)[0] || '').replace(/\s+/g, ' ').trim().slice(0, 65);
              if (firstLine && !parts.includes(firstLine) && !isContactOrBannerNoise(firstLine)) {
                parts.push(firstLine);
              }
            }
            const ownLine = (rawMulti.split(/\r?\n/)[0] || '').replace(/\s+/g, ' ').trim();
            if (!longOwnHeader && directVal && spanCols <= 1 && ownLine !== seg.sectionTitle && !isContactOrBannerNoise(ownLine)) {
              longOwnHeader = ownLine.length > 80 ? `${ownLine.slice(0, 79).trimEnd()}…` : ownLine;
            }
            continue;
          }
          if (isContactOrBannerNoise(hVal)) continue;
          if (seg.sectionTitle && hVal === seg.sectionTitle) continue;
          if (!parts.includes(hVal)) {
            parts.push(hVal);
          }
        }
        // Tiêu đề thường nằm ở cột cân và tràn sang phải mà không gộp ô
        if (parts.length === 0) {
          const goodsTitle = goodsTitleAbove(grid, headerFloorRow, firstDataRow, Math.max(1, wCol - 2), rc);
          if (goodsTitle) parts.push(goodsTitle);
          else if (longOwnHeader) for (const { rowNum } of weightRows) longTitles.set(`${rowNum}|${rc}`, longOwnHeader);
        }
        if (serviceLabels[rc] && !parts.includes(serviceLabels[rc])) parts.unshift(serviceLabels[rc]);
        if (parts.some((part) => /^Zone \d{1,2}$/.test(part))) {
          for (let i = parts.length - 1; i >= 0; i -= 1) if (/^zones?(?:\s*giao\s*hàng)?$/i.test(parts[i])) parts.splice(i, 1);
        }
        if (parts.some((part) => FEE_HEADER.test(part.normalize('NFC')))) feeCols.add(rc);
        headers[rc] = parts.length > 0 ? parts.join(' · ') : `Cột ${indexToCol(rc)}`;
        colPolicyContext[rc] = ctxParts.join(' ');
      }

      // Also check non-numeric header/rate columns (e.g. UPS C7 "OFF", G4 "Phí Trucking Check Case") for special tokens
      for (let rc = wCol + 1; rc < nextWCol; rc++) {
        if (rateColsSet.has(rc)) continue;
        for (const { rowNum } of weightRows) {
          const rawCell = (grid[rowNum]?.[rc]?.val || '').trim();
          if (rawCell && /^(?:OFF|CHECK\s*CASE(?:\s*BY\s*CASE)?)$/i.test(rawCell)) {
            const hdr = (grid[rowNum - 1]?.[rc]?.val || grid[firstDataRow - 1]?.[rc]?.val || mergeGrid[firstDataRow - 2]?.[rc] || `Cột ${indexToCol(rc)}`)
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 50);
            const kind = /^OFF$/i.test(rawCell) ? 'OFF' : 'CHECK_CASE';
            diag?.specialCellMarkers.push({
              sheetName: sName,
              cellAddress: grid[rowNum][rc]?.ref || `${indexToCol(rc)}${rowNum}`,
              rowIndex: rowNum,
              colIndex: rc,
              destZone: hdr,
              token: rawCell,
              kind,
            });
          }
        }
      }

      const variantToken = seg.sectionTitle ? buildVariantToken(seg.sectionTitle) : '';
      const cleanSheetSlug = sName.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');

      // Cột phụ phí không thành giá cước; các ô tiền của nó được báo là chưa đọc
      for (const rc of feeCols) {
        for (const { rowNum } of weightRows) {
          const cell = grid[rowNum]?.[rc];
          if (cell && parseCellNumericRate(cell.val.trim(), true) !== null) diag?.rejectedCells?.push(cell.ref);
        }
      }

      // Tiêu đề chung của cả bảng (tên bảng, tuyến) lặp ở mọi cột nên không giúp phân biệt cột
      const priceCols = sortedRateCols.filter((col) => !feeCols.has(col));
      const sharedHeaderParts = new Set(
        priceCols.length < 2
          ? []
          : (headers[priceCols[0]] || '')
              .split(' · ')
              .filter((part) => priceCols.every((col) => (headers[col] || '').split(' · ').includes(part))),
      );

      // Extract items
      for (const { rowNum, from, to, unitHint } of weightRows) {
        for (const rc of priceCols) {
          const hText = headers[rc] || '';
          const hUpper = hText.toUpperCase();
          const colCtx = colPolicyContext[rc] || hUpper;

          // Skip DIM oversize penalty tables inside freight extraction (e.g. YẾN BẢO HIỂM M3/N3 "Phụ Thu Nếu Vượt Quá Dim Quy Định / Bill")
          if (/PHỤ\s*THU.*VƯỢT\s*QUÁ\s*DIM|VƯỢT\s*QUÁ\s*DIM/i.test(`${hUpper} ${colCtx}`)) {
            if (!recordedDimRuleForSheet) {
              recordedDimRuleForSheet = true;
              inlineRules.push({
                partnerId,
                ruleCategory: 'CONDITION_NOTE',
                chargeScope: 'SHIPMENT_CONDITIONAL',
                targetRegion: 'MULTI_ZONE',
                commodityCode: `DIM_OVERSIZE_${cleanSheetSlug.slice(0, 12)}`,
                commodityNameVi: 'Phụ thu vượt quá kích thước/DIM quy định (/Bill)',
                surchargeAmount: 0,
                surchargeUnit: 'PER_SHIPMENT',
                currency: 'VND',
                sourceSheetName: sName,
                sourceRowIndex: rowNum,
                notes: `Ô ${indexToCol(rc)}${firstDataRow - 1} (${sName}): Phụ thu riêng theo bảng giới hạn kích thước /6000 (không gộp vào giá cước kg)`,
              });
            }
            continue;
          }

          const rateCell = grid[rowNum]?.[rc];
          const colLetter = indexToCol(rc);
          if (!rateCell || !rateCell.val.trim()) {
            // Record MERGED_EMPTY without interpolating (e.g. AIR CAN 5.5-20kg, AIR EU freezing <10kg)
            if (verticalMergeChildGrid?.[rowNum]?.[rc] && !mergedRateChildren.has(`${colLetter}${rowNum}`)) {
              const addr = `${colLetter}${rowNum}`;
              diag?.mergedEmptyCells.push(addr);
              diag?.specialCellMarkers.push({
                sheetName: sName,
                cellAddress: addr,
                rowIndex: rowNum,
                colIndex: rc,
                destZone: hText.slice(0, 50) || `Zone ${colLetter}`,
                token: mergeGrid[rowNum]?.[rc] ? `MERGED(${mergeGrid[rowNum][rc].slice(0, 25)})` : 'MERGED_BLANK',
                kind: 'MERGED_EMPTY',
              });
            }
            continue;
          }

          const cellCurrency = rateCell.val.match(/^\s*\d[\d.,]*\s*(AUD|CAD|USD|EUR|GBP|NZD|SGD)(?![A-Z])/i)?.[1];
          let colCurrency =
            cellCurrency?.toUpperCase() ||
            detectCurrencyToken(colCtx) ||
            detectCurrencyToken(hUpper) ||
            detectCurrencyToken(rateCell.val.toUpperCase()) ||
            sheetCurrency;
          // Trap guard: domestic US trucking rates ("260..4090") without currency symbol must NOT fake VND!
          if (isDomesticTruckingSeg && colCurrency === 'VND' && !/VNĐ|VND|Đ\b/i.test(`${colCtx} ${rateCell.val}`)) {
            colCurrency = 'UNKNOWN';
          }

          const detailedRate = parseCellRateDetailed(
            rateCell.val,
            colCurrency !== 'VND' || isDomesticTruckingSeg || unitHint === 'CBM',
          );
          if (detailedRate === null) continue;
          // "Hàng trái cây | 187.000 VND/kg": giá thuộc tên đứng ngay bên trái, không theo cột cân của bảng khác
          if (ownedByRowLabel(grid[rowNum], wCol, rc)) {
            diag?.rejectedCells?.push(rateCell.ref);
            continue;
          }
          const rateNum = detailedRate.value;
          // "CAD-YEN SAO BH" là tên nước, không phải tiền: ngoại tệ không ghi trong ô mà giá cỡ tiền Việt
          // thì chỉ có thể là đồng Việt Nam (giá ngoại tệ mạnh thật chỉ vài chục đến vài trăm)
          const vndScale = /^(?:USD|EUR|GBP|AUD|CAD|NZD|SGD|CHF)$/.test(colCurrency) ? 10000 : 100000;
          if (colCurrency !== 'VND' && colCurrency !== 'UNKNOWN' && !cellCurrency && rateNum >= vndScale) {
            colCurrency = 'VND';
          }
          // "4.125" ở cột ngoại tệ: 4,125 hay 4125 đều có thể — không đoán, để thành ô chưa đọc
          if (colCurrency !== 'VND' && colCurrency !== 'UNKNOWN' && isAmbiguousForeignGrouping(rateCell.val)) {
            diag?.rejectedCells?.push(rateCell.ref);
            continue;
          }

          if (detailedRate.explicitPerKg) {
            diag?.specialCellMarkers.push({
              sheetName: sName,
              cellAddress: rateCell.ref,
              rowIndex: rowNum,
              colIndex: rc,
              destZone: hText.slice(0, 50) || `Zone ${colLetter}`,
              token: rateCell.val.replace(/\s+/g, ' ').trim().slice(0, 30),
              kind: 'TEXT_RATE',
            });
          }

          const colMinMatch = hText.match(/\bMIN\s*(\d+(?:[.,]\d+)?)\s*KG\b/i);
          const colMinWeight = colMinMatch
            ? parseFloat(colMinMatch[1].replace(',', '.'))
            : sheetMinBillableWeight;

          const regCode = detectRegion(sNameUpper, `${hUpper} ${colCtx}`);

          const colFuelIncl = /(?:ĐÃ\s*(?:BAO\s*)?GỒM|INCL(?:UDED)?)\s*(?:PHỤ\s*PHÍ\s*XĂNG\s*DẦU|PPXD|FUEL)/i.test(colCtx);
          const colFuelExcl =
            colCtx.includes('CHƯA BAO GỒM PPXD') ||
            colCtx.includes('CHƯA PPXD') ||
            /\bEXCL\.?\s*(?:FUEL|PPXD)\b/i.test(colCtx);

          const isFuelIncluded = sheetHasFuelIncluded || colFuelIncl;
          const isFuelExcl = sheetHasFuelExcl || colFuelExcl;

          const fuelStatus: FuelStatus = isFuelIncluded
            ? 'INCLUDED'
            : isFuelExcl
              ? 'EXCL'
              : 'UNKNOWN';

          const fuelSource = colFuelIncl || colFuelExcl ? `Header cột ${colLetter} · Sheet ${sName}` : sheetFuelSource;

          // Resolve VAT by (1) column/section explicit override, (2) weight bracket, (3) sheet default
          let itemVatStatus: 'INCLUDED' | 'EXCL' | 'UNKNOWN' = sheetVatStatus;
          let itemVatRate: number | null = sheetVatRatePercent;
          let itemVatCondition: string | null = sheetVatCondition;
          let itemVatSource: string | null = sheetVatSource;
          if (/CHƯA\s*(?:(?:BAO\s*)?GỒM\s*)?(?:THUẾ\s*GTGT|\bVAT\b)|\bNO\s+VAT\b|EXCL\.?\s*VAT/i.test(colCtx)) {
            itemVatStatus = 'EXCL';
            const colVatPct = colCtx.match(/(?:VAT|THUẾ\s*GTGT)\s*(\d+(?:[.,]\d+)?)\s*%/i);
            if (colVatPct) itemVatRate = parseFloat(colVatPct[1].replace(',', '.'));
            itemVatSource = `Header cột ${colLetter} · Sheet ${sName}`;
          } else if (!colCtx.includes('CHƯA') && /(?:ĐÃ\s*(?:BAO\s*)?GỒM|ĐÃ\s*CÓ).*?(?:\bVAT\b|\bTHUẾ\s*GTGT\b)/i.test(colCtx)) {
            itemVatStatus = 'INCLUDED';
            itemVatRate = 0;
            itemVatSource = `Header cột ${colLetter} · Sheet ${sName}`;
          } else if (to <= 20 && sheetVatBelow21) {
            itemVatStatus = sheetVatBelow21.status;
            itemVatRate = sheetVatBelow21.rate;
            itemVatSource = sheetVatBelow21.source;
          } else if (from >= 21 && sheetVatAbove21) {
            itemVatStatus = sheetVatAbove21.status;
            itemVatRate = sheetVatAbove21.rate;
            itemVatSource = sheetVatAbove21.source;
          }

          const svcSuffix = hText ? fitHeader(hText, sharedHeaderParts, 35) : colLetter;
          const isCbmUnit = unitHint === 'CBM' || /\/\s*CBM\b/i.test(rateCell.val);
          const isPerKg =
            !isCbmUnit &&
            !detailedRate.explicitFlat &&
            !(isDomesticTruckingSeg && !detailedRate.explicitPerKg) &&
            (from !== to ||
              hUpper.includes('/KG') ||
              hUpper.includes('PER KG') ||
              hUpper.includes('ĐƠN GIÁ/KG') ||
              colCurrency !== 'VND' ||
              detailedRate.explicitPerKg);
          const rateUnit = isCbmUnit ? 'PER_CBM' : isPerKg ? 'PER_KG' : 'PER_SHIPMENT';

          const regShort = regCode === 'MULTI_ZONE' ? 'MZ' : regCode;
          const serviceCode = variantToken
            ? `${partnerId}_${regShort}_${cleanSheetSlug.slice(0, 12)}_${variantToken}_${colLetter}`.substring(0, 36)
            : `${partnerId}_${regCode}_${sName.replace(/[^A-Za-z0-9_]/g, '_')}_${colLetter}`.substring(0, 36);

          const serviceName = seg.sectionTitle
            ? `${partnerName} · ${sName} · ${seg.sectionTitle} (${svcSuffix})`
            : `${partnerName} · ${sName} (${svcSuffix})`;

          results.push({
            partnerId,
            partnerName,
            carrierCode,
            serviceCode,
            serviceName,
            regionCode: regCode,
            destZone:
              (isDomesticTruckingSeg
                ? `${seg.sectionTitle} · ${hText}`.substring(0, 65)
                : fitHeader(hText, sharedHeaderParts, 65)) || `Zone ${colLetter}`,
            weightFrom: from,
            weightTo: to,
            minBillableWeight: colMinWeight ?? null,
            dimDivisor: blockDim.columnOnly.get(rc) ?? dimDivisor,
            rateUnit,
            currency: colCurrency,
            baseRate: colCurrency === 'VND' ? Math.round(rateNum) : Math.round(rateNum * 100) / 100,
            fuelStatus,
            vatStatus: itemVatStatus,
            vatRatePercent: itemVatRate,
            vatCondition: itemVatCondition,
            fuelSource,
            vatSource: itemVatSource,
            confidence: 'FROM_FILE',
            sectionChannel: seg.sectionTitle || null,
            cellAddress: rateCell.ref,
            sheetName: sName,
            sheetIndex: sIdx,
            rowIndex: rowNum,
            colIndex: rc,
            rawValue: rateCell.val,
            footnote: `Ô ${rateCell.ref} · Sheet ${sName}${feeFootnoteHint}`,
          });
        }
      }
    }
  }

  results.push(...extractHeavyLotColumns(grid, results));
  applyPerKgHeading(grid, results);
  const repaired = repairRateItems(grid, results);
  diag?.rejectedCells?.push(...repaired.rejected);
  continueZoneRun(repaired.items);
  renameLongHeaded(repaired.items, longTitles);
  distinguishColumns(grid, mergeGrid, repaired.items);
  // Sheet có cả cột UPS lẫn DHL: hãng của cột lấy theo tên cột, không lấy theo tiêu đề chung của sheet
  for (const item of repaired.items) item.carrierCode = columnCarrier(item.destZone) ?? item.carrierCode;
  return repaired.items;
}

/**
 * Cột chỉ có tiêu đề dài (vd "Nova Scotia (NS), Prince Edward Island (PE), …") mang tên "Cột X" qua các bước sửa,
 * vì các bước đó dựa vào cột không tên để nhận ra phụ phí đặt cạnh hay phần nối tiếp. Cột còn là dòng giá mà
 * vẫn chưa có tên thì lấy tiêu đề dài làm tên. Tiêu đề nói về phí thì giữ "Cột X": không gọi một khoản phí là tuyến.
 */
function renameLongHeaded(items: ExtractedExcelItem[], titles: Map<string, string>): void {
  for (const item of items) {
    const letter = /^Cột ([A-Z]+)$/.exec(item.destZone)?.[1];
    const title = letter ? titles.get(`${item.rowIndex}|${item.colIndex}`) : undefined;
    if (!title || /^(?:PHỤ\s*)?(?:PHÍ|THU)(?![\p{L}])/iu.test(title.normalize('NFC'))) continue;
    item.destZone = title;
    item.serviceName = item.serviceName.replace(`(Cột ${letter})`, `(${title.slice(0, 40).trimEnd()})`);
  }
}

const ZONE_ROW_LABEL = /^\s*(?:zones?|vùng)(?![\p{L}])/iu;

/** Hãng phát chặng cuối không thuộc UPS/DHL/FEDEX: để nguyên hãng của sheet là khách thấy sai hãng. */
const LOCAL_COURIER = /(?<![A-Za-z])(?:ARAMEX|AUS ?POST|PUROLATOR|EVRI|USPS)(?![A-Za-z])/i;

/** "KSN-SEA-EU-UPS" → UPS. Tên nhắc nhiều hãng hoặc không nhắc hãng nào thì giữ nguyên. */
function columnCarrier(name: string): 'UPS' | 'DHL' | 'FEDEX' | 'SPECIAL_LINE' | undefined {
  const found = (['UPS', 'DHL', 'FEDEX'] as const).filter((c) => new RegExp(`(?<![A-Za-z])${c}(?![A-Za-z])`, 'i').test(name));
  if (found.length === 1) return found[0];
  return found.length === 0 && LOCAL_COURIER.test(name) ? 'SPECIAL_LINE' : undefined;
}

/** "GIÁ HÀNG CÂY XANH HCM – AUPOST … (…)" → "GIÁ HÀNG CÂY XANH HCM". */
function goodsTitleAbove(grid: Record<number, Record<number, { val: string }>>, fromRow: number, toRow: number, fromCol: number, toCol: number): string {
  for (let row = toRow - 1; row >= fromRow; row -= 1) {
    for (let col = toCol; col >= fromCol; col -= 1) {
      const text = (grid[row]?.[col]?.val || '').normalize('NFC').replace(/\s+/g, ' ').trim();
      if (/^GIÁ\s+HÀNG(?![\p{L}])/iu.test(text)) return text.split(/\s[–-]\s|\(/)[0].trim().slice(0, 45);
    }
  }
  return '';
}

/** Ô chữ ngay bên trái (không phải số, không phải "CHECK/Liên hệ") là tên của riêng ô giá đó. */
function ownedByRowLabel(row: Record<number, { val: string }> | undefined, wCol: number, col: number): boolean {
  // Chỉ ô sát bên trái: "TẠM NGƯNG…" cách vài cột là ghi chú của cột khác
  if (col - 1 <= wCol) return false;
  const text = (row?.[col - 1]?.val || '').normalize('NFC').trim();
  if (!text || parseCellNumericRate(text, true) !== null) return false;
  return (text.match(/\p{L}/gu)?.length ?? 0) >= 5 && !/^\W*(?:check|liên\s*hệ|contact|không|free|miễn|báo\s*giá|vui\s*lòng|tạm)/iu.test(text);
}

/**
 * Cắt tên cột cho vừa `max` ký tự: bỏ tiêu đề chung trước để phần riêng của cột
 * (vd. "AUCKLAND" / "PHẦN CÒN LẠI") không bị cắt mất, khiến hai cột mang cùng một tên.
 */
function fitHeader(header: string, shared: Set<string>, max: number): string {
  const parts = header.split(' · ');
  while (parts.join(' · ').length > max) {
    const idx = parts.findIndex((part) => shared.has(part));
    if (idx < 0 || parts.length === 1) break;
    parts.splice(idx, 1);
  }
  return parts.join(' · ').substring(0, max);
}

/**
 * "Từ 21 Kgs trở lên, giá áp dụng trên Kg" rồi dòng "+21": Excel lưu ô đó là số 21,
 * nên dòng ngay dưới tiêu đề phải được hiểu là giá mỗi kg từ 21kg, không phải giá cả kiện 21kg.
 */
export function applyPerKgHeading(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  items: ExtractedExcelItem[],
): void {
  for (const [row, cells] of Object.entries(grid)) {
    for (const [col, cell] of Object.entries(cells)) {
      // Tiêu đề cột "CƯỚC 1KG": dòng ngay dưới là giá mỗi kg từ mức đó, không phải giá trọn lô
      if (/^(?:cước|giá)\s*1\s*kg$/iu.test((cell.val || '').normalize('NFC').trim())) {
        for (const item of items) {
          if (item.rowIndex !== Number(row) + 1 || item.colIndex !== Number(col) || item.weightFrom !== item.weightTo) continue;
          item.rateUnit = 'PER_KG';
          item.weightTo = 99999;
        }
        continue;
      }
      const heading = (cell.val || '').normalize('NFC').match(/(\d+)\s*kgs?\s*trở\s*lên.*(?:trên|\/)\s*kg/i);
      if (!heading) continue;
      const from = Number(heading[1]);
      for (const item of items) {
        if (item.rowIndex !== Number(row) + 1 || item.weightFrom !== from || item.weightTo !== from) continue;
        item.rateUnit = 'PER_KG';
        item.weightTo = 99999;
      }
    }
  }
}

/**
 * Hệ số cước "DIM CHIA 5000" / "Dim 5,500" / "Cước Dim/6000" trong một khối cột; nhiều giá trị khác nhau thì không chọn.
 * "GW hoặc Dim/5000 > 30kg" là điều kiện của phụ phí quá khổ, không phải hệ số cước.
 */
export function findDimDivisor(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  fromCol: number,
  toCol: number,
  /** Vùng tiêu đề của khối (các dòng trên mốc cân đầu tiên) để nhận DIM ghi riêng trong tiêu đề một cột */
  header?: { mergeSpanGrid: Record<number, Record<number, number>>; fromRow: number; toRow: number },
): { value?: number; mentioned: boolean; columnOnly: Map<number, number> } {
  const found = new Set<number>();
  const columnSets = new Map<number, Set<number>>();
  // Câu ghi rõ "Cước Dim" thắng các hệ số của quy cách đóng gói ghi ở cuối sheet
  const freight = new Set<number>();
  let mentioned = false;
  // Công thức viết bằng chữ: "(dài x rộng x cao / 6000)". Chỉ dùng khi không có câu "DIM …".
  const formula = new Set<number>();
  for (const [rowKey, row] of Object.entries(grid)) {
    for (const [col, cell] of Object.entries(row)) {
      if (Number(col) < fromCol || Number(col) >= toCol) continue;
      const text = (cell.val || '').normalize('NFC');
      const rowNum = Number(rowKey);
      const singleColumnHeader =
        !!header && rowNum >= header.fromRow && rowNum <= header.toRow && (header.mergeSpanGrid[rowNum]?.[Number(col)] ?? 1) <= 1;
      // Câu giới hạn kiện hay điều kiện quá khổ cũng có công thức, nhưng không phải hệ số cước
      if (!/tối\s*đa|quá\s*khổ|OML|không\s*nhận|kgs?\s*\/\s*kiện/i.test(text)) {
        const side = '\\s*(?:\\(\\s*cm\\s*\\))?\\s*[x*×]\\s*';
        const pattern = new RegExp(`(?<!\\p{L})(?:dài|D)${side}(?:rộng|R)${side}(?:cao|C)(?:\\s*\\(\\s*cm\\s*\\))?\\s*\\)?\\s*\\/\\s*([3-9]\\d00)(?!\\d)`, 'giu');
        for (const m of text.matchAll(pattern)) formula.add(Number(m[1]));
      }
      for (const m of text.matchAll(/DIM\s*(?:CHIA\s*)?[:=\/]?\s*([3-9][.,]?\d00)(?!\d)/gi)) {
        const before = text.slice(0, m.index);
        const after = text.slice((m.index ?? 0) + m[0].length);
        // "DoorDim/5500": DIM dính liền chữ trước = ghi trong tiêu đề riêng của cột đó, không phải câu chung của khối
        // Tiêu đề nhiều dòng của đúng một cột ("USA Cây Kiểng\nDoor - Door\nDim/5500") cũng vậy;
        // tiêu đề gộp ngang nhiều cột và dòng ghi chú dưới bảng là câu chung của khối
        const ownLine = singleColumnHeader && /\n[ \t]*$/.test(before) && /\p{L}/u.test(before) && !/(?:ghi\s*chú|lưu\s*ý|note)\s*:?\s*\n[ \t]*$/i.test(before);
        const glued = /\p{L}$/u.test(before) || ownLine;
        if (!glued) mentioned = true;
        if (/hoặc\s*$/i.test(before) || /^\s*>/.test(after)) continue;
        const divisor = Number(m[1].replace(/[.,]/g, ''));
        if (glued) {
          const set = columnSets.get(Number(col)) ?? new Set<number>();
          set.add(divisor);
          columnSets.set(Number(col), set);
          continue;
        }
        found.add(divisor);
        if (/cước\s*$/i.test(before)) freight.add(divisor);
      }
    }
  }
  const pool = freight.size > 0 ? freight : found;
  const columnOnly = new Map<number, number>();
  columnSets.forEach((set, c) => {
    if (set.size === 1) columnOnly.set(c, Array.from(set)[0]);
  });
  const chosen = pool.size > 0 ? pool : formula;
  return { value: chosen.size === 1 ? [...chosen][0] : undefined, mentioned: mentioned || formula.size > 0, columnOnly };
}

/**
 * Cột có tiêu đề "LÔ HÀNG >71KG+" dùng chung mức cân của bảng bên trái.
 * Chỉ lấy các mức đúng ngưỡng ghi trong tiêu đề; ô ở mức thấp hơn để đối soát báo "chưa đọc".
 */
export function extractHeavyLotColumns(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  items: ExtractedExcelItem[],
): ExtractedExcelItem[] {
  const out: ExtractedExcelItem[] = [];
  const usedCols = new Set(items.map((i) => i.colIndex));
  const rowNums = Object.keys(grid).map(Number).sort((a, b) => a - b);
  for (const headerRow of rowNums) {
    for (const [colKey, cell] of Object.entries(grid[headerRow])) {
      const col = Number(colKey);
      const header = (cell.val || '').replace(/\s+/g, ' ').trim();
      const threshold = header.match(/LÔ\s*HÀNG\s*>\s*(\d+)\s*KG/i);
      if (!threshold || header.length > 70 || usedCols.has(col)) continue;
      const minKg = Number(threshold[1]);
      const label = (grid[headerRow - 1]?.[col]?.val || '').replace(/\s+/g, ' ').trim();
      for (const template of items) {
        if (template.weightFrom < minKg || out.some((o) => o.colIndex === col && o.rowIndex === template.rowIndex)) continue;
        const rateCell = grid[template.rowIndex]?.[col];
        const rate = parseCellNumericRate(rateCell?.val || '', false);
        if (!rateCell || rate === null) continue;
        if ((template.currency || 'VND') !== 'VND' && isAmbiguousForeignGrouping(rateCell.val)) continue;
        const name = [label, header].filter(Boolean).join(' · ');
        const letter = indexToCol(col);
        out.push({
          ...template,
          serviceCode: `${template.partnerId}_MZ_LOTLON_${template.sheetIndex}_${letter}`,
          serviceName: `${template.partnerName} · ${template.sheetName} (${name})`.slice(0, 120),
          regionCode: 'MULTI_ZONE',
          destZone: name.slice(0, 65),
          minBillableWeight: minKg,
          rateUnit: 'PER_KG',
          // Cột tiền ngoại tệ giữ 2 số lẻ như các bảng giá khác
          baseRate: (template.currency || 'VND') === 'VND' ? Math.round(rate) : Math.round(rate * 100) / 100,
          cellAddress: rateCell.ref,
          colIndex: col,
          rawValue: rateCell.val,
          footnote: `Ô ${rateCell.ref} · Sheet ${template.sheetName} · chỉ áp cho lô từ ${minKg}kg`,
        });
      }
    }
  }
  return out;
}

/**
 * Ô đơn giá /kg gộp dọc qua các dòng mức cân liên tiếp ("5,5 … 10kg" cạnh ô gộp "370.000/Kg"):
 * cả khoảng dùng chung đơn giá đó, cước = đơn giá × số ký (đại lý trình bày gộp cho gọn).
 * Chỉ trải khi mọi ô giá của dòng đều là ô /kg gộp xuống đúng cùng số dòng và mỗi dòng con có mức cân;
 * ô gộp ghi tổng tiền, hoặc các cột gộp lệch nhau, vẫn để người duyệt xem (không đoán).
 */
function perKgMergeSpan(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  childGrid: Record<number, Record<number, boolean>>,
  weightCol: number,
  rowNum: number,
  maxColIdx: number,
  allowSmallRates: boolean,
): { to: number; cells: string[] } | null {
  const rateCols: number[] = [];
  for (let rc = weightCol + 1; rc <= Math.min(maxColIdx, weightCol + 15); rc++) {
    const val = grid[rowNum]?.[rc]?.val || '';
    if (parseCellNumericRate(val, allowSmallRates) === null) continue;
    if (!/\/\s*kg(?![\p{L}])/iu.test(val)) return null;
    rateCols.push(rc);
  }
  if (rateCols.length === 0) return null;
  let last = rowNum;
  while (rateCols.every((rc) => childGrid[last + 1]?.[rc] && !(grid[last + 1]?.[rc]?.val || '').trim())) {
    if (!parseWeightToken((grid[last + 1]?.[weightCol]?.val || '').trim())) return null;
    last += 1;
  }
  if (last === rowNum) return null;
  // Cột nào gộp dài hơn các cột khác thì không trải được cho cả dòng
  if (rateCols.some((rc) => childGrid[last + 1]?.[rc] && !(grid[last + 1]?.[rc]?.val || '').trim())) return null;
  const end = parseWeightToken((grid[last]?.[weightCol]?.val || '').trim());
  if (!end) return null;
  const cells: string[] = [];
  for (let r = rowNum + 1; r <= last; r++) for (const rc of rateCols) cells.push(`${indexToCol(rc)}${r}`);
  return { to: end.to, cells };
}

/** Dòng chỉ nói giá đã/chưa gồm VAT, PPXD (vd "Giá đã bao gồm VAT và phụ phí xăng dầu") là ghi chú, không phải tên dịch vụ */
function isTaxNote(line: string): boolean {
  return /^(?:giá\s+)?(?:(?:cước|trên)\s+)?(?:đã|chưa)\s+(?:bao\s+)?gồm(?![\p{L}])/iu.test(line.normalize('NFC').trim());
}

/**
 * Đọc ghi chú cấp sheet trước khi đọc bảng: tiền tệ, cân tối thiểu, PPXD và VAT của cả bảng giá.
 * Dùng chung cho mọi kiểu bảng trong sheet (bảng cột cân, bảng mức cân ngang, bảng bậc thang).
 */
export function readSheetNotes(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  sName: string,
) {
  const sortedRows = Object.keys(grid)
    .map(Number)
    .sort((a, b) => a - b);
  const sNameUpper = sName.toUpperCase();
  let sheetHasFuelIncluded = false;
  let sheetHasFuelExcl = false;
  // PPXD ghi riêng cho hàng nhẹ (đến 20 kg) và hàng nặng (từ 21 kg): chỉ áp cho cả sheet khi hai khoảng giống nhau
  const fuelByBand: { below?: 'INCLUDED' | 'EXCL'; above?: 'INCLUDED' | 'EXCL'; source?: string } = {};
  let sheetFuelSource: string | null = null;
  let sheetVatStatus: 'INCLUDED' | 'EXCL' | 'UNKNOWN' = 'UNKNOWN';
  let sheetVatRatePercent: number | null = null;
  let sheetVatCondition: string | null = null;
  let sheetVatSource: string | null = null;
  // source: ô ghi câu VAT của khoảng cân đó, để dòng giá dẫn đúng chứng cứ
  let sheetVatBelow21: { status: 'INCLUDED' | 'EXCL'; rate: number | null; source: string } | null = null;
  let sheetVatAbove21: { status: 'INCLUDED' | 'EXCL'; rate: number | null; source: string } | null = null;
  let sheetMinBillableWeight: number | null = null;
  let sheetCurrency = detectCurrencyToken(sNameUpper) || 'VND';
  let topBannerText = sName;

  for (const rNum of sortedRows) {
    for (const c in grid[rNum]) {
      // Chữ có dấu rời ("a" + dấu ngã riêng) nhìn giống hệt chữ liền nhưng không khớp mẫu: chuẩn hoá trước khi đọc ghi chú
      const rawTxt = (grid[rNum][c]?.val || '').trim().normalize('NFC');
      const cellRef = grid[rNum][c]?.ref || `R${rNum}C${c}`;
      const txt = rawTxt.toUpperCase();
      if (rNum <= 10 && txt) {
        topBannerText += ` ${txt}`;
        const detectedCur = detectCurrencyToken(txt);
        if (detectedCur && detectedCur !== 'VND') {
          sheetCurrency = detectedCur;
        }
      }
      const minWMatch = rawTxt.match(
        /\b(?:MIN|TỐI\s*THIỂU)\s*(\d+(?:[.,]\d+)?)\s*KG\b/i,
      );
      // Ô nhãn mốc cân ("100-299Kg\nMin 100kg ...") là ghi chú riêng của mốc đó, không phải tối thiểu cả sheet
      const isBandLabel = minWMatch !== null && /\d+(?:[.,]\d+)?\s*(?:-|–|~)\s*\d+(?:[.,]\d+)?\s*KG/i.test(rawTxt.slice(0, minWMatch.index));
      if (minWMatch && rNum <= 15 && !isBandLabel) {
        const parsedMin = parseFloat(minWMatch[1].replace(',', '.'));
        if (parsedMin > 0 && parsedMin <= 10000) {
          sheetMinBillableWeight = parsedMin;
        }
      }
      // Inspect clause by clause (avoid splitting inside decimal weights like "0.5 kg", split ", CHƯA BAO GỒM..." like MKLOG AIR ÚC N38)
      const clauses = txt
        .split(/(?<!\d)\.(?!\d)|[\n;]+|(?=\bGIÁ\s+CHƯA\b)|,\s*(?=CHƯA\b|ĐÃ(?=\s))|\s+[-–]\s+(?=CHƯA\b|ĐÃ(?=\s))|(?<=(?:PPXD|XĂNG\s*DẦU|\bFSC|\bVAT|GTGT|CAO\s*ĐIỂM)\s*(?:VÀ\s+)?)(?=CHƯA\s*(?:BAO\s*)?GỒM\b)/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const cl of clauses) {
        // Câu nói về một khoản phí riêng ("Phí biến động chưa bao gồm PPXD và VAT", "Áp dụng phí Hải quan… (chưa bao gồm VAT)")
        // là VAT/PPXD của khoản phí đó, không phải của cả bảng giá; câu về chính phụ phí xăng dầu thì vẫn đọc
        const lead = cl.replace(/^[-–•*+\s]+/, '');
        if (
          /^(?:ÁP\s*DỤNG\s+)?(?:PHỤ\s*)?PHÍ(?![\p{L}])/u.test(lead) &&
          !/^(?:ÁP\s*DỤNG\s+)?(?:PHỤ\s*)?PHÍ\s*(?:XĂNG|NHIÊN\s*LIỆU|FUEL)/u.test(lead) &&
          !/BẢNG\s*GIÁ|GIÁ\s*CƯỚC|(?<![\p{L}])CƯỚC(?![\p{L}])/u.test(cl)
        ) {
          continue;
        }
        const isBelow21Clause = /0[.,]5\s*(?:KG)?\s*[-–]\s*20|DƯỚI\s*2[01]\s*KG/i.test(cl);
        // "từ 21kg", "21kg trở lên" cũng chỉ áp cho hàng nặng, không phải cả sheet
        const isAbove21Clause = /TỪ\s*21\+|>\s*20|>=\s*21|21\s*KG\s*\+|TỪ\s*21\s*KG|21\s*KG\s*TRỞ\s*LÊN/i.test(cl);
        // Trap guard: "đã bao gồm phụ phí cho các mặt hàng thực phẩm..." is NOT fuel surcharge
        const isCommodityBundleClause = /CHO\s+CÁC\s+MẶT\s+HÀNG/i.test(cl);
        // PPXD chỉ nói cho một khoảng cân thì ghi theo khoảng đó, không áp ngay cho cả sheet
        const fuelScoped = isBelow21Clause || isAbove21Clause;
        const setFuel = (status: 'INCLUDED' | 'EXCL') => {
          if (fuelScoped) {
            if (isBelow21Clause) fuelByBand.below = status;
            if (isAbove21Clause) fuelByBand.above = status;
            fuelByBand.source ??= `Ô ${cellRef} · Sheet ${sName}`;
            return;
          }
          if (status === 'INCLUDED') sheetHasFuelIncluded = true;
          else sheetHasFuelExcl = true;
          if (!sheetFuelSource) sheetFuelSource = `Ô ${cellRef} · Sheet ${sName}`;
        };
        if (
          !/CHƯA\s*(?:BAO\s*)?GỒM/.test(cl) &&
          !isCommodityBundleClause &&
          (cl.includes('ĐÃ BAO GỒM PHỤ PHÍ XĂNG DẦU') ||
            cl.includes('ĐÃ BAO GỒM PPXD') ||
            cl.includes('ĐÃ GỒM PPXD') ||
            /ĐÃ\s*(?:BAO\s*)?GỒM.*?(?:PHỤ\s*PHÍ\s*XĂNG\s*DẦU|\bPPXD\b|\bFUEL\b)/i.test(cl) ||
            // "đã bao gồm FSC" của cả bảng; "Mức 21kg (đã bao gồm FSC)" là tiêu đề một bảng mức cân, không phải cả sheet
            (/ĐÃ\s*(?:BAO\s*)?GỒM.*?\bFSC\b/i.test(cl) && !/\d+(?:[.,]\d+)?\s*KG\b/i.test(cl)))
        ) {
          setFuel('INCLUDED');
        }
        if (
          (
          /CHƯA\s*(?:(?:BAO\s*)?GỒM\s*)?(?:PHỤ\s*PHÍ\s*XĂNG\s*DẦU|\bPPXD\b|\bFSC\b)|EXCL\.?\s*FUEL/i.test(cl) ||
          // Liệt kê: "Giá trên chưa bao gồm phí môi trường…, FSC & VAT" (FSC = phụ phí xăng dầu)
          /^(?:[-–•*+\s]*)(?:BẢNG\s*)?GIÁ(?:\s*(?:TRÊN|CƯỚC))?\s+CHƯA\s*(?:BAO\s*)?GỒM(?:(?!ĐÃ).)*?(?:PHỤ\s*PHÍ\s*XĂNG\s*DẦU|\bPPXD\b|\bFSC\b|\bFUEL\b)/i.test(cl))
        ) {
          setFuel('EXCL');
        }
        const vatPctMatch =
          cl.match(/(?:VAT|THUẾ\s*GTGT)\s*(?:\(\s*)?(\d+(?:[.,]\d+)?)\s*%/i) ?? cl.match(/(\d+(?:[.,]\d+)?)\s*%\s*(?:VAT|THUẾ\s*GTGT)/i);
        // "chưa gồm VAT nếu lấy, hoặc các Fwd lấy VAT 0%": mức VAT tùy bên mua, số trong câu chỉ là một nhánh, phải hỏi
        const vatHasBranches = /NẾU\s*LẤ[YT]/i.test(cl) && /\bHOẶC\b/i.test(cl);
        const parsedVatPct = vatPctMatch && !vatHasBranches ? parseFloat(vatPctMatch[1].replace(',', '.')) : null;
        const isTruncatedNeuLay = /NẾU\s*LẤ[YT]?\s*(?:…|\.\.\.)?\s*$/i.test(cl);

        // Trap guard: "BAO THUẾ" (import duty included) must NEVER trigger VAT INCLUDED
        if (
          !cl.includes('CHƯA') &&
          /(?:ĐÃ\s*(?:BAO\s*)?GỒM|ĐÃ\s*CÓ).*?(?:\bVAT\b|\bTHUẾ\s*GTGT\b)/i.test(cl)
        ) {
          if (isBelow21Clause) {
            sheetVatBelow21 = { status: 'INCLUDED', rate: 0, source: `Ô ${cellRef} · Sheet ${sName}` };
          } else if (isAbove21Clause) {
            sheetVatAbove21 = { status: 'INCLUDED', rate: 0, source: `Ô ${cellRef} · Sheet ${sName}` };
          } else {
            sheetVatStatus = 'INCLUDED';
            sheetVatSource = `Ô ${cellRef} · Sheet ${sName}`;
          }
        } else if (
          /CHƯA\s*(?:(?:BAO\s*)?GỒM\s*)?(?:\d+(?:[.,]\d+)?\s*%\s*)?(?:THUẾ\s*GTGT|\bVAT\b)|EXCL\.?\s*VAT|\bNO\s+VAT\b/i.test(cl) ||
          // Liệt kê: "Giá trên chưa gồm phụ phí xăng dầu…, phụ phí Gogreen…, 8% thuế GTGT…" (không có "đã" chen giữa)
          /^(?:[-–•*+\s]*)(?:BẢNG\s*)?GIÁ(?:\s*(?:TRÊN|CƯỚC))?\s+CHƯA\s*(?:BAO\s*)?GỒM(?:(?!ĐÃ).)*?(?:THUẾ\s*GTGT|\bVAT\b)/i.test(cl)
        ) {
          if (isAbove21Clause) {
            sheetVatAbove21 = { status: 'EXCL', rate: parsedVatPct, source: `Ô ${cellRef} · Sheet ${sName}` };
          } else if (isBelow21Clause) {
            sheetVatBelow21 = { status: 'EXCL', rate: parsedVatPct, source: `Ô ${cellRef} · Sheet ${sName}` };
          } else {
            // Câu sau cùng ý "chưa VAT" mà không ghi mức % (thường là đuôi câu của một khoản phí)
            // không thay ô chứng cứ đã có: giữ ô ghi rõ mức VAT của bảng giá
            const keepSource = sheetVatStatus === 'EXCL' && parsedVatPct === null && sheetVatSource !== null;
            sheetVatStatus = 'EXCL';
            if (parsedVatPct !== null) sheetVatRatePercent = parsedVatPct;
            if (!keepSource) sheetVatSource = `Ô ${cellRef} · Sheet ${sName}`;
            if (isTruncatedNeuLay) {
              // File không ghi mức % thì không tự gán 8%: để trống cho câu hỏi VAT lúc duyệt
              sheetVatCondition = 'TRUNCATED_NEU_LAY';
            }
          }
        }
      }
    }
  }

  if (!sheetHasFuelIncluded && !sheetHasFuelExcl && fuelByBand.below && fuelByBand.below === fuelByBand.above) {
    if (fuelByBand.below === 'INCLUDED') sheetHasFuelIncluded = true;
    else sheetHasFuelExcl = true;
    sheetFuelSource ??= fuelByBand.source ?? null;
  }
  return { sheetHasFuelIncluded, sheetHasFuelExcl, sheetFuelSource, sheetVatStatus, sheetVatRatePercent, sheetVatCondition, sheetVatSource, sheetVatBelow21, sheetVatAbove21, sheetMinBillableWeight, sheetCurrency, topBannerText };
}
