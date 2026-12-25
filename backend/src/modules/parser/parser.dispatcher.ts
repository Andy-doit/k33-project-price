import { findUnreadObjects } from '@modules/intake/source-workbook';
import { dropAmountsFromGuidance } from './guidance-guard';
import { quoteStatesPercent, verifyAiQuote } from './verify-ai-quote';
import { visionMimeType } from './vision-mime';
import { Injectable, BadRequestException, Inject, Optional } from '@nestjs/common';
import { CpuRunner, INLINE_CPU } from '@infrastructure/cpu-worker/cpu-tasks';
import { CpuWorkerService } from '@infrastructure/cpu-worker/cpu-worker.service';
import {
  AiGatewayService,
  CrossSheetAuditQuestion,
  ExcelSheetAiInsight,
  ExcelAiAnalysisOutcome,
} from '@infrastructure/ai-gateway/ai-gateway.service';
import {
  ExcelParserStrategy,
  ExtractedSurchargeRule,
  ExtractedCountryZone,
  SheetCatalogEntry,
  WorkbookParseResult,
} from './strategies/excel-parser.strategy';
import { moneyLineRules } from './review-candidates';
import { CsvParserStrategy, type SkippedCsvCell } from './strategies/csv-parser.strategy';
import { AiVisionParserStrategy } from './strategies/ai-vision.strategy';
import { RateTableValidator, ValidatorFinding } from './validators/rate-table.validator';

export type IngestionMode = 'HYBRID_EXCEL_AI' | 'AI_VISION' | 'RULE_ONLY_NO_AI' | 'AI_UNAVAILABLE';

export interface FileParseOutput {
  items: StandardParsedItem[];
  surcharges: ExtractedSurchargeRule[];
  countryZones: ExtractedCountryZone[];
  sheetCatalog: SheetCatalogEntry[];
  ingestionMode: IngestionMode;
  aiUsed: boolean;
  aiStatus: string;
  aiWarning?: string;
  aiInsights?: ExcelSheetAiInsight[];
  aiAuditQuestions?: CrossSheetAuditQuestion[];
  aiFailedSheets?: string[];
  /** Mỗi sheet AI được đọc bao nhiêu dòng */
  aiCoverage?: ExcelAiAnalysisOutcome['coverage'];
  validatorFindings?: ValidatorFinding[];
  fixedFxHints?: WorkbookParseResult['fixedFxHints'];
  unreadCells?: WorkbookParseResult['unreadCells'];
  hiddenSheets?: WorkbookParseResult['hiddenSheets'];
  globalVatPolicy?: WorkbookParseResult['globalVatPolicy'];
  effectiveFromHint?: string;
  effectiveNote?: string;
}

export interface StandardParsedItem {
  partnerId: string;
  partnerName: string;
  carrierCode?: string;
  serviceCode: string;
  serviceName: string;
  regionCode: string;
  destZone: string;
  weightFrom: number;
  weightTo: number;
  weightStep?: number;
  minBillableWeight?: number | null;
  dimDivisor?: number;
  rateUnit: 'PER_SHIPMENT' | 'PER_KG' | 'PER_CBM' | 'PER_STEP';
  currency?: string;
  baseRate: number;
  fuelStatus: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  fuelRatePercent?: number | null;
  vatStatus?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  vatRatePercent?: number | null;
  vatCondition?: string | null;
  fuelSource?: string | null;
  vatSource?: string | null;
  confidence?: 'FROM_FILE' | 'INFERRED_AI' | 'OPS_CONFIRMED';
  sectionChannel?: string | null;
  priceFloor?: number | null;
  priceFloorPrevCell?: string | null;
  provenanceType: 'EXCEL_CELL' | 'CSV_ROW' | 'PDF_PAGE' | 'IMAGE_BBOX';
  sourceSheetOrPage?: string;
  /** Thứ tự sheet trong file (0 = sheet đầu); ảnh/PDF không có */
  sourceSheetIndex?: number;
  sourceCellAddress?: string;
  sourceRowIndex?: number;
  sourceColIndex?: number;
  sourceBoundingBox?: string;
  rawTextValue: string;
  footnoteText?: string;
}

/** "…đối với mức từ 0.5kg - 20kg", "mức 21+": câu chỉ áp cho một khoảng cân, không phải cả sheet. */
function isScopedQuote(quote: string | null | undefined): boolean {
  return /đối\s*với\s*mức|mức\s*từ|\d\s*kg\b|\b21\s*\+|\bdưới\s*\d|\btrên\s*\d/i.test((quote || '').normalize('NFC'));
}

