export type FuelStatus = 'INCLUDED' | 'EXCL' | 'UNKNOWN';
export type BatchStatus =
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'ACTIVE'
  | 'SCHEDULED'
  | 'SUPERSEDED'
  | 'REJECTED'
  | 'AI_UNAVAILABLE';
export type ReplaceMode = 'REPLACE_SAME' | 'REPLACE_ALL' | 'KEEP_OLD';
export type IngestionMode = 'HYBRID_EXCEL_AI' | 'AI_VISION' | 'RULE_ONLY_NO_AI' | 'AI_UNAVAILABLE';
export type AiHealthStatus =
  | 'READY'
  | 'MISSING_KEY'
  | 'AUTH_ERROR'
  | 'QUOTA_EXCEEDED'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR';

export type AiProviderId = 'gemini' | 'openai' | 'anthropic';

export interface AiProviderInfo {
  id: AiProviderId;
  label: string;
  model: string;
  keyHint: string;
  configured: boolean;
  maskedKey: string | null;
}

export interface AiConfigStatus {
  /** Công tắc AI của máy chủ; false = không gửi gì ra ngoài dù đã có key */
  enabled?: boolean;
  configured: boolean;
  provider: AiProviderId;
  providers: AiProviderInfo[];
  model: string;
  maskedKey: string | null;
  source: 'ENV' | 'SERVER_CONFIG' | 'NONE';
  lastStatus: AiHealthStatus;
  lastErrorMessage: string | null;
  lastCheckedAt: string | null;
  fallbackModeLabel: string;
}

export interface ReadinessResponse {
  status: string;
  service: string;
  /** Chỉ có khi nhân viên đã đăng nhập */
  rates_in_db?: number;
  batches_in_db?: number;
}

export interface BatchItem {
  id: string;
  batch_code: string;
  version_number?: number;
  superseded_by_batch_id?: string | null;
  batch_status: BatchStatus | string;
  /** Máy chủ đang ghi bảng này (vừa nạp / đang đọc lại): INGESTING lúc này là "đang lưu", không phải "bị đứt" */
  saving?: boolean;
  ingestion_mode?: IngestionMode | string;
  ai_used?: boolean;
  ai_status?: string;
  ai_warning?: string | null;
  applied_skill_code?: string | null;
  applied_skill_summary?: string | null;
  effective_from?: string | null;
  effective_to?: string | null;
  effective_note?: string | null;
  total_rows_extracted: number;
  /** Câu bắt buộc còn mở, máy chủ đếm (cùng cách đếm với màn hội thoại và cổng chặn duyệt) */
  open_question_count?: number;
  valid_rows_count: number;
  warning_rows_count: number;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  p0_handoff_id?: string | null;
  partner_name: string;
  partner_id: string;
  source_filename?: string;
  file_sha256: string;
  received_at: string;
}

export interface CandidateItem {
  id: string;
  batch_id: string;
  partner_id: string;
  service_code: string;
  service_name: string;
  region_code: string;
  dest_zone: string;
  weight_from: number;
  weight_to: number;
  /** Cỡ nấc của giá "cộng thêm theo nấc" (kg) */
  weight_step?: number | null;
  min_billable_weight?: number | null;
  rate_unit?: 'PER_SHIPMENT' | 'PER_KG' | string;
  currency?: string;
  base_rate: number;
  fuel_status: FuelStatus | string;
  fuel_rate_percent?: number | null;
  vat_status?: string;
  vat_rate_percent?: number | null;
  baseline_allin_rate?: number | null;
  source_sheet_name: string;
  source_cell_address: string;
  source_row_index: number;
  source_col_index: number;
  source_bounding_box?: string | null;
  provenance_type?: string;
  dim_divisor?: number | null;
  rule_check_status: 'VALID' | 'WARNING' | 'ERROR' | string;
  rule_violation_reasons?: string[] | string | null;
  footnote_text?: string | null;
  raw_text_value?: string | null;
}

export interface BatchItemsResponse {
  batchId: string;
  total: number;
  items: CandidateItem[];
}

