import { FuelStatus } from '@domain/models';
import { ExcelSheetDigest } from '@infrastructure/ai-gateway/ai-gateway.service';
import { UnreadSheet } from '../../unread-cells';

export interface ExtractedExcelItem {
  partnerId: string;
  partnerName: string;
  carrierCode?: string;
  serviceCode: string;
  serviceName: string;
  regionCode: string;
  destZone: string;
  weightFrom: number;
  weightTo: number;
  minBillableWeight?: number | null;
  /** Hệ số quy đổi thể tích ghi trong file cho đúng khối cột này; trống = file không ghi. */
  dimDivisor?: number;
  rateUnit: 'PER_SHIPMENT' | 'PER_KG' | 'PER_CBM' | 'PER_STEP';
  /** Kích thước một bước của dòng PER_STEP (kg); trống = 0,5. */
  weightStep?: number;
  currency?: string;
  baseRate: number;
  fuelStatus: FuelStatus;
  vatStatus?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  vatRatePercent?: number | null;
  cellAddress: string;
  sheetName: string;
  sheetIndex: number;
  rowIndex: number;
  colIndex: number;
  rawValue: string;
  footnote?: string;
  vatCondition?: string | null;
  fuelSource?: string | null;
  vatSource?: string | null;
  confidence?: 'FROM_FILE' | 'INFERRED_AI' | 'OPS_CONFIRMED';
  sectionChannel?: string | null;
}

export interface ExtractedSurchargeRule {
  partnerId: string;
  ruleCategory:
    | 'MANDATORY_FEE'
    | 'COMMODITY'
    | 'IMPORT_SURCHARGE'
    | 'CONDITION_NOTE'
    | 'REMOTE_ZIPCODE'
    | 'ZIP_ZONE_MAP'
    | 'EXEMPTION'
    | 'LIMIT'
    | 'UNSUPPORTED_RULE';
  chargeScope: 'MANDATORY_BASELINE' | 'SHIPMENT_CONDITIONAL';
  targetRegion: string;
  serviceCode?: string;
  commodityCode?: string;
  commodityNameVi?: string;
  /** Bộ đọc không bao giờ được tự đánh dấu đã duyệt: chỉ có thể giữ lại để người kiểm. */
  ruleStatusOverride?: 'HOLD' | 'NEED_REVIEW';
  /** Chỉ skill đặt: quyết định người đã duyệt cho đúng nội dung này ở file trước */
  carriedDecision?: { ruleStatus: 'APPROVED' | 'HOLD'; verifiedBy: string };
  surchargeAmount: number;
  surchargeUnit: string;
  currency?: string;
  minSurchargeAmount?: number | null;
  tiersJson?: string;
  zipcodePattern?: string;
  zoneType?: string;
  sourceSheetName: string;
  sourceRowIndex: number;
  notes?: string;
}

export interface ExtractedCountryZone {
  partnerId: string;
  carrierCode: string;
  serviceName?: string;
  countryName: string;
  countryCode?: string;
  zoneCode: string;
  sourceSheetName: string;
  sourceRowIndex: number;
}

export interface SheetCatalogEntry {
  sheetIndex: number;
  sheetName: string;
  category: 'RATE_TABLE' | 'ZONE_REMOTE' | 'COUNTRY_ZONE' | 'SURCHARGE' | 'META';
  extractedItems: number;
  extractedRules: number;
  rawNonEmptyRows?: number;
  rawNumericCells?: number;
  mergedEmptyCells?: string[];
  specialTokens?: string[];
  fixedFxHints?: string[];
  reconciliationNote?: string;
  effectiveFromHint?: string;
  effectiveNote?: string;
  aiAnalyzed?: boolean;
  missedTableAlert?: string | null;
  aiNotes?: string | null;
}

export interface SpecialCellMarker {
  sheetName: string;
  cellAddress: string;
  rowIndex: number;
  colIndex: number;
  token: string;
  destZone: string;
  kind: 'OFF' | 'DASH' | 'CHECK_CASE' | 'MERGED_EMPTY' | 'TEXT_RATE';
}

export interface WorkbookParseResult {
  items: ExtractedExcelItem[];
  surcharges: ExtractedSurchargeRule[];
  countryZones: ExtractedCountryZone[];
  sheetCatalog: SheetCatalogEntry[];
  sheetDigests: ExcelSheetDigest[];
  zeroItemGrids?: Record<string, { sheetIndex: number; grid: Record<number, Record<number, { val: string; ref: string }>> }>;
  specialCellMarkers?: SpecialCellMarker[];
  fixedFxHints?: Array<{ sheetName: string; cellAddress: string; rateValue: number; inferredCurrency: string | null; rawText: string }>;
  globalVatPolicy?: { status: 'EXCL' | 'INCLUDED'; rate: number | null; sourceSheet: string; sourceCell: string; quote: string } | null;
  effectiveFromHint?: string;
  effectiveNote?: string;
  /** Ô trông như giá mà bộ đọc không lấy: phải được người xác nhận. */
  unreadCells?: UnreadSheet[];
  /** Ô công thức ra số mà file không lưu kết quả (file chưa được Excel tính lại): bộ đọc thấy ô trống. */
  uncalculatedFormulas?: Array<{ sheetName: string; cells: string[]; count: number }>;
  /** Sheet bị ẩn trong file mà vẫn có giá được đọc: người duyệt phải chọn dùng hay bỏ. */
  hiddenSheets?: Array<{ sheetName: string; priceCount: number }>;
}