/** Nội dung nằm ngoài ô thì không đọc được: phải nói ra để người duyệt mở file xem. Một cảnh báo cho cả file. */
function unreadObjectFindings(found: ReturnType<typeof findUnreadObjects>): ValidatorFinding[] {
  if (!found.length) return [];
  const pictures = found.filter((sheet) => sheet.pictures);
  const notes = found.filter((sheet) => sheet.texts.length);
  const names = (sheets: typeof found) =>
    sheets.slice(0, 8).map((sheet) => sheet.sheetName.trim()).join(', ') + (sheets.length > 8 ? ` và ${sheets.length - 8} sheet khác` : '');
  return [{
    code: 'UNREAD_OBJECTS',
    severity: 'WARNING',
    sheetName: 'Cả file',
    cellAddress: '',
    titleVi: 'Có ảnh hoặc khung chữ hệ thống không đọc',
    detailVi: [
      pictures.length ? `Ảnh chèn (có thể chứa bảng phụ phí, mã vùng) ở sheet: ${names(pictures)}.` : '',
      notes.length ? `Khung chữ ở sheet: ${names(notes)}. Ví dụ: "${notes[0].texts[0].slice(0, 200)}"` : '',
    ].filter(Boolean).join(' '),
  }];
}

/** CSV: ô có chữ/số mà không đọc thành giá bị bỏ, phải xác nhận trước khi chốt duyệt. Một cảnh báo cho cả file. */
function csvSkippedFindings(skipped: SkippedCsvCell[]): ValidatorFinding[] {
  if (!skipped.length) return [];
  const examples = skipped.slice(0, 8).map((cell) => `dòng ${cell.line} ("${cell.raw.slice(0, 40)}")`).join(', ');
  return [{
    code: 'CSV_ROWS_SKIPPED',
    severity: 'BLOCKER',
    sheetName: 'CSV',
    cellAddress: `R${skipped[0].line}C${skipped[0].col}`,
    titleVi: `${skipped.length} ô trong file CSV không đọc thành giá`,
    detailVi:
      `Hệ thống chưa nhận các ô sau vì không phải số giá hợp lệ: ${examples}${skipped.length > 8 ? ` và ${skipped.length - 8} ô khác` : ''}. ` +
      'Nếu đó là giá thật (ví dụ "Liên hệ" cần hỏi hãng), sửa file rồi nạp lại; nếu không phải giá thì xác nhận đã kiểm.',
  }];
}

/** Ô công thức chưa có kết quả trong file thì bộ đọc thấy trống: giá ở đó có thể bị thiếu, phải xác nhận trước khi duyệt. Một cảnh báo cho mỗi sheet. */
function uncalculatedFormulaFindings(found: WorkbookParseResult['uncalculatedFormulas']): ValidatorFinding[] {
  return (found ?? []).map(({ sheetName, cells, count }) => ({
    code: 'UNCALCULATED_FORMULA' as const,
    severity: 'BLOCKER' as const,
    sheetName,
    cellAddress: cells[0] ?? '',
    titleVi: `${count} ô công thức chưa có kết quả`,
    detailVi:
      `Sheet "${sheetName.trim()}" có ${count} ô công thức mà file không lưu kết quả (ví dụ ${cells.join(', ')}), nên hệ thống đọc thành ô trống. ` +
      'Nếu đó là ô giá thì giá đang bị thiếu. Mở file bằng Excel, lưu lại rồi nạp lại.',
  }));
}

/** VND làm tròn tới đồng; ngoại tệ giữ 2 số lẻ */
export const roundMoney = (amount: number, currency?: string | null) =>
  (currency || 'VND').toUpperCase() === 'VND' ? Math.round(amount) : Math.round(amount * 100) / 100;

@Injectable()
export class ParserDispatcher {
  private excelStrategy = new ExcelParserStrategy();
  private csvStrategy = new CsvParserStrategy();
  private validator = new RateTableValidator();

  /** Khoảng hở cân cho dòng không đọc từ Excel (ảnh/PDF/CSV) */
  private gapFindings(items: StandardParsedItem[]): ValidatorFinding[] {
    return this.validator.weightGapFindings(
      items.map((i) => ({
        sheetName: i.sourceSheetOrPage || 'Sheet 1',
        serviceCode: i.serviceCode,
        destZone: i.destZone ?? null,
        rateUnit: i.rateUnit ?? '',
        weightFrom: i.weightFrom,
        weightTo: i.weightTo,
        weightStep: i.weightStep ?? null,
      })),
    );
  }