export interface SheetPreviewResponse {
  is_spreadsheet: boolean;
  sheet_name: string;
  target_cell: string;
  file_sha256: string;
  source_filename: string;
  message?: string;
  col_headers: Array<{ colIndex: number; colLetter: string }>;
  rows: Array<{
    rowNumber: number;
    cells: Array<{ address: string; value: string; isTarget: boolean }>;
  }>;
}

export interface CandidateEditLog {
  id: string;
  itemId: string;
  batchId: string;
  editedBy: string;
  fieldName: string;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  editedAt: string;
}

export interface UploadResponse {
  status: string;
  isDuplicate: boolean;
  /** File trùng mà người nạp chọn nhà cung cấp khác: hệ thống giữ nhà cung cấp của lần nạp trước */
  partnerIgnored?: { requested: string; kept: string } | null;
  batchId: string;
  batchCode: string;
  batchStatus: string;
  ingestionMode?: IngestionMode;
  aiUsed?: boolean;
  aiStatus?: string;
  aiWarning?: string | null;
  totalRows: number;
  validRows: number;
  warningRows: number;
  fileSha256: string;
  partnerId: string;
  partnerName: string;
  filename: string;
  message: string;
  /** Đọc lại file: số chỗ sửa tay / phụ phí đã duyệt giữ được, và những chỗ không áp lại được */
  carriedEdits?: number;
  skippedEdits?: string[];
  /** null = lần này không gọi AI */
  aiRun?: AiRunRecord | null;
  aiRuns?: AiRunRecord[];
}

export interface ImportModelOption {
  id: string;
  label: string;
  tier: string;
  inputUsd: number | null;
  outputUsd: number | null;
}

export interface AiRunRecord {
  at: string;
  model: string;
  /** false = chạy thử, không ghi vào bảng giá */
  applied: boolean;
  calls: number;
  failedCalls: number;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  /** null = chưa tính được, không phải miễn phí */
  costUsd: number | null;
  status: string;
  sheetsRead: number;
  sheetsFailed: number;
  aiRules: number;
  totalRows: number;
  blockerFindings: number;
  otherFindings: number;
}

export interface RateItem {
  id: string;
  partner_id: string;
  partner_name: string;
  carrier_code?: string;
  service_code: string;
  service_name: string;
  region: string;
  dest_zone: string;
  weight_kg: number;
  /** Cỡ nấc của giá "cộng thêm theo nấc" (kg) */
  weight_step?: number | null;
  min_billable_weight?: number | null;
  rate_unit?: 'PER_SHIPMENT' | 'PER_KG' | string;
  currency?: string;
  base_rate: number;
  fuel_status: FuelStatus | string;
  /** Mức % PPXD đã cộng khi giá gốc chưa gồm PPXD */
  fuel_rate_percent?: number | null;
  vat_status?: string | null;
  vat_rate_percent?: number | null;
  baseline_allin?: number | null;
  /** Đơn giá gồm PPXD + VAT; null khi thiếu thông tin (xem allin_lock_reason) */
  unit_allin?: number | null;
  allin_lock_reason?: string | null;
  provenance?: {
    type?: string;
    sheet_name?: string;
    cell_address?: string;
  };
}

/** GET /api/v1/rates/page: một trang của "Bảng giá đang dùng", lọc ở máy chủ */
export interface RatesPageResponse {
  items: RateItem[];
  /** Số dòng sau khi lọc (tuyến, phí giao nội địa, chữ tìm) */
  total: number;
  offset: number;
  limit: number;
  /** Số dòng phí giao nội địa của tuyến đang chọn (trước khi tìm) */
  local_count: number;
  /** Các tuyến đang có giá */
  regions: string[];
}

/** GET /api/v1/rates/export: mọi dòng đã lọc, chỉ các cột file CSV dùng */
export type RateExportItem = Pick<
  RateItem,
  | 'id' | 'partner_name' | 'service_name' | 'region' | 'dest_zone' | 'weight_kg' | 'weight_step' | 'rate_unit' | 'currency'
  | 'base_rate' | 'fuel_status' | 'fuel_rate_percent' | 'vat_status' | 'vat_rate_percent' | 'unit_allin' | 'allin_lock_reason' | 'provenance'
