export type FuelStatus = 'INCLUDED' | 'EXCL' | 'UNKNOWN';
export type RuleCheckStatus = 'VALID' | 'WARNING' | 'ERROR';
export type ProvenanceType = 'EXCEL_CELL' | 'CSV_ROW' | 'PDF_PAGE' | 'IMAGE_BBOX';

export interface DataProvenance {
  type: ProvenanceType;
  fileName: string;
  sheetName?: string;
  sheetIndex?: number;
  cellAddress?: string;
  rowIndex?: number;
  colIndex?: number;
  pageNumber?: number;
  boundingBox?: [number, number, number, number]; // [ymin, xmin, ymax, xmax]
  rawValue?: string;
  footnote?: string;
}

export interface CandidateItemModel {
  id: string;
  batchId: string;
  receiptId?: string;
  rowSequence: number;
  partnerId: string;
  carrierCode?: string;
  serviceCode: string;
  serviceName: string;
  serviceType: string;
  regionCode: string;
  destZone: string;
  weightFrom: number;
  weightTo: number;
  weightStep: number;
  minBillableWeight?: number | null;
  rateUnit: string;
  currency: string;
  baseRate: number;
  fuelStatus: FuelStatus;
  fuelRatePercent?: number;
  vatStatus: string;
  vatRatePercent?: number | null;
  dimDivisor: number;
  baselineAllinRate?: number;
  provenance: DataProvenance;
  ruleCheckStatus: RuleCheckStatus;
  ruleViolationReasons: string[];
}

export type QuoteConfidence = 'FROM_FILE' | 'INFERRED_AI' | 'OPS_CONFIRMED';
export type QuoteStatus = 'QUOTABLE' | 'QUOTABLE_WITH_ASSUMPTIONS' | 'BLOCKED';
export type CliffPolicy = 'LITERAL' | 'FLOOR_AT_PREV_BAND';

export interface QuoteAssumption {
  code: string;
  messageVi: string;
  priceImpact: 'RAISES' | 'LOWERS' | 'NEUTRAL' | 'UNKNOWN';
  sourceRef?: string;
}

export interface MayIncurFee {
  code: string;
  nameVi: string;
  amount: number | null;
  currency: string;
  unit: string;
  sourceRef: string;
  notes?: string;
}

export interface PriceBreakdownItem {
  code: string;
  labelVi: string;
  amount: number;
  status: 'CHARGED' | 'INCLUDED' | 'EXCLUDED' | 'UNKNOWN';
  confidence?: QuoteConfidence;
  sourceRef?: string;
  notes?: string;
}

export interface QuoteRequestModel {
  partnerId?: string;
  batchId?: string;
  serviceCode: string;
  region: string;
  countryHint?: string;
  weightKg: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  commodityCode?: string;
  /** Tên loại hàng để in trong lý do bị chặn; thiếu thì in mã */
  commodityLabel?: string;
  itemCount?: number;
  /** Số kiện trong lô; thiếu thì tính 1 kiện và nói rõ trên báo giá */
  packageCount?: number;
  destinationZip?: string;
  requireVat?: boolean;
  shipDate?: string;
  cliffPolicy?: CliffPolicy;
}

export interface PricingRuleScope {
  partnerId?: string;
  receiptId?: string | null;
  serviceCode?: string | null;
  targetRegion?: string;
  sourceSheetName?: string;
  tiersJson?: string | null;
}

export interface MandatoryFeeModel extends PricingRuleScope {
  ruleCategory?: string;
  ruleStatus?: string;
  combinationMode?: string;
  commodityCode: string;
  commodityNameVi: string;
  targetRegion: string;
  surchargeAmount: number;
  /** Người duyệt đổi được đơn vị trên màn (theo món / theo kiện), DB truyền thẳng chuỗi tới đây */
  surchargeUnit: 'PER_KG' | 'PER_SHIPMENT' | 'PERCENT' | 'PER_ITEM' | 'PER_PACKAGE' | 'NOTE_ONLY' | 'UNKNOWN_AMOUNT';
  minSurchargeAmount?: number | null;
  /** Loại tiền của mức phí; không có thì coi là VND như trước. */
  currency?: string;
  sourceSheetName?: string;
  sourceRowIndex?: number;
  notes?: string;
}

export interface QuoteResponseModel {
  partnerId: string;
  partnerName: string;
  serviceCode: string;
  serviceName: string;
  region: string;
  currency: string;
  weightKg: number;
  dimWeightKg?: number;
  chargeableWeightKg: number;
  level1RawRate: number;
  level2BaselineAllin?: number;
  level3FinalAllin?: number;
  /** Tỷ lệ VAT đã cộng vào giá (chỉ khi có dòng VAT tính theo %); phí nhập tay cộng theo đúng tỷ lệ này */
  appliedVatPercent?: number;
  fuelStatus: FuelStatus;
  quoteStatus: QuoteStatus;
  confidence: QuoteConfidence;
  isQuotable: boolean;
  unquotableReason?: string;
  assumptions: QuoteAssumption[];
  mayIncur: MayIncurFee[];
  breakdown: PriceBreakdownItem[];
  provenance: DataProvenance;
}

export interface SurchargeCommodityModel extends PricingRuleScope {
  partnerId: string;
  commodityCode: string;
  commodityNameVi: string;
  surchargeAmount: number;
  surchargeUnit: 'PER_KG' | 'PER_SHIPMENT' | 'PER_ITEM' | 'PER_PACKAGE' | 'MANUAL_CHECK_CASE' | 'PERCENT';
  currency?: string;
  minSurchargeAmount?: number | null;
  tiersJson?: string | null;
  sourceSheetName?: string;
  notes?: string;
}

export interface RemoteZipcodeModel extends PricingRuleScope {
  zipcode: string;
  zoneType: string; // REMOTE | DAS | METRO | REMOTE_1..4 | REMOTE_CHECK_CASE | REMOTE_NEEDS_FEE | DAS_NEEDS_FEE
  surchargeAmount: number;
  surchargeUnit?: string;
  currency?: string;
  partnerId: string;
  targetRegion?: string;
  /** MAX_PROVISIONAL: ZIP có nhiều mức phí, người duyệt chốt lấy mức cao hơn và ghi giá tạm */
  combinationMode?: string;
}

export interface CalculateQuoteOptions {
  partnerHasRemoteCatalog?: boolean;
  /** Nhóm vùng xa đang giữ lại có chứa ZIP này */
  heldRemoteZones?: string[];
  fxRates?: Record<string, number>;
  exemptFlags?: string[];
  conditionalMayIncur?: MayIncurFee[];
  isOpsConfirmedBatch?: boolean;
  preflightAssumptions?: QuoteAssumption[];
  preflightBlockReason?: string;
  skipRemoteZipCheck?: boolean;
  /**
   * Mọi khoản phụ thu loại hàng mang mã đang chọn, ở bất kỳ trạng thái nào trừ "từ chối": để phân biệt
   * bảng giá không có loại hàng đó với loại hàng có nhưng chưa duyệt. Không truyền thì giữ câu báo cũ.
   */
  commodityOwners?: PricingRuleScope[];
  blockingSheetRules?: Array<PricingRuleScope & {
    ruleCategory: string;
    ruleStatus: string;
    commodityNameVi: string;
    sourceSheetName?: string;
    notes?: string;
  }>;
}
