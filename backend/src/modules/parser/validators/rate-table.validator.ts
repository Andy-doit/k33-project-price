import { isWeightGap, openWeightGaps, weightGapText, type GapRow } from '@domain/weight-gaps';
import {
  ExtractedExcelItem,
  WorkbookParseResult,
} from '../strategies/excel-parser.strategy';
import { vnToday } from '@domain/vn-date';

export type ValidatorCode =
  | 'UNREAD_OBJECTS'
  | 'UNCALCULATED_FORMULA'
  | 'CSV_ROWS_SKIPPED'
  | 'PRICE_DROP'
  | 'TIER_CLIFF'
  | 'TEXT_RATE_NUMBER'
  | 'MERGED_EMPTY'
  | 'MISSING_ZONE_COVERAGE'
  | 'CHANNEL_OFF'
  | 'WEIGHT_GAP'
  | 'WEIGHT_OVERLAP'
  | 'STALE_EFFECTIVE_DATE'
  | 'SURCHARGE_BOUNDARY_GAP'
  | 'MISSING_CURRENCY'
  | 'DIM_DIVISOR_UNKNOWN'
  | 'FIXED_FX_AMBIGUOUS_CURRENCY'
  | 'VAT_TRUNCATED'
  | 'SINGLE_PRICE_CELL'
  | 'PRICE_CHANGED';

export interface ValidatorFinding {
  code: ValidatorCode;
  severity: 'BLOCKER' | 'WARNING' | 'INFO';
  sheetName: string;
  cellAddress: string;
  serviceCode?: string;
  destZone?: string;
  titleVi: string;
  detailVi: string;
  sourceQuote?: string;
  suggestedAction?: string;
  meta?: Record<string, unknown>;
}

export interface PriceDropFloorInfo {
  prevCell: string;
  prevWeight: number;
  prevRate: number;
  currRate: number;
  floorRate: number;
}

export interface TierCliffInfo {
  prevWeightTo: number;
  prevRate: number;
  cliffWeightFrom: number;
  cliffRatePerKg: number;
  minCliffTotal: number;
}

export interface WorkbookValidationResult {
  findings: ValidatorFinding[];
  /** Map key: `${sheetName}::${cellAddress}` -> floor info for local monotonic anomalies (e.g. AIR EU F36) */
  priceDropFloors: Map<string, PriceDropFloorInfo>;
  /** Map key: `${sheetName}::${serviceCode}` -> cliff info (`20->21kg` where heavier costs less) */
  cliffServices: Map<string, TierCliffInfo>;
}

export class RateTableValidator {
  /**
   * Deterministic validation layer executed right after Excel parsing.
   * Detects rate drops, tier cliffs, gaps, unserviced countries, merged empties, stale effective dates, and ambiguous FX/surcharges.
   */
  /**
   * Ảnh/PDF/CSV không qua validateWorkbook: vẫn báo khoảng hở cân (mỗi sheet một cảnh báo) để Ops xác nhận
   * trước khi duyệt như với Excel, thay vì chỉ lộ ra lúc Sales báo giá.
   */
  public weightGapFindings(rows: GapRow[]): ValidatorFinding[] {
    return [...openWeightGaps(rows)].map(([sheetName, gaps]) => ({
      code: 'WEIGHT_GAP' as const,
      severity: 'WARNING' as const,
      sheetName,
      cellAddress: '',
      ...weightGapText(sheetName, gaps),
      meta: { gapFrom: gaps[0][0], gapTo: gaps[0][1] },
    }));
  }