>;

export interface ActiveMandatoryFeeItem {
  id: string;
  partner_id: string;
  partner_name: string;
  service_code: string | null;
  commodity_code: string | null;
  commodity_name_vi: string | null;
  target_region: string;
  surcharge_amount: number;
  surcharge_unit: string;
  currency?: string;
  source_sheet_name: string | null;
  source_row_index: number | null;
  notes: string | null;
}

export interface ExcelSheetAiInsight {
  sheet_name: string;
  sheet_role: 'RATE_TABLE' | 'SURCHARGE_TABLE' | 'COUNTRY_ZONE' | 'GUIDE_OR_META' | string;
  carrier_detected: string;
  direction: 'EXPORT' | 'IMPORT' | 'BOTH' | 'UNKNOWN' | string;
  fuel_status: 'INCLUDED' | 'EXCL' | 'UNKNOWN' | string;
  vat_status: 'INCLUDED' | 'EXCL' | 'UNKNOWN' | string;
  vat_percent: number | null;
  dim_divisor_hint: string | null;
  effective_date_hint: string | null;
  missed_table_alert: string | null;
  extracted_rules: Array<{
    rule_category: string;
    charge_scope: string;
    name_vi: string;
    amount: number | null;
    unit: string;
    currency?: string;
    target_region: string;
    source_cell_or_row: string;
    condition_summary: string;
  }>;
  ai_notes: string;
}

export interface BatchSummaryResponse {
  guidance_used?: Array<{ id: string; title: string; version: number; scope: string }>;
  /** true khi bản này được đọc bằng bộ đọc cũ hơn bản hiện tại */
  reader_outdated?: boolean;
  batch_id: string;
  batch_code: string;
  batch_status: string;
  effective_from: string | null;
  effective_note: string | null;
  country_zones_count: number;
  variant_breakdown: Array<{
    service_group: string;
    sheet_name: string;
    rows_count: number;
    weight_range: string;
    rate_unit: string;
    fuel_unknown_count: number;
    vat_unknown_count: number;
  }>;
  component_checklist: Array<{
    code: string;
    label_vi: string;
    status: 'INCLUDED' | 'EXCLUDED' | 'UNKNOWN';
    summary: string;
    provenance?: string;
  }>;
  mandatory_surcharges: Array<{
    id: string;
    rule_category?: string;
    charge_scope?: string;
    commodity_code: string | null;
    commodity_name_vi: string | null;
    target_region: string;
    surcharge_amount: number;
    surcharge_unit: string;
    currency?: string;
    min_surcharge_amount?: number | null;
    tiers_json?: string | null;
    rule_status: string;
    /** false = "duyệt khi cần": chưa duyệt vẫn chốt được bảng */
    blocks_approval?: boolean;
    source_sheet_name: string | null;
    source_row_index: number | null;
    notes: string | null;
  }>;
  remote_zip_groups?: Array<{
    source_sheet_name: string;
    zone_type: string;
    rule_status: string;
    surcharge_amount: number;
    surcharge_unit: string;
    currency?: string;
    zip_count: number;
  }>;
  sheet_catalog?: Array<{
    sheetIndex: number;
    sheetName: string;
    category: string;
    extractedItems: number;
    extractedRules: number;
    reconciliationNote?: string;
    mergedEmptyCells?: string[];
  }>;
  china_service_areas: Array<{
    country_name: string;
    zone_code: string;
    service_area: string;
  }>;
  ai_insights?: ExcelSheetAiInsight[];
  validator_findings?: Array<{
    code: string;
    severity: 'BLOCKER' | 'WARNING' | 'INFO' | string;
    sheetName: string;
    cellAddress: string;
    titleVi: string;
    detailVi: string;
    key: string;
    reviewed: boolean;
    /** Xong vì đã trả lời ở bước 1, không hoàn tác ở danh sách cần kiểm. */
    answered: boolean;
    /** Chưa xử lý thì máy chủ không cho chốt duyệt. */
    must_confirm: boolean;
    /** Số liệu đi kèm (vd. giá giảm cục bộ: weight, rate, prevCell, prevWeight, floorRate, delta) */
    meta?: Record<string, unknown>;
  }>;
}

