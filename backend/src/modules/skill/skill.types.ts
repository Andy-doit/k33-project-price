export interface SuggestedOption {
  label: string;
  value: string;
  action:
    | 'DROP_PRICE_CELL'
    | 'SET_SHEET_CURRENCY'
    | 'SET_SHEET_DIM'
    | 'SET_EFFECTIVE_DATE'
    | 'SET_FX_RATES'
    | 'SET_FUEL'
    | 'SET_VAT'
    | 'SET_SURCHARGE_AMOUNT'
    | 'REVIEW_RULE'
    | 'HOLD_UNREAD'
    | 'ADD_FLAT_BANDS'
    | 'DROP_SHEET'
    | 'ACK_ALERT'
    | 'SET_WEIGHT_STEP'
    | 'SET_MIN_BILLABLE'
    | 'SET_BILL_LIMIT'
    | 'SET_REMOTE_DUPLICATE'
    | 'HOLD_QUOTE';
  payload: Record<string, unknown>;
  /** Câu trả lời có sẵn của đại lý (data/rule-presets.json): người duyệt vẫn phải xác nhận */
  suggested?: boolean;
}

export interface SkillDefaults {
  vatStatus: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  vatRatePercent: number | null;
  fuelStatus: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  fuelRatePercent: number | null;
  currency: string;
  dimDivisor: number;
}

export interface SkillSheetOverride {
  sheetName: string;
  carrierCode: string | null;
  fuelStatus: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  fuelRatePercent: number | null;
  vatStatus: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  vatRatePercent: number | null;
  /** Mã ghi nhớ nơi mục này được học, khi mục được giữ lại từ ghi nhớ cũ lúc gộp (N63) */
  keptFrom?: string;
}

export interface SkillSurchargeTemplate {
  ruleCategory: string;
  chargeScope: string;
  targetRegion: string;
  commodityCode: string | null;
  commodityNameVi: string | null;
  surchargeAmount: number;
  surchargeUnit: string;
  ruleStatus: string;
  sourceSheetName: string | null;
  /** Khóa theo nội dung file (rule-memory.ts); trùng khít mới được áp lại quyết định */
  sourceKey?: string;
  verifiedBy?: string;
  /** Mã ghi nhớ nơi mục này được học, khi mục được giữ lại từ ghi nhớ cũ lúc gộp (N63) */
  keptFrom?: string;
}

export interface SkillQaEntry {
  questionKey: string;
  category: string;
  targetSheet: string | null;
  questionVi: string;
  answerRaw: string | null;
  answeredAt: string | null;
  /** Có thì lần sau câu trùng khít được tự trả lời (answer-memory.ts) */
  memoryKey?: string;
  optionLabel?: string;
  answeredBy?: string;
  /** Mã ghi nhớ nơi mục này được học, khi mục được giữ lại từ ghi nhớ cũ lúc gộp (N63) */
  keptFrom?: string;
}

export interface ClarificationQuestionDto {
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
  suggested_options: SuggestedOption[];
  status: 'OPEN' | 'ANSWERED' | 'SKIPPED' | 'AUTO_RESOLVED_BY_SKILL';
  answer_raw: string | null;
  answer_payload: Record<string, unknown> | null;
  answered_by: string | null;
  answered_at: string | null;
  save_to_skill: boolean;
}

export interface PartnerSkillDto {
  id: string;
  partner_id: string;
  partner_name: string;
  skill_code: string;
  version: number;
  status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED';
  source_batch_id: string | null;
  sheet_signature: string[];
  defaults: SkillDefaults;
  sheet_overrides: SkillSheetOverride[];
  surcharge_templates: SkillSurchargeTemplate[];
  qa_history: SkillQaEntry[];
  skill_markdown: string;
  applied_count: number;
  last_applied_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SkillAutoApplyResult {
  skillId: string;
  skillCode: string;
  version: number;
  itemsAutoFilled: number;
  surchargesAutoFilled: number;
  autoResolvedEntries: Array<{
    questionKey: string;
    category: string;
    targetSheet: string | null;
    questionVi: string;
    answerSummary: string;
    payload: Record<string, unknown>;
  }>;
  summaryVi: string;
}