  public validateWorkbook(
    wb: WorkbookParseResult,
    referenceDateIso?: string,
  ): WorkbookValidationResult {
    const findings: ValidatorFinding[] = [];
    const priceDropFloors = new Map<string, PriceDropFloorInfo>();
    const cliffServices = new Map<string, TierCliffInfo>();
    const refDateStr = (referenceDateIso || vnToday()).slice(0, 10);

    // Group rate items by sheet + serviceCode + destZone
    const bySeries = new Map<string, ExtractedExcelItem[]>();
    for (const item of wb.items) {
      const key = `${item.sheetName}::${item.serviceCode}::${item.destZone}`;
      const arr = bySeries.get(key) || [];
      arr.push(item);
      bySeries.set(key, arr);
    }

    const seenGaps = new Set<string>();
    // Mỗi sheet chỉ một câu hỏi về khoảng hở cân (bảng liệt kê 1,2,3...kg tạo hàng chục khoảng hở giống nhau)
    const gapBySheet = new Map<string, { finding: ValidatorFinding; gaps: Array<[number, number]> }>();
    const seenOverlaps = new Set<string>();
    const seenCliffs = new Set<string>();

    for (const series of bySeries.values()) {
      const sorted = [...series].sort((a, b) => a.weightFrom - b.weightFrom || a.rowIndex - b.rowIndex);
      if (sorted.length === 0) continue;

      let maxPrevShipmentRate = 0;
      let maxPrevShipmentCell = '';
      let maxPrevShipmentWeight = 0;

      for (let i = 0; i < sorted.length; i++) {
        const curr = sorted[i];
        const prev = i > 0 ? sorted[i - 1] : null;

        if (curr.rateUnit === 'PER_SHIPMENT') {
          if (maxPrevShipmentRate > 0 && curr.baseRate < maxPrevShipmentRate) {
            const delta = maxPrevShipmentRate - curr.baseRate;
            const dropKey = `${curr.sheetName}::${curr.cellAddress}`;
            priceDropFloors.set(dropKey, {
              prevCell: maxPrevShipmentCell,
              prevWeight: maxPrevShipmentWeight,
              prevRate: maxPrevShipmentRate,
              currRate: curr.baseRate,
              floorRate: maxPrevShipmentRate,
            });
            // Giá "từ N kg trở lên" hay bị đọc thành giá cả lô: nhân thử với số kg
            const asPerKg = curr.baseRate * curr.weightFrom;
            const perKgHint = asPerKg >= maxPrevShipmentRate * 0.7 && asPerKg <= maxPrevShipmentRate * 1.3
              ? ` Có thể đây là giá MỖI KG (${curr.baseRate.toLocaleString('vi-VN')} × ${curr.weightFrom} = ${asPerKg.toLocaleString('vi-VN')}).`
              : '';
            findings.push({
              code: 'PRICE_DROP',
              severity: 'WARNING',
              sheetName: curr.sheetName,
              cellAddress: curr.cellAddress,
              serviceCode: curr.serviceCode,
              destZone: curr.destZone,
              titleVi: `Giá giảm cục bộ tại ${curr.destZone} (${curr.weightFrom}kg)`,
              detailVi: `Ô ${curr.cellAddress} (${curr.weightFrom}kg = ${curr.baseRate.toLocaleString('vi-VN')}) thấp hơn mốc nhẹ hơn ${maxPrevShipmentCell} (${maxPrevShipmentWeight}kg = ${maxPrevShipmentRate.toLocaleString('vi-VN')}, lệch -${delta.toLocaleString('vi-VN')}). Nghi lỗi nhập liệu; tạm áp sàn ${maxPrevShipmentRate.toLocaleString('vi-VN')}.${perKgHint}`,
              sourceQuote: `${maxPrevShipmentCell}=${maxPrevShipmentRate} > ${curr.cellAddress}=${curr.baseRate}`,
              // Đủ số để màn hình dựng bảng so sánh, không phải tách lại từ câu chữ
              meta: { prevCell: maxPrevShipmentCell, prevWeight: maxPrevShipmentWeight, floorRate: maxPrevShipmentRate, delta, weight: curr.weightFrom, rate: curr.baseRate, perKgHint: perKgHint !== '' },
            });
          } else {
            maxPrevShipmentRate = curr.baseRate;
            maxPrevShipmentCell = curr.cellAddress;
            maxPrevShipmentWeight = curr.weightFrom;
          }
        }

        if (prev) {
          // Tier Cliff check: transition from PER_SHIPMENT bracket to PER_KG bracket (e.g. 20kg -> 21kg+, 5kg -> 5.5kg/kg)
          if (prev.rateUnit === 'PER_SHIPMENT' && curr.rateUnit === 'PER_KG') {
            const minCliffTotal = Math.round(curr.baseRate * curr.weightFrom);
            if (minCliffTotal < prev.baseRate) {
              cliffServices.set(`${curr.sheetName}::${curr.serviceCode}`, {
                prevWeightTo: prev.weightTo,
                prevRate: prev.baseRate,
                cliffWeightFrom: curr.weightFrom,
                cliffRatePerKg: curr.baseRate,
                minCliffTotal,
              });
              const cliffDedup = `${curr.sheetName}::${curr.destZone}::${prev.weightTo}->${curr.weightFrom}`;
              // Tiền theo loại tiền của dòng giá; tên dịch vụ dùng chung mọi nhà cung cấp, không ghi tên riêng
              const cliffUnit = curr.currency && curr.currency !== 'VND' ? curr.currency : 'đ';
              if (!seenCliffs.has(cliffDedup)) {
                seenCliffs.add(cliffDedup);
                findings.push({
                  code: 'TIER_CLIFF',
                  severity: 'INFO',
                  sheetName: curr.sheetName,
                  cellAddress: curr.cellAddress,
                  serviceCode: curr.serviceCode,
                  destZone: curr.destZone,
                  titleVi: `Nặng hơn nhưng rẻ hơn (${prev.weightTo}kg → ${curr.weightFrom}kg+)`,
                  detailVi: `Cước ${prev.weightTo}kg = ${prev.baseRate.toLocaleString('vi-VN')} ${cliffUnit}, nhưng mốc ${curr.weightFrom}kg tính ${curr.baseRate.toLocaleString('vi-VN')}/kg (tối thiểu ${minCliffTotal.toLocaleString('vi-VN')} ${cliffUnit}, rẻ hơn ${(prev.baseRate - minCliffTotal).toLocaleString('vi-VN')} ${cliffUnit}). Hiện báo đúng bảng (LITERAL); Ops có thể chuyển FLOOR nếu nhà cung cấp yêu cầu.`,
                  meta: { prevRate: prev.baseRate, minCliffTotal },
                });
              }
            }
          }

          // Hai dòng cùng nhận một mốc cân ("100 - 300kg" rồi "300 - 999kg"): đúng 300kg thuộc dòng nào?
          if (
            curr.rateUnit === prev.rateUnit &&
            curr.rateUnit !== 'PER_CBM' &&
            prev.weightTo > prev.weightFrom &&
            curr.weightFrom > prev.weightFrom &&
            curr.weightFrom <= prev.weightTo
          ) {
            const overlapKey = `${curr.sheetName}::${prev.rowIndex}::${curr.rowIndex}`;
            if (!seenOverlaps.has(overlapKey)) {
              seenOverlaps.add(overlapKey);
              findings.push({
                code: 'WEIGHT_OVERLAP',
                severity: 'WARNING',
                sheetName: curr.sheetName,
                cellAddress: curr.cellAddress,
                serviceCode: curr.serviceCode,
                destZone: curr.destZone,
                titleVi: `Mốc ${curr.weightFrom}kg thuộc cả hai dòng (${curr.sheetName})`,
                detailVi: `Ô ${prev.cellAddress} (${prev.weightFrom}–${prev.weightTo}kg = ${prev.baseRate.toLocaleString('vi-VN')}) và ô ${curr.cellAddress} (từ ${curr.weightFrom}kg = ${curr.baseRate.toLocaleString('vi-VN')}) cùng nhận đúng ${curr.weightFrom}kg. Hệ thống đang lấy dòng nhẹ hơn (${prev.baseRate.toLocaleString('vi-VN')}); hãy hỏi lại hãng nếu muốn lấy dòng nặng hơn.`,
                meta: { boundary: curr.weightFrom, lowerCell: prev.cellAddress, upperCell: curr.cellAddress },
              });
            }
          }

          // Weight Gap check (e.g. 20kg -> 21kg+ leaving 20.1..20.9kg uncovered)
          if (
            isWeightGap(prev, curr)
          ) {
            const gapKey = `${curr.sheetName}::${prev.weightTo}->${curr.weightFrom}`;
            if (!seenGaps.has(gapKey)) {
              seenGaps.add(gapKey);
              const entry = gapBySheet.get(curr.sheetName);
              if (entry) {
                entry.gaps.push([prev.weightTo, curr.weightFrom]);
              } else {
                const finding: ValidatorFinding = {
                  code: 'WEIGHT_GAP',
                  severity: 'WARNING',
                  sheetName: curr.sheetName,
                  cellAddress: curr.cellAddress,
                  titleVi: '',
                  detailVi: '',
                  meta: { gapFrom: prev.weightTo, gapTo: curr.weightFrom },
                };
                findings.push(finding);
                gapBySheet.set(curr.sheetName, { finding, gaps: [[prev.weightTo, curr.weightFrom]] });
              }
            }
          }
        }
      }
    }

    for (const { finding, gaps } of gapBySheet.values()) {
      Object.assign(finding, weightGapText(finding.sheetName, gaps));
      finding.meta = { ...finding.meta, gapCount: gaps.length };
    }

    // Special cell markers (OFF, TEXT_RATE, MERGED_EMPTY)
    const markers = wb.specialCellMarkers || [];
    const textRateBySheet = new Map<string, string[]>();
    const offBySheet = new Map<string, string[]>();

    for (const m of markers) {
      if (m.kind === 'TEXT_RATE') {
        const list = textRateBySheet.get(m.sheetName) || [];
        if (list.length < 6) list.push(`${m.cellAddress}: "${m.token}"`);
        textRateBySheet.set(m.sheetName, list);
      } else if (m.kind === 'OFF') {
        const list = offBySheet.get(m.sheetName) || [];
        list.push(`${m.cellAddress} (${m.destZone})`);
        offBySheet.set(m.sheetName, list);
      }
    }

    for (const [sheetName, examples] of textRateBySheet.entries()) {
      findings.push({
        code: 'TEXT_RATE_NUMBER',
        severity: 'INFO',
        sheetName,
        cellAddress: examples[0]?.split(':')[0] || 'N/A',
        titleVi: `Ô đơn giá dạng chuỗi "/Kg" tại ${sheetName}`,
        detailVi: `Phát hiện ô giá dạng chữ có đơn vị kèm theo (${examples.join(', ')}). Hệ thống đã ép đúng PER_KG thay vì gói.`,
      });
    }

    for (const [sheetName, offList] of offBySheet.entries()) {
      findings.push({
        code: 'CHANNEL_OFF',
        severity: 'WARNING',
        sheetName,
        cellAddress: offList[0] || 'N/A',
        titleVi: `Tuyến tạm ngưng (OFF) tại ${sheetName}`,
        detailVi: `Các ô đánh dấu OFF không có giá cước: ${offList.join(', ')}. Sẽ chặn báo giá cho tuyến này.`,
      });
    }

    for (const sc of wb.sheetCatalog) {
      if (sc.mergedEmptyCells && sc.mergedEmptyCells.length > 0) {
        findings.push({
          code: 'MERGED_EMPTY',
          severity: 'INFO',
          sheetName: sc.sheetName,
          cellAddress: sc.mergedEmptyCells.slice(0, 4).join(', '),
          titleVi: `${sc.mergedEmptyCells.length} ô gộp dọc bỏ trống (${sc.sheetName})`,
          detailVi: `Không nội suy giá cho các ô gộp trống (${sc.mergedEmptyCells.slice(0, 6).join(', ')}${sc.mergedEmptyCells.length > 6 ? '...' : ''}).`,
        });
      }

      if (sc.effectiveFromHint) {
        const refMs = Date.parse(refDateStr);
        const hintMs = Date.parse(sc.effectiveFromHint);
        if (Number.isFinite(refMs) && Number.isFinite(hintMs)) {
          const diffDays = (refMs - hintMs) / 86400000;
          if (diffDays > 60) {
            findings.push({
              code: 'STALE_EFFECTIVE_DATE',
              severity: 'WARNING',
              sheetName: sc.sheetName,
              cellAddress: sc.effectiveNote || 'Header',
              titleVi: `Ngày hiệu lực cũ tại ${sc.sheetName} (${sc.effectiveFromHint})`,
              detailVi: `Sheet ${sc.sheetName} ghi hiệu lực "${sc.effectiveFromHint}" (cách hiện tại ${Math.round(diffDays)} ngày). Cần xác nhận bảng này còn áp dụng.`,
            });
          }
        }
      }
    }

    // Tuyến chỉ có đúng một ô giá giữa sheet có bảng nhiều mức: dễ là số phí bị đọc nhầm, phải hỏi
    const tableSheets = new Set([...bySeries.values()].filter((s) => s.length >= 3).map((s) => s[0].sheetName));
    for (const series of bySeries.values()) {
      const only = series[0];
      if (series.length !== 1 || !tableSheets.has(only.sheetName)) continue;
      findings.push({
        code: 'SINGLE_PRICE_CELL',
        severity: 'BLOCKER',
        sheetName: only.sheetName,
        cellAddress: only.cellAddress,
        serviceCode: only.serviceCode,
        destZone: only.destZone,
        titleVi: `Tuyến "${only.destZone}" chỉ có một ô giá (${only.sheetName}!${only.cellAddress})`,
        detailVi: `Ô ${only.cellAddress} ghi "${String(only.rawValue ?? only.baseRate).replace(/\s+/g, ' ').trim()}", mức ${only.weightFrom}–${only.weightTo}. Mở file kiểm tra: đây là giá cước hay là một khoản phí?`,
      });
    }

    // Missing currency on extracted rates (e.g. SEA US PHÍ GIAO NỘI ĐỊA US 260..4090)
    const unknownCurBySheet = new Map<string, { count: number; sampleCell: string; min: number; max: number }>();
    const truncVatSheets = new Set<string>();
    for (const item of wb.items) {
      if (item.currency === 'UNKNOWN') {
        const cur = unknownCurBySheet.get(item.sheetName);
        if (!cur) unknownCurBySheet.set(item.sheetName, { count: 1, sampleCell: item.cellAddress, min: item.baseRate, max: item.baseRate });
        else {
          cur.count += 1;
          cur.min = Math.min(cur.min, item.baseRate);
          cur.max = Math.max(cur.max, item.baseRate);
        }
      }
      if (item.vatCondition === 'TRUNCATED_NEU_LAY' && !truncVatSheets.has(item.sheetName)) {
        truncVatSheets.add(item.sheetName);
        findings.push({
          code: 'VAT_TRUNCATED',
          severity: 'WARNING',
          sheetName: item.sheetName,
          cellAddress: item.vatSource || 'Footer',
          titleVi: `Câu VAT bị cụt tại "${item.sheetName}" ("...nếu lấy")`,
          detailVi: `Ghi chú VAT kết thúc ở "...chưa bao gồm VAT (8%) nếu lấy" chưa rõ điều kiện phía sau (VD: xuất hóa đơn VAT hay hoàn thuế). Mức % nào file không ghi thì hỏi lúc duyệt, không tự gán.`,
        });
      }
    }
    for (const [sheetName, info] of unknownCurBySheet.entries()) {
      findings.push({
        code: 'MISSING_CURRENCY',
        severity: 'BLOCKER',
        sheetName,
        cellAddress: info.sampleCell,
        titleVi: `${info.count} mức giá thiếu đơn vị tiền tệ tại ${sheetName}`,
        // Ghi đúng số của chính sheet này, không dùng ví dụ của file khác
        detailVi: `Các ô giá (từ ${info.sampleCell}) chỉ ghi số (${info.min === info.max ? info.min.toLocaleString('vi-VN') : `${info.min.toLocaleString('vi-VN')}–${info.max.toLocaleString('vi-VN')}`}), không ghi tiền gì. Hệ thống chưa gán đơn vị để không báo nhầm; chọn đơn vị tiền khi trả lời câu của sheet.`,
      });
    }

    // Sheet cước theo cân nhưng file không ghi hệ số DIM: hệ thống đang dùng 5000 mặc định, phải nói ra để người duyệt chọn
    const dimUnknownBySheet = new Map<string, { count: number; sampleCell: string }>();
    for (const item of wb.items) {
      if (item.dimDivisor !== undefined && item.dimDivisor !== null) continue;
      if (item.rateUnit === 'PER_CBM' || /\bSEA\b/i.test(item.sheetName)) continue; // cước đường biển tính theo khối
      const cur = dimUnknownBySheet.get(item.sheetName);
      if (!cur) dimUnknownBySheet.set(item.sheetName, { count: 1, sampleCell: item.cellAddress });
      else cur.count += 1;
    }
    for (const [sheetName, info] of dimUnknownBySheet.entries()) {
      findings.push({
        code: 'DIM_DIVISOR_UNKNOWN',
        severity: 'WARNING',
        sheetName,
        cellAddress: info.sampleCell,
        titleVi: `Sheet "${sheetName}" chưa ghi rõ hệ số DIM (cân quy đổi)`,
        detailVi: `${info.count} dòng giá chưa có hệ số chia DIM trong file. Hệ thống đang tạm dùng 5000 khi tính cân quy đổi; chọn đúng hệ số của nhà cung cấp trước khi báo giá hàng cồng kềnh.`,
      });
    }

    // Ambiguous Fixed FX Hints (e.g. SEA CAN A38 "20.000Vnd" without currency code)
    for (const fx of wb.fixedFxHints || []) {
      if (!fx.inferredCurrency) {
        findings.push({
          code: 'FIXED_FX_AMBIGUOUS_CURRENCY',
          severity: 'WARNING',
          sheetName: fx.sheetName,
          cellAddress: fx.cellAddress,
          titleVi: `Tỷ giá "${fx.rawText}" tại ${fx.sheetName} không nêu tên ngoại tệ`,
          detailVi: `Ô ${fx.cellAddress} (${fx.sheetName}) chỉ ghi "${fx.rawText}". Không tự đoán CAD hay USD; phí ngoại tệ có điều kiện tạm giữ nguyên ngoại tệ trong mục "Có thể phát sinh".`,
          sourceQuote: fx.rawText,
        });
      }
    }

    // Surcharge boundary gaps (e.g. Sơn Gel 5kg/20kg, Pin 5 món)
    for (const rule of wb.surcharges) {
      if (rule.ruleCategory !== 'COMMODITY' || !rule.tiersJson) continue;
      try {
        const parsed = JSON.parse(rule.tiersJson) as {
          boundaryGapValues?: number[];
          requiresItemCount?: boolean;
          rangeUpperFallback?: boolean;
          manualCheckRequired?: boolean;
        };
        if (parsed.boundaryGapValues && parsed.boundaryGapValues.length > 0) {
          findings.push({
            code: 'SURCHARGE_BOUNDARY_GAP',
            severity: 'WARNING',
            sheetName: rule.sourceSheetName,
            // Phụ phí chỉ lưu số dòng: trỏ về đầu dòng (tên mặt hàng) để xem ô gốc cả dòng, không ghi "R4" (sẽ bị hiểu là cột R)
            cellAddress: `A${rule.sourceRowIndex}`,
            titleVi: `Nấc hở ranh giới phụ phí "${rule.commodityNameVi}"`,
            detailVi: `Điều kiện ghi toán tử mở ("<" và ">") gây hở đúng mốc ${parsed.boundaryGapValues.join(', ')}${parsed.requiresItemCount ? ' món' : ' kg'}. Khi khách chọn đúng mốc này cần cảnh báo giả định và hỏi lại hãng.`,
          });
        }
      } catch {
        // Ignore non-JSON tiers
      }
    }

    // Country-to-Zone coverage gap (e.g. UPS "-" 25 countries + ~161 unrated zone codes like Japan 3A)
    const czBySheet = new Map<string, typeof wb.countryZones>();
    for (const cz of wb.countryZones) {
      const arr = czBySheet.get(cz.sourceSheetName) || [];
      arr.push(cz);
      czBySheet.set(cz.sourceSheetName, arr);
    }
    for (const [sheetName, zones] of czBySheet.entries()) {
      const sheetRateItems = wb.items.filter((it) => it.sheetName === sheetName);
      if (sheetRateItems.length === 0) continue; // Only check embedded country tables inside a rate sheet (e.g. UPS)

      const rateZoneLabels = new Set(sheetRateItems.map((it) => it.destZone.toUpperCase()));
      const rateServices = Array.from(rateZoneLabels);

      const primarySvc = zones.find((z) => z.serviceName)?.serviceName;
      const primarySubset = primarySvc ? zones.filter((z) => z.serviceName === primarySvc) : zones;

      const notServicedCountries = primarySubset.filter((z) => z.zoneCode === 'NOT_SERVICED');
      const unratedZoneCountries = primarySubset.filter((z) => {
        if (z.zoneCode === 'NOT_SERVICED') return false;
        const zToken = z.zoneCode.toUpperCase().trim();
        const zBare = zToken.replace(/^ZONE\s*/i, '');
        // Match against UPS rate columns ("USA · SAVER...", "ZONE 5 · SAVER...", "ZONE 6...", "ZONE 7...", "USA + CANADA")
        return !rateServices.some(
          (lbl) =>
            lbl.includes(zToken) ||
            (zBare.length >= 2 && lbl.includes(`ZONE ${zBare}`)) ||
            (/^\d+$/.test(zBare) && new RegExp(`\\bZONE\\s*${zBare}\\b`).test(lbl)),
        );
      });

      if (notServicedCountries.length > 0 || unratedZoneCountries.length > 0) {
        const samples = unratedZoneCountries
          .slice(0, 5)
          .map((c) => `${c.countryName} (${c.zoneCode})`)
          .join(', ');
        findings.push({
          code: 'MISSING_ZONE_COVERAGE',
          severity: 'WARNING',
          sheetName,
          cellAddress: 'T..X',
          titleVi: `Bảng quốc gia ${sheetName}: ${notServicedCountries.length} tuyến "-", ${unratedZoneCountries.length} tuyến thiếu cột giá`,
          detailVi: `Trên kênh chính ${primarySvc || sheetName}: ${notServicedCountries.length} quốc gia không phục vụ ("-") và ${unratedZoneCountries.length} quốc gia có mã zone nhưng chưa có cột giá (VD: ${samples}). Báo giá các tuyến này sẽ bị BLOCKED.`,
          meta: {
            serviceName: primarySvc,
            notServicedCount: notServicedCountries.length,
            unratedCount: unratedZoneCountries.length,
          },
        });
      }
    }

    return {
      findings,
      priceDropFloors,
      cliffServices,
    };
  }
}