export interface RegionServiceOption {
  service_code: string;
  service_name: string;
  partner_id: string;
  carrier_code?: string;
  dest_zone?: string;
  source_sheet_name?: string;
  currency?: string;
  batch_id?: string;
}

export interface RegionsServicesResponse {
  is_preview?: boolean;
  batch_id?: string | null;
  regions: string[];
  services_by_region: Record<string, RegionServiceOption[]>;
}

export interface ExcelNoteItem {
  id?: string;
  partner_id?: string;
  category: string;
  charge_scope?: string;
  title: string;
  amount: number | null;
  /** Mức tối thiểu file ghi kèm (VD "tối thiểu 300.000đ") */
  min_amount?: number | null;
  unit: string;
  currency?: string;
  target_region?: string;
  source_sheet_name?: string | null;
  source_sheet?: string | null;
  source_row_index?: number | null;
  source_row?: number | null;
  notes: string | null;
  rule_status?: string;
  is_ai_extracted: boolean;
}

export interface QuoteBreakdownItem {
  /** Bản lưu báo giá giữ nguyên tên trường của máy tính giá; API tính giá trả label_vi */
  labelVi?: string;
  code: string;
  label_vi: string;
  amount: number;
  status: 'CHARGED' | 'INCLUDED' | 'EXCLUDED' | 'UNKNOWN' | string;
  confidence?: 'FROM_FILE' | 'INFERRED_AI' | 'OPS_CONFIRMED';
  source_ref?: string | null;
  notes?: string;
}

export interface QuoteResult {
  snapshot_code?: string;
  p0_handoff_id?: string | null;
  is_preview_unconfirmed?: boolean;
  partner_id: string;
  partner_name: string;
  service_code: string;
  service_name: string;
  region: string;
  currency?: string;
  weight_kg: number;
  dim_weight_kg?: number;
  chargeable_weight_kg?: number;
  level1_raw_rate: number;
  level2_baseline_allin?: number | null;
  level3_final_allin?: number | null;
  markup_percent?: number;
  sell_price?: number | null;
  /** Có khi phiếu có phí nhập tay: tổng tiền phí, VAT của phí, phần "chi hộ" (không cộng lời, gồm VAT của nó) */
  manual_fee_totals?: { amount: number; vat: number; pass_through: number; pass_through_vat: number };
  fuel_status: FuelStatus | string;
  quote_status?: 'QUOTABLE' | 'QUOTABLE_WITH_ASSUMPTIONS' | 'BLOCKED';
  confidence?: 'FROM_FILE' | 'INFERRED_AI' | 'OPS_CONFIRMED';
  is_quotable: boolean;
  unquotable_reason?: string;
  assumptions?: Array<{
    code: string;
    message_vi: string;
    price_impact: 'RAISES' | 'LOWERS' | 'NEUTRAL' | 'UNKNOWN' | string;
    source_ref?: string | null;
  }>;
  may_incur?: Array<{
    code: string;
    name_vi: string;
    amount: number | null;
    currency: string;
    unit: string;
    source_ref: string;
    notes?: string | null;
  }>;
  breakdown: QuoteBreakdownItem[];
  excel_notes?: ExcelNoteItem[];
}