  constructor(
    private readonly aiVisionStrategy: AiVisionParserStrategy,
    private readonly aiGateway: AiGatewayService,
    /** Đọc Excel trên worker thread; test tự tạo dispatcher thì chạy thẳng */
    @Optional() @Inject(CpuWorkerService) private readonly cpu: CpuRunner = INLINE_CPU,
  ) {}

  public async parseFile(
    buffer: Buffer,
    filename: string,
    mimeType: string,
    partnerName: string,
    partnerId: string,
  ): Promise<StandardParsedItem[]> {
    const out = await this.parseFileWithMetadata(buffer, filename, mimeType, partnerName, partnerId);
    return out.items;
  }

  /** Đọc file bằng model được chọn và đo số liệu của lần đọc đó. */
  public trackRun<T>(model: string | undefined, work: () => Promise<T>) {
    return this.aiGateway.trackRun(model, work);
  }

  public async parseFileWithMetadata(
    buffer: Buffer,
    filename: string,
    mimeType: string,
    partnerName: string,
    partnerId: string,
    /** Hướng dẫn tham khảo cho AI đọc Excel; không dùng cho PDF/ảnh vì ở đó AI đọc cả số cước */
    guidance = '',
  ): Promise<FileParseOutput> {
    const ext = filename.split('.').pop()?.toLowerCase();
    const hasAiKey = this.aiGateway.isConfigured();
    // Không có key vì AI đang tắt hay vì chưa cấp key: nói đúng lý do
    const noAiReason = this.aiGateway.isEnabled?.() === false ? 'AI đang tắt' : 'Thiếu AI API Key';

    // 1. Excel files (.xlsx, .xls): Hybrid Code (exact freight numbers) + Gemini AI (sheet structure & prose notes)
    if (ext === 'xlsx' || ext === 'xls' || mimeType.includes('spreadsheet') || mimeType.includes('excel')) {
      const cpu = this.cpu ?? INLINE_CPU;
      const [wb, unreadObjects] = await Promise.all([
        cpu.run('parseWorkbook', buffer, partnerName, partnerId),
        cpu.run('unreadObjects', buffer),
      ]);

      const aiOutcome =
        hasAiKey && wb.sheetDigests.length > 0
          ? await this.aiGateway.analyzeExcelSheets(wb.sheetDigests, guidance)
          : null;

      const aiInsights =
        aiOutcome?.status === 'SUCCESS' && aiOutcome.insights.length > 0
          ? aiOutcome.insights
          : [];

      for (const ins of aiInsights) {
        const sheetText = wb.sheetDigests
          .filter((d) => d.sheetName.trim().toLowerCase() === ins.sheet_name.trim().toLowerCase())
          .flatMap((d) => d.sampleRowsText)
          .join('\n');
        dropAmountsFromGuidance(ins.extracted_rules, guidance, sheetText);
      }

      const insightMap = new Map<string, ExcelSheetAiInsight>();
      for (const ins of aiInsights) {
        insightMap.set(ins.sheet_name.trim().toLowerCase(), ins);
      }

      // Two-Pass AI Structure Mapper: ONLY fire for sheets where Code extracted 0 items AND AI flagged missed_table_alert
      if (hasAiKey && wb.zeroItemGrids) {
        for (const ins of aiInsights) {
          if (!ins.missed_table_alert || !ins.missed_table_alert.trim()) continue;
          const gridEntry = wb.zeroItemGrids[ins.sheet_name];
          const digest = wb.sheetDigests.find((d) => d.sheetName === ins.sheet_name);
          if (!gridEntry || !digest) continue;
          const coordMap = await this.aiGateway.mapUnknownRateTableStructure(digest);
          if (coordMap) {
            const recovered = this.excelStrategy.extractRateTableByCoordinates(
              gridEntry.grid,
              ins.sheet_name,
              gridEntry.sheetIndex,
              coordMap,
              partnerId,
              partnerName,
            );
            if (recovered.length > 0) {
              wb.items.push(...recovered);
              ins.missed_table_alert = null;
              const cat = wb.sheetCatalog.find((c) => c.sheetName === ins.sheet_name);
              if (cat) {
                cat.extractedItems = recovered.length;
                cat.category = 'RATE_TABLE';
                cat.missedTableAlert = null;
              }
            }
          }
        }
      }

      if (aiInsights.length > 0) {
        for (const cat of wb.sheetCatalog) {
          const matchedIns = insightMap.get(cat.sheetName.trim().toLowerCase());
          if (matchedIns) {
            cat.aiAnalyzed = true;
            cat.missedTableAlert = matchedIns.missed_table_alert;
            cat.aiNotes = matchedIns.ai_notes;
          }
        }
      }

      // Deterministic Code Validator runs after any coordinate table recovery
      const validation = this.validator.validateWorkbook(wb);

      // Build normalized per-sheet text index so Code acts as strict referee on AI claims
      const sheetDigestTextMap = new Map<string, string>();
      for (const digest of wb.sheetDigests) {
        sheetDigestTextMap.set(
          digest.sheetName.trim().toLowerCase(),
          digest.sampleRowsText.join(' ').toLowerCase().replace(/\s+/g, ' '),
        );
      }

      const quoteProves = (sheetKey: string, quote: string | null | undefined, pattern: RegExp): boolean =>
        verifyAiQuote(sheetDigestTextMap.get(sheetKey) || '', quote, pattern);

      const globalPolicyInsight = aiInsights.find(
        (ins) =>
          ins.sheet_role === 'GUIDE_OR_META' &&
          (ins.vat_status === 'INCLUDED' || ins.vat_status === 'EXCL') &&
          quoteProves(ins.sheet_name.trim().toLowerCase(), ins.vat_quote, /\bvat\b|thuế\s*gtgt/i),
      );

      const items: StandardParsedItem[] = wb.items.map((item) => {
        const sKey = item.sheetName.trim().toLowerCase();
        const matchedIns = insightMap.get(sKey);
        let fuelStatus = item.fuelStatus;
        let vatStatus = item.vatStatus;
        let vatRatePercent = item.vatRatePercent;
        const vatCondition = item.vatCondition || null;
        let fuelSource = item.fuelSource || null;
        let vatSource = item.vatSource || null;
        let confidence: 'FROM_FILE' | 'INFERRED_AI' | 'OPS_CONFIRMED' = item.confidence || 'FROM_FILE';
        let footnoteText = item.footnote || '';

        if (matchedIns) {
          const aiNoteBits: string[] = [];
          const hasFuelQuoteTrap = /cho\s+các\s+mặt\s+hàng/i.test(matchedIns.fuel_quote || '');
          const fuelProof =
            !hasFuelQuoteTrap &&
            quoteProves(
              sKey,
              matchedIns.fuel_quote,
              matchedIns.fuel_status === 'INCLUDED'
                ? /đã\s*(?:bao\s*)?gồm.*?(?:xăng\s*dầu|\bppxd\b|\bfuel\b)/i
                : /chưa\s*(?:bao\s*)?gồm.*?(?:xăng\s*dầu|\bppxd\b|\bfuel\b)|excl\.?\s*fuel/i,
            );
          if (
            fuelStatus === 'UNKNOWN' &&
            (matchedIns.fuel_status === 'INCLUDED' || matchedIns.fuel_status === 'EXCL') &&
            fuelProof &&
            // Câu chỉ nói cho một khoảng cân thì không áp cho mọi dòng của sheet
            !isScopedQuote(matchedIns.fuel_quote)
          ) {
            fuelStatus = matchedIns.fuel_status;
            confidence = 'INFERRED_AI';
            fuelSource = `AI đối chiếu sheet ${matchedIns.sheet_name}${matchedIns.fuel_quote ? `: "${matchedIns.fuel_quote}"` : ''}`;
            aiNoteBits.push(`PPXD: ${matchedIns.fuel_status}`);
          }

          const vatProof = quoteProves(
            sKey,
            matchedIns.vat_quote,
            matchedIns.vat_status === 'INCLUDED'
              ? /(?:đã\s*(?:bao\s*)?gồm|đã\s*có).*?(?:\bvat\b|thuế\s*gtgt)/i
              : /chưa\s*(?:bao\s*)?gồm.*?(?:\bvat\b|thuế\s*gtgt)|no\s+vat|excl\.?\s*vat/i,
          );
          if (
            (vatStatus === 'UNKNOWN' || vatStatus === undefined || (vatStatus === 'EXCL' && vatRatePercent == null)) &&
            (matchedIns.vat_status === 'INCLUDED' || matchedIns.vat_status === 'EXCL') &&
            vatProof &&
            !isScopedQuote(matchedIns.vat_quote)
          ) {
            if (vatStatus === 'UNKNOWN' || vatStatus === undefined) {
              vatStatus = matchedIns.vat_status;
              confidence = 'INFERRED_AI';
              vatSource = `AI đối chiếu sheet ${matchedIns.sheet_name}`;
            }
            // Mức % chỉ lấy khi câu trích ghi đúng số đó, không để AI tự điền mức file không chốt
            if ((vatRatePercent === null || vatRatePercent === undefined) && matchedIns.vat_percent != null && quoteStatesPercent(matchedIns.vat_quote, matchedIns.vat_percent)) {
              vatRatePercent = matchedIns.vat_percent;
            }
            aiNoteBits.push(`VAT: ${vatStatus}${vatRatePercent != null ? ` ${vatRatePercent}%` : ''}`);
          }
          if (
            fuelStatus !== 'UNKNOWN' &&
            (matchedIns.fuel_status === 'INCLUDED' || matchedIns.fuel_status === 'EXCL') &&
            fuelStatus !== matchedIns.fuel_status &&
            fuelProof &&
            !isScopedQuote(matchedIns.fuel_quote)
          ) {
            aiNoteBits.push(`[CONFLICT_AI_FUEL: Code=${fuelStatus} vs AI=${matchedIns.fuel_status}]`);
          }
          if (
            vatStatus !== 'UNKNOWN' &&
            (matchedIns.vat_status === 'INCLUDED' || matchedIns.vat_status === 'EXCL') &&
            vatStatus !== matchedIns.vat_status &&
            vatProof &&
            !isScopedQuote(matchedIns.vat_quote)
          ) {
            aiNoteBits.push(`[CONFLICT_AI_VAT: Code=${vatStatus} vs AI=${matchedIns.vat_status}]`);
          }
          if (aiNoteBits.length > 0) {
            footnoteText = `${footnoteText} [AI xác nhận từ ghi chú sheet: ${aiNoteBits.join(', ')}]`.trim();
          }
        }

        if (
          (vatStatus === 'UNKNOWN' ||
            vatStatus === undefined ||
            (vatStatus === 'EXCL' && vatRatePercent == null)) &&
          globalPolicyInsight
        ) {
          if (vatStatus === 'UNKNOWN' || vatStatus === undefined) {
            vatStatus = globalPolicyInsight.vat_status;
            vatSource = `AI từ ${globalPolicyInsight.sheet_name}`;
            confidence = 'INFERRED_AI';
          }
          if (
            (vatRatePercent === null || vatRatePercent === undefined) &&
            globalPolicyInsight.vat_percent !== null &&
            globalPolicyInsight.vat_percent !== undefined &&
            quoteStatesPercent(globalPolicyInsight.vat_quote, globalPolicyInsight.vat_percent)
          ) {
            vatRatePercent = globalPolicyInsight.vat_percent;
          }
          footnoteText = `${footnoteText} [AI từ sheet chính sách ${globalPolicyInsight.sheet_name}: VAT ${globalPolicyInsight.vat_status}${globalPolicyInsight.vat_percent !== null ? ` ${globalPolicyInsight.vat_percent}%` : ''}]`.trim();
        }

        const priceDropFloor = validation.priceDropFloors.get(`${item.sheetName}::${item.cellAddress}`);
        const tierCliff = validation.cliffServices.get(`${item.sheetName}::${item.serviceCode}`);
        if (priceDropFloor) {
          footnoteText = `${footnoteText} [PRICE_FLOOR:${priceDropFloor.floorRate}|PREV:${priceDropFloor.prevCell}]`.trim();
        }
        if (tierCliff) {
          footnoteText = `${footnoteText} [TIER_CLIFF:${tierCliff.prevWeightTo}kg=${tierCliff.prevRate}->${tierCliff.cliffWeightFrom}kg=${tierCliff.minCliffTotal}]`.trim();
        }
        if (vatCondition) {
          footnoteText = `${footnoteText} [VAT_COND:${vatCondition}]`.trim();
        }
        if (vatSource) {
          footnoteText = `${footnoteText} [VAT_SRC:${vatSource}]`.trim();
        }
        if (fuelSource) {
          footnoteText = `${footnoteText} [FUEL_SRC:${fuelSource}]`.trim();
        }
        footnoteText = `${footnoteText} [CONF:${confidence}]`.trim();

        return {
          partnerId: item.partnerId,
          partnerName: item.partnerName,
          carrierCode: item.carrierCode,
          serviceCode: item.serviceCode,
          serviceName: item.serviceName,
          regionCode: item.regionCode,
          destZone: item.destZone,
          weightFrom: item.weightFrom,
          weightTo: item.weightTo,
          weightStep: item.weightStep,
          minBillableWeight: item.minBillableWeight ?? null,
          dimDivisor: item.dimDivisor,
          rateUnit: item.rateUnit,
          currency: item.currency || 'VND',
          baseRate: item.baseRate,
          fuelStatus,
          vatStatus,
          vatRatePercent,
          vatCondition,
          fuelSource,
          vatSource,
          confidence,
          sectionChannel: item.sectionChannel ?? null,
          priceFloor: priceDropFloor?.floorRate ?? null,
          priceFloorPrevCell: priceDropFloor?.prevCell ?? null,
          provenanceType: 'EXCEL_CELL',
          sourceSheetOrPage: item.sheetName,
          sourceSheetIndex: item.sheetIndex,
          sourceCellAddress: item.cellAddress,
          sourceRowIndex: item.rowIndex,
          sourceColIndex: item.colIndex,
          rawTextValue: item.rawValue,
          footnoteText,
        };
      });

      // Merge AI-discovered fees & conditional notes into surcharges without duplicating Code-extracted rows
      const lines = moneyLineRules(wb.unreadCells ?? [], partnerId);
      const codeSurcharges = [...wb.surcharges, ...lines.rules];
      const mergedSurcharges: ExtractedSurchargeRule[] = [...codeSurcharges];
      if (aiInsights.length > 0) {
        const existingSig = new Set<string>();
        const existingSheetAmt = new Set<string>();
        const existingSheetCurrencyAmt = new Set<string>();
        const existingSheetNames = new Map<string, Set<string>>();
        for (const s of codeSurcharges) {
          const sKey = s.sourceSheetName.toLowerCase();
          const codeAmt = roundMoney(s.surchargeAmount, s.currency);
          existingSig.add(`${sKey}::${s.sourceRowIndex}::${codeAmt}`);
          existingSheetAmt.add(`${sKey}::${codeAmt}::${s.targetRegion}`);
          existingSheetCurrencyAmt.add(`${sKey}::${codeAmt}::${(s.currency || 'VND').toUpperCase()}`);
          if (s.commodityNameVi) {
            if (!existingSheetNames.has(sKey)) existingSheetNames.set(sKey, new Set<string>());
            existingSheetNames.get(sKey)!.add(s.commodityNameVi.trim().toLowerCase().slice(0, 18));
          }
        }

        for (const ins of aiInsights) {
          const sheetSlug = ins.sheet_name.replace(/[^A-Za-z0-9]/g, '_').toUpperCase().slice(0, 12);
          const sKey = ins.sheet_name.trim().toLowerCase();
          const codeNamesOnSheet = existingSheetNames.get(sKey);
          for (let idx = 0; idx < ins.extracted_rules.length; idx++) {
            const rule = ins.extracted_rules[idx];
            const rowMatch = rule.source_cell_or_row.match(/\d+/);
            const rowNum = rowMatch ? parseInt(rowMatch[0], 10) : 1;
            const ruleCur = (rule.currency || 'VND').toUpperCase();
            // Tiền VND làm tròn đồng; ngoại tệ giữ 2 số lẻ (0,3 USD không được thành 0, 5,5 AUD không thành 6)
            const amt = rule.amount !== null && rule.amount !== undefined ? roundMoney(rule.amount, ruleCur) : 0;

            if (amt > 0) {
              const sig = `${sKey}::${rowNum}::${amt}`;
              const sig2 = `${sKey}::${amt}::${rule.target_region}`;
              const sig3 = `${sKey}::${amt}::${ruleCur}`;
              const namePrefix = (rule.name_vi || '').trim().toLowerCase().slice(0, 18);
              const nameDup = Boolean(
                codeNamesOnSheet &&
                  namePrefix.length >= 4 &&
                  Array.from(codeNamesOnSheet).some((n) => n.startsWith(namePrefix) || namePrefix.startsWith(n)),
              );
              if (existingSig.has(sig) || existingSheetAmt.has(sig2) || existingSheetCurrencyAmt.has(sig3) || nameDup) {
                continue;
              }
              existingSig.add(sig);
              existingSheetCurrencyAmt.add(sig3);
            }

            const isUnimplementedUnit =
              amt === 0 &&
              /cbm|pallet|m3|nấc|tiếp theo/i.test(`${rule.condition_summary || ''} ${rule.name_vi}`);
            const isProsePolicyNote =
              amt === 0 &&
              (/^(?:giá\s*)?(?:đã|chưa)\s*(?:bao\s*)?gồm|hải quan|vat\s*\d*%?|ppxd|miễn phí|free/i.test(
                rule.name_vi.trim(),
              ) ||
                rule.unit === 'NOTE_ONLY');
            const ruleTextCombined = `${rule.name_vi} ${rule.condition_summary || ''}`;
            const isConditionalNotMandatory =
              /nếu|khi\s*bị|quá khổ|quá cân|oversize|over\s*max|\b(?:oml|oms|lps|ahc|thcn|eas|ras|rs|red|bad|dtp|wwef|vsvx|empp|abf)\b|pallet|>\s*\d+\s*kg|vùng\s*(?:sâu|xa)|khu\s*vực\s*mở\s*rộng|dân\s*cư|sai\s*địa\s*chỉ|đổi\s*địa\s*chỉ|giao\s*(?:hàng\s*)?lại|phát\s*lại|chữ\s*ký|đóng\s*thuế\s*hộ|hàng\s*cấm|thuốc\s*cấm|lưu\s*kho|return|kết\s*nối\s*lại|kiểm\s*dịch|tiêu\s*hủy/i.test(
                ruleTextCombined,
              ) && !/^\s*(?:phí\s*)?(?:go green|cao điểm|peak\s*season)/i.test(rule.name_vi.trim());

            const effectiveCat = isUnimplementedUnit
              ? 'UNSUPPORTED_RULE'
              : isProsePolicyNote || isConditionalNotMandatory
                ? 'CONDITION_NOTE'
                : rule.rule_category;
            const effectiveScope =
              effectiveCat === 'CONDITION_NOTE' || effectiveCat === 'COMMODITY' || isConditionalNotMandatory
                ? 'SHIPMENT_CONDITIONAL'
                : rule.charge_scope;
            mergedSurcharges.push({
              partnerId,
              ruleCategory: effectiveCat,
              chargeScope: effectiveScope,
              targetRegion: rule.target_region || 'MULTI_ZONE',
              serviceCode: `${ins.carrier_detected !== 'UNKNOWN' ? ins.carrier_detected : 'LINE'}_${sheetSlug}`,
              commodityCode: `${isUnimplementedUnit ? 'UNSUP' : 'AI'}_${sheetSlug}_${rowNum}_${idx}`.slice(0, 36),
              commodityNameVi: rule.name_vi,
              // Chỉ AI thấy: để dạng gợi ý (giữ, không tính, không chặn duyệt) để danh sách bắt buộc không đổi theo lần chạy
              ruleStatusOverride: 'HOLD' as const,
              surchargeAmount: amt,
              surchargeUnit: isUnimplementedUnit ? 'NOTE_ONLY' : rule.unit,
              currency: rule.currency || 'VND',
              sourceSheetName: ins.sheet_name,
              sourceRowIndex: rowNum,
              notes: `[AI Đọc Sheet · ${rule.source_cell_or_row} · INFERRED_AI] [AI gợi ý, chưa tính] ${rule.condition_summary || rule.name_vi}`,
            });
          }
        }
      }

      const aiUsed = aiInsights.length > 0;
      const aiFailedSheets = aiOutcome?.failedSheets || [];

      const rangeOrCompositeSurcharges = mergedSurcharges
        .filter(
          (s) =>
            s.ruleCategory === 'COMMODITY' &&
            (s.tiersJson || (s.currency && s.currency !== 'VND') || /[-–+]|món|chai/i.test(s.notes || '')),
        )
        .map(
          (s) =>
            `- [${s.sourceSheetName}] ${s.commodityNameVi}: ${s.surchargeAmount} ${s.currency || 'VND'} (${s.surchargeUnit}) | ${s.notes || ''}`,
        );
      const currencies = Array.from(
        new Set([
          ...items.map((i) => i.currency || 'VND'),
          ...mergedSurcharges.map((s) => s.currency || 'VND'),
        ]),
      ).filter((c) => c !== 'UNKNOWN');
      const aiAuditQuestions =
        hasAiKey && aiInsights.length > 0
          ? await this.aiGateway.generateCrossSheetAuditQuestions({
              partnerName,
              insights: aiInsights,
              rangeOrCompositeSurcharges,
              currencies,
              guidance,
            })
          : [];

      const ingestionMode: IngestionMode = aiUsed ? 'HYBRID_EXCEL_AI' : 'RULE_ONLY_NO_AI';
      const aiStatus = aiUsed ? 'SUCCESS' : aiOutcome?.status || 'MISSING_KEY';
      const aiWarning = aiUsed
        ? aiFailedSheets.length > 0
          ? `AI chưa đọc hết ${aiFailedSheets.length} sheet (${aiFailedSheets.join(', ')}) do nghẽn API tạm thời — hãy kiểm tra hoặc bấm "Đọc lại từ RAW".`
          : undefined
        : aiOutcome?.errorMessage ||
          `${noAiReason} — Hệ thống đang tự bóc file bằng Quy tắc chuẩn (Chưa chạy AI đọc ghi chú/cấu trúc các sheet đặc thù).`;

      return {
        items,
        surcharges: mergedSurcharges,
        countryZones: wb.countryZones,
        sheetCatalog: wb.sheetCatalog,
        validatorFindings: [...validation.findings, ...unreadObjectFindings(unreadObjects), ...uncalculatedFormulaFindings(wb.uncalculatedFormulas)],
        fixedFxHints: wb.fixedFxHints,
        unreadCells: lines.remaining,
        hiddenSheets: wb.hiddenSheets,
        globalVatPolicy: wb.globalVatPolicy,
        effectiveFromHint: wb.effectiveFromHint,
        effectiveNote: wb.effectiveNote,
        ingestionMode,
        aiUsed,
        aiStatus,
        aiWarning,
        aiInsights,
        aiAuditQuestions,
        aiFailedSheets,
        aiCoverage: aiUsed ? aiOutcome?.coverage ?? [] : [],
      };
    }

    // 2. CSV files
    if (ext === 'csv' || mimeType === 'text/csv' || mimeType === 'application/csv') {
      const { items: csvItems, skipped } = this.csvStrategy.parseWithSkipped(buffer, partnerName, partnerId);
      const items: StandardParsedItem[] = csvItems.map((item) => ({
        partnerId: item.partnerId,
        partnerName: item.partnerName,
        serviceCode: item.serviceCode,
        serviceName: item.serviceName,
        regionCode: item.regionCode,
        destZone: item.destZone,
        weightFrom: item.weightFrom,
        weightTo: item.weightTo,
        rateUnit: item.weightFrom !== item.weightTo ? 'PER_KG' : 'PER_SHIPMENT',
        baseRate: item.baseRate,
        currency: item.currency,
        fuelStatus: item.fuelStatus,
        vatStatus: item.vatStatus,
        vatRatePercent: item.vatRatePercent,
        vatCondition: item.vatCondition,
        fuelSource: item.fuelSource,
        vatSource: item.vatSource,
        provenanceType: 'CSV_ROW',
        sourceSheetOrPage: 'CSV',
        sourceCellAddress: item.cellAddress,
        sourceRowIndex: item.rowIndex,
        sourceColIndex: item.colIndex,
        rawTextValue: item.rawValue,
        // Ô chứng cứ PPXD/VAT ghi như đường Excel để màn duyệt dẫn đúng dòng ghi chú
        footnoteText: [
          item.footnote,
          item.vatCondition ? `[VAT_COND:${item.vatCondition}]` : '',
          item.vatSource ? `[VAT_SRC:${item.vatSource}]` : '',
          item.fuelSource ? `[FUEL_SRC:${item.fuelSource}]` : '',
        ].filter(Boolean).join(' '),
      }));
      return {
        items,
        validatorFindings: [...csvSkippedFindings(skipped), ...this.gapFindings(items)],
        surcharges: [],
        countryZones: [],
        sheetCatalog: [],
        ingestionMode: 'RULE_ONLY_NO_AI',
        aiUsed: false,
        aiStatus: hasAiKey ? 'CSV_RULE_ONLY' : 'MISSING_KEY',
        aiWarning: hasAiKey
          ? 'File CSV được hệ thống tự bóc bằng Quy tắc chuẩn (Code Parser).'
          : `${noAiReason} — Hệ thống tự bóc CSV bằng Quy tắc chuẩn (Không có AI hỗ trợ rà ghi chú).`,
      };
    }

    // 3. PDF và ảnh (multimodal Vision AI)
    const isPdf = ext === 'pdf' || mimeType === 'application/pdf';
    if (isPdf || ['png', 'jpg', 'jpeg', 'webp'].includes(ext || '') || mimeType.startsWith('image/')) {
      const outcome = await this.aiVisionStrategy.parseImageBuffer(buffer, visionMimeType(buffer, ext, isPdf ? 'application/pdf' : mimeType), partnerName, partnerId);
      return {
        items: outcome.items,
        surcharges: outcome.surcharges ?? [],
        countryZones: [],
        sheetCatalog: [],
        ingestionMode: outcome.aiUsed ? 'AI_VISION' : 'AI_UNAVAILABLE',
        aiUsed: outcome.aiUsed,
        aiStatus: outcome.aiStatus,
        aiWarning: outcome.aiWarning,
        effectiveFromHint: outcome.effectiveFromHint,
        validatorFindings: this.gapFindings(outcome.items),
      };
    }

    throw new BadRequestException(
      `Định dạng file '.${ext || 'unknown'}' chưa được hỗ trợ. Vui lòng tải lên .xlsx, .xls, .csv, .pdf hoặc ảnh (.png, .jpg).`,
    );
  }
}