export interface SmartQueryResponse {
  parsed_intent: {
    country: string | null;
    region: string | null;
    weight_kg: number | null;
    top_n: number;
    group_by_partner: boolean;
    carrier_filter: string | null;
    service_variant: 'DOC' | 'PKG' | null;
    commodity_hint: string | null;
    parsed_by: 'AI' | 'RULE_FALLBACK' | string;
    intent_summary: string;
    effective_weight_kg: number;
    matched_zones: string[];
  };
  total_candidates: number;
  total_quotable: number;
  /** Loại hàng đã lọc theo câu hỏi ("Mỹ phẩm"); null khi không lọc */
  goods_filter?: string[] | null;
  /** Bảng đã duyệt nhưng "Chờ hiệu lực" phủ ngày gửi tương lai: chưa dùng để báo giá */
  scheduled_tables?: Array<{ partner_name: string | null; effective_from: string }>;
  options: Array<{
    partner_id: string;
    partner_name: string;
    service_code: string;
    service_name: string;
    dest_zone: string;
    region: string;
    currency?: string;
    chargeable_weight_kg: number;
    level1_raw_rate: number;
    level2_baseline_allin: number | null;
    level3_final_allin: number | null;
    sell_price: number | null;
    fuel_status: string;
    is_quotable: boolean;
    unquotable_reason: string | null;
    sheet_name?: string;
    cell_address?: string;
    excel_notes?: ExcelNoteItem[];
    warnings?: string[];
  }>;
}

export interface CountryZoneItem {
  id: string;
  partnerId: string;
  carrierCode: string;
  serviceName?: string | null;
  countryName: string;
  countryCode?: string | null;
  zoneCode: string;
  sourceSheetName: string;
  /** Tên đại lý của file chứa bảng zone (chỉ bảng đang áp dụng) */
  partnerName?: string;
}

export interface CommodityRuleItem {
  partner_id: string;
  charge_scope?: string;
  target_region?: string;
  commodity_code: string | null;
  commodity_name_vi: string | null;
  /** Khóa loại hàng (mã + tên) cho So sánh giá */
  goods_key?: string | null;
  surcharge_amount: number;
  surcharge_unit: string;
  currency?: string;
  tiers_json?: string | null;
  /** Chỉ có ở danh sách cho Sales không xem giá vốn (không có đơn vị): phải nhập số món / chai / cái */
  needs_item_count?: boolean;
  rule_status?: string;
  source_sheet_name?: string | null;
  notes?: string | null;
}

export interface FxRateConfigItem {
  id: string;
  currency: string;
  rate_to_vnd: number;
  is_active: boolean;
  updated_by?: string | null;
  updated_at?: string | null;
}

export interface BatchSheetSummary {
  sheetName: string;
  total: number;
  validCount: number;
  warningCount: number;
  cellWarningCount?: number;
  errorCount: number;
}

export interface BatchItemDiff {
  previousRate: number | null;
  diffAmount: number;
  diffPercent: number;
  changeType: 'UP' | 'DOWN' | 'SAME' | 'NEW';
}

export interface BatchDiffResponse {
  baselineBatchCode: string | null;
  baselineVersion?: number;
  diffs: Record<string, BatchItemDiff>;
}

export interface CompareQuoteOption {
  /** Người không xem giá vốn: mã máy chủ đưa để lưu phiếu thay cho mã dịch vụ (các trường giá vốn, nhà cung cấp không có) */
  option_ref?: string | null;
  partner_id?: string;
  partner_name?: string;
  service_code?: string;
  service_name: string;
  /** Máy chủ tính từ tên sheet (Sales không nhận tên sheet) */
  transport_mode?: 'AIR' | 'SEA' | 'ROAD';
  dest_zone: string;
  region: string;
  currency: string;
  chargeable_weight_kg: number;
  level1_raw_rate?: number;
  level2_baseline_allin?: number | null;
  level3_final_allin?: number | null;
  markup_percent?: number;
  sell_price?: number | null;
  fuel_status: string;
  /** "Gồm VAT 8%", "Chưa gồm VAT"…; null khi chưa rõ */
  vat_note?: string | null;
  is_quotable: boolean;
  unquotable_reason: string | null;
  sheet_name?: string;
  cell_address?: string;
  /** Gồm cả những khoản file có mà giá chưa tính */
  assumptions?: Array<{ code: string; messageVi: string }>;
  /** Máy chủ quyết định; khác null thì không được gửi khách */
  export_block_reason: string | null;
  /** Tin nhắn gửi khách do máy chủ dựng; null khi bị chặn */
  customer_message: string | null;
  /** Ngày hết hạn bảng giá đại lý (YYYY-MM-DD) */
  price_list_valid_to?: string | null;
  /** Nơi nhận hàng (TP.HCM, Hà Nội) nếu nhận ra được */
  origin?: string | null;
}

export interface CompareQuotesResponse {
  target_date: string;
  matched_zones: string[];
  markup_percent?: number;
  total_options: number;
  options: CompareQuoteOption[];
}

export interface QuoteSnapshotItem {
  /** Báo giá thử từ bảng chưa duyệt: không gửi khách */
  is_preview?: boolean;
  /** Khách nhận báo giá (null = khách lẻ) và tên khách lúc lập phiếu */
  customer_id?: string | null;
  customer_name?: string | null;
  /** Tên đăng nhập người lập phiếu (phiếu cũ trước khi có đăng nhập: null) */
  created_by?: string | null;
  /** Tên hiển thị của người lập, để in "Người lập" trên phiếu */
  created_by_name?: string | null;
  id: string;
  snapshot_code: string;
  partner_id?: string;
  /** Tên dịch vụ như trong bảng giá; chỉ màn nội bộ có (Sales không nhận) */
  service_name?: string | null;
  service_code?: string;
  region: string;
  actual_weight_kg: number;
  chargeable_weight_kg: number;
  level1_raw_rate?: number;
  level2_baseline?: number | null;
  level3_final: number | null;
  /** null = không xác định được */
  currency: string | null;
  /** null = báo được, hoặc bản lưu cũ không ghi lý do */
  unquotable_reason: string | null;
  is_quotable: boolean;
  p0_handoff_id?: string | null;
  breakdown?: QuoteBreakdownItem[];
  /** Thông tin người dùng đã nhập khi tính giá. */
  request_payload?: Record<string, unknown>;
  /** Máy chủ quyết định; khác null thì không được gửi khách */
  export_block_reason: string | null;
  /** Nội dung được phép gửi khách (máy chủ dựng, không có tên đại lý hay mã nội bộ); null khi bị chặn. */
  customer_view: {
    service_name: string;
    area_note?: string | null;
    delivery_time: string | null;
    total: number | null;
    lines: Array<{ label: string; amount: number | null; note: string | null }>;
    /** Phiếu lưu trước 16/12/2026 không có các trường dưới */
    destination_country?: string | null;
    origin?: string | null;
    valid_until?: string | null;
    extra_costs_possible?: boolean;
    /** Tổng đã gồm VAT chưa theo dòng VAT đã tính (máy chủ cũ không gửi) */
    vat_included?: boolean | null;
  } | null;
  created_at: string;
}

export interface FuelSurchargeRuleItem {
  id: string;
  partner_id: string;
  account_code: string | null;
  service_code: string | null;
  target_region: string;
  surcharge_amount: number;
  surcharge_unit: string;
  combination_mode: 'UNRESOLVED' | 'OVERRIDE' | 'ADDITIVE' | 'EXCLUSIVE' | string;
  rule_status: 'PENDING_REVIEW' | 'APPROVED' | 'ACTIVE' | 'HOLD' | 'SUPERSEDED' | string;
  version: number;
  superseded_by_id: string | null;
  effective_from: string | null;
  effective_to: string | null;
  confirmation_channel: 'FILE' | 'EMAIL' | 'ZALO' | 'NOTICE' | string | null;
  confirmation_ref: string | null;
  evidence_notes: string | null;
  verified_by: string | null;
  verified_at: string | null;
  activated_by: string | null;
  activated_at: string | null;
  created_at: string | null;
}

export interface ToastNotice {
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface ClarificationSuggestedOption {
  label: string;
  value: string;
  action: string;
  payload: Record<string, unknown>;
  /** Câu trả lời có sẵn của đại lý: người duyệt vẫn phải xác nhận */
  suggested?: boolean;
}

/** Một câu trả lời trong lần trả lời nhiều câu */
export interface RuleAnswer {
  question_id: string;
  selected_option_value?: string;
  /** Câu không có lựa chọn sẵn (mức % VAT/PPXD) */
  payload?: Record<string, unknown>;
}

export interface SheetRuleQuestion {
  id: string;
  kind: string;
  question_vi: string;
  context_vi: string | null;
  status: string;
  answer_raw: string | null;
  answered_at: string | null;
  chosen_value: string | null;
  options: ClarificationSuggestedOption[];
}

export type SheetRuleStatus = 'OPEN' | 'WAITING_SUPPLIER' | 'DONE';

export interface SheetRuleEntry {
  sheet: string;
  is_new: boolean;
  locked: boolean;
  status: SheetRuleStatus;
  open_count: number;
  questions: SheetRuleQuestion[];
  copy_from: { sheet: string; answers: RuleAnswer[] } | null;
}

/** Quy tắc tính giá theo từng sheet (GET …/sheet-rules) */
export interface SheetRulesView {
  editable: boolean;
  total: number;
  done: number;
  waiting: number;
  locked: number;
  suggested_answers: RuleAnswer[];
  source_label: string | null;
  sheets: SheetRuleEntry[];
}

export interface ClarificationQuestionItem {
  id: string;
  batch_id: string;
  question_key: string;
  category: string;
  severity: 'BLOCKER' | 'RECOMMENDED' | 'INFO';
  target_sheet: string | null;
  target_cell_or_ref: string | null;
  related_rule_id: string | null;
  question_vi: string;
  context_vi: string | null;
  suggested_options: ClarificationSuggestedOption[];
  status: 'OPEN' | 'ANSWERED' | 'SKIPPED' | 'AUTO_RESOLVED_BY_SKILL';
  answer_raw: string | null;
  answer_payload: Record<string, unknown> | null;
  answered_by: string | null;
  answered_at: string | null;
  save_to_skill: boolean;
}

export interface BatchClarificationsResponse {
  batch_id: string;
  batch_code: string;
  batch_status: string;
  partner_id: string;
  partner_name: string;
  applied_skill: {
    skill_id: string | null;
    skill_code: string;
    summary: string | null;
  } | null;
  summary: {
    total: number;
    open: number;
    blocker_open: number;
    answered: number;
    auto_resolved: number;
    ready_to_approve: boolean;
  };
  questions: ClarificationQuestionItem[];
}

export interface PartnerSkillItem {
  id: string;
  partner_id: string;
  partner_name: string;
  skill_code: string;
  version: number;
  status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED';
  source_batch_id: string | null;
  sheet_signature: string[];
  defaults: {
    vatStatus: string;
    vatRatePercent: number | null;
    fuelStatus: string;
    fuelRatePercent: number | null;
    currency: string;
    dimDivisor: number;
  };
  sheet_overrides: Array<{
    sheetName: string;
    carrierCode: string | null;
    fuelStatus: string;
    fuelRatePercent: number | null;
    vatStatus: string;
    vatRatePercent: number | null;
    /** Có khi mục được giữ lại từ ghi nhớ trước lúc gộp: mã ghi nhớ nơi nó được học */
    keptFrom?: string;
  }>;
  surcharge_templates: Array<{
    ruleCategory: string;
    chargeScope: string;
    targetRegion: string;
    commodityCode: string | null;
    commodityNameVi: string | null;
    surchargeAmount: number;
    surchargeUnit: string;
    ruleStatus: string;
    sourceSheetName: string | null;
    /** Có khi mục được giữ lại từ ghi nhớ trước lúc gộp: mã ghi nhớ nơi nó được học */
    keptFrom?: string;
  }>;
  qa_history: Array<{
    questionKey: string;
    category: string;
    targetSheet: string | null;
    questionVi: string;
    answerRaw: string | null;
    answeredAt: string | null;
    /** Có khi mục được giữ lại từ ghi nhớ trước lúc gộp: mã ghi nhớ nơi nó được học */
    keptFrom?: string;
  }>;
  skill_markdown: string;
  applied_count: number;
  last_applied_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface UploadJob {
  id: string;
  filename: string;
  /** Cùng nội dung file thì cùng mã: biết lần nạp sau đã thay lần lỗi trước */
  file_sha256?: string;
  status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED';
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  result: UploadResponse | null;
}

/** Việc còn chặn duyệt; cùng danh sách máy chủ kiểm khi bấm Duyệt */
export interface ApprovalBlocker {
  code: 'NO_ROWS' | 'ERROR_ROWS' | 'REMOTE_ZIPS' | 'SURCHARGE_RULES' | 'OPEN_QUESTIONS' | 'UNVERIFIED_TAX' | 'TAX_ON_HOLD' | 'UNCONFIRMED_FINDINGS';
  count: number;
  message: string;
  /** Chỉ với UNVERIFIED_TAX: số dòng thiếu PPXD, số dòng thiếu VAT */
  tax?: { fuel_rows: number; vat_rows: number };
}

export interface AssistantDiffCounts {
  baseline_batch_code: string;
  baseline_version: number;
  same: number;
  down: number;
  up: number;
  up_strong: number;
  added: number;
  removed: number;
  currency_changed: number;
  strong_threshold_percent: number;
}

/** Tóm tắt cho trợ lý bảng giá */
export interface AssistantReading {
  /** AI_VISION: ảnh/PDF, giá do AI đọc (máy chủ cũ không gửi) */
  ingestion_mode?: IngestionMode | null;
  ai_used: boolean;
  ai_status: string;
  ai_sheets: number;
  ai_failed_sheets: string[];
  /** AI được đọc bao nhiêu mỗi sheet; null = bản đọc cũ chưa ghi */
  ai_coverage?: AiSheetCoverage[] | null;
  ai_suggested_fees: number;
  ai_questions: number;
  /** Trong ai_questions, số câu bắt buộc phải trả lời (máy chủ cũ không gửi: coi như 0) */
  ai_required_questions?: number;
  skill_code: string | null;
  skill_summary: string | null;
}

export interface AssistantSummary {
  batch_id: string;
  batch_code: string;
  version_number: number;
  batch_status: string;
  partner_name: string | null;
  source_filename: string | null;
  total_items: number;
  sheet_count: number;
  effective_from: string | null;
  effective_to: string | null;
  blockers: ApprovalBlocker[];
  ready_to_approve: boolean;
  autofilled_answers: number;
  /** File này được đọc thế nào (hệ thống / hệ thống + AI) và có dùng skill của đại lý không */
  reading?: AssistantReading;
  /** null: đại lý chưa có bản nào để so */
  diff: AssistantDiffCounts | null;
}

export interface ExpiringTable {
  batch_id: string;
  batch_code: string;
  partner_name: string | null;
  source_filename: string | null;
  effective_to: string;
  expired: boolean;
  days_left: number;
  /** Bảng hẹn ngày sẽ thay bảng này ngay hôm sau ngày hết hạn (máy chủ cũ không gửi) */
  successor?: { batch_id: string; batch_code: string; effective_from: string; source_filename: string | null } | null;
}

/** Basic All-in của một dịch vụ trong bảng giá (giá vốn): cước gốc + PPXD + phụ phí bắt buộc đã duyệt + VAT */
export interface BasicAllinView {
  services: Array<{ service_code: string; sheet: string; service_name: string; dest_zone: string; region: string; rows: number }>;
  selected: string | null;
  currency: string | null;
  rows: Array<{
    weight_label: string;
    base: number | null;
    fuel: number | null;
    other: number | null;
    vat: number | null;
    allin: number | null;
    lock_reason: string | null;
    cell: string | null;
  }>;
  fees_used: string[];
  fees_pending: number;
}

/** Phần một sheet đã gửi cho AI (code luôn đọc đủ các ô giá) */
export interface AiSheetCoverage {
  sheet: string;
  rowsTotal: number;
  rowsSent: number;
  /** null: sheet mã vùng/ZIP lớn, chỉ gửi dòng mẫu */
  noteRowsTotal: number | null;
  noteRowsSent: number | null;
  cutCells: number;
  compacted: boolean;
  failed: boolean;
}
