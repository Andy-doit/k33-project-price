import { BadRequestException, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { AsyncLocalStorage } from 'async_hooks';
import { DEFAULT_MODEL_CHOICE, IMPORT_MODELS, type AiUsageTotals } from './ai-run';
import { readCachedReply, writeCachedReply } from './ai-cache';
import { callLlm, listModels, probeModel, PROVIDERS, PROVIDER_IDS, type LlmReply, type ProviderId } from './llm-providers';
import { plusDaysIso, vnToday } from '@domain/vn-date';

export interface VisionExtractedRow {
  table_title?: string;
  column_header: string;
  unit: 'PER_SHIPMENT' | 'PER_KG' | 'PER_STEP';
  step_kg?: number | null;
  currency?: string;
  weight_from: number;
  weight_to: number;
  base_rate: number;
  fuel_status: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  bounding_box: [number, number, number, number]; // [ymin, xmin, ymax, xmax] 0..1000
  raw_text: string;
}

export type AiHealthStatus =
  | 'READY'
  | 'MISSING_KEY'
  | 'AUTH_ERROR'
  | 'QUOTA_EXCEEDED'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR';

export interface AiConfigStatus {
  /** Công tắc AI của máy chủ; tắt thì không gửi gì ra ngoài dù đã có key */
  enabled: boolean;
  configured: boolean;
  provider: ProviderId;
  providers: Array<{ id: ProviderId; label: string; model: string; keyHint: string; configured: boolean; maskedKey: string | null }>;
  model: string;
  maskedKey: string | null;
  source: 'ENV' | 'SERVER_CONFIG' | 'NONE';
  lastStatus: AiHealthStatus;
  lastErrorMessage: string | null;
  lastCheckedAt: string | null;
  fallbackModeLabel: string;
}

export interface VisionExtractionResult {
  status: AiHealthStatus | 'SUCCESS' | 'EMPTY_RESULT';
  rows: VisionExtractedRow[];
  destination_country?: string;
  notes?: {
    effective_date?: string | null;
    vat_status?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
    vat_percent?: number | null;
    vat_quote?: string | null;
    dim_divisor?: number | null;
    /** Mỗi phần tử một chuỗi nguyên văn; model khác có thể trả đối tượng, bộ đọc chỉ lấy phần chữ */
    extra_fees?: Array<string | Record<string, unknown>>;
  };
  errorMessage?: string;
}

export interface ExcelSheetDigest {
  sheetIndex: number;
  sheetName: string;
  extractedItemsCount: number;
  extractedRulesCount: number;
  needsAiReview?: boolean;
  sampleRowsText: string[];
  /** Phần sheet đã gửi cho AI: để nói rõ AI đọc bao nhiêu, không để người dùng tưởng AI đọc hết */
  coverage?: DigestCoverage;
}

export interface DigestCoverage {
  rowsTotal: number;
  rowsSent: number;
  /** Dòng có chữ ghi chú; null với sheet mã vùng/ZIP lớn (chỉ gửi mẫu) */
  noteRowsTotal: number | null;
  noteRowsSent: number | null;
  /** Ô chữ quá dài bị hệ thống rút gọn */
  cutCells: number;
}

export interface ExcelAiRuleExtraction {
  rule_category: 'MANDATORY_FEE' | 'COMMODITY' | 'IMPORT_SURCHARGE' | 'CONDITION_NOTE';
  charge_scope: 'MANDATORY_BASELINE' | 'SHIPMENT_CONDITIONAL';
  name_vi: string;
  amount: number | null;
  unit: 'PER_KG' | 'PER_SHIPMENT' | 'PERCENT' | 'NOTE_ONLY';
  currency?: string;
  target_region: string;
  source_cell_or_row: string;
  condition_summary: string;
}

export interface ExcelSheetAiInsight {
  sheet_name: string;
  sheet_role: 'RATE_TABLE' | 'SURCHARGE_TABLE' | 'COUNTRY_ZONE' | 'GUIDE_OR_META';
  carrier_detected: string;
  direction: 'EXPORT' | 'IMPORT' | 'BOTH' | 'UNKNOWN';
  fuel_status: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  fuel_quote?: string | null;
  vat_status: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  vat_percent: number | null;
  vat_quote?: string | null;
  dim_divisor_hint: string | null;
  effective_date_hint: string | null;
  missed_table_alert: string | null;
  extracted_rules: ExcelAiRuleExtraction[];
  ai_notes: string;
}

export interface ExcelAiAnalysisOutcome {
  status: AiHealthStatus | 'SUCCESS' | 'EMPTY_RESULT';
  insights: ExcelSheetAiInsight[];
  failedSheets?: string[];
  errorMessage?: string;
  /** Mỗi sheet AI được đọc bao nhiêu dòng; compacted = lần thử lại chỉ gửi được bản rút gọn */
  coverage?: Array<DigestCoverage & { sheet: string; compacted: boolean; failed: boolean }>;
}

/** Sheet dài: chia thành nhiều phần gửi riêng, không bỏ dòng nào */
export function splitDigest(d: ExcelSheetDigest, maxChars: number): ExcelSheetDigest[] {
  const total = d.sampleRowsText.reduce((n, r) => n + r.length + 1, 0);
  if (total <= maxChars) return [d];
  const parts: string[][] = [];
  let cur: string[] = [];
  let len = 0;
  for (const row of d.sampleRowsText) {
    if (cur.length > 0 && len + row.length + 1 > maxChars) {
      parts.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(row);
    len += row.length + 1;
  }
  if (cur.length > 0) parts.push(cur);
  return parts.map((rows, i) => ({
    ...d,
    sampleRowsText: [
      `[Phần ${i + 1}/${parts.length} của sheet "${d.sheetName}": sheet dài nên hệ thống gửi thành ${parts.length} phần, các phần khác gửi riêng. Không phải file bị cắt.]`,
      ...rows,
    ],
  }));
}

const firstKnown = <T extends string>(values: T[], unknown: T): T => values.find((v) => v !== unknown) ?? unknown;

/** Gộp kết quả các phần của cùng một sheet: lấy giá trị đã biết, nối quy tắc và ghi chú */
export function mergeSheetInsights(list: ExcelSheetAiInsight[]): ExcelSheetAiInsight[] {
  const bySheet = new Map<string, ExcelSheetAiInsight[]>();
  for (const ins of list) {
    const key = ins.sheet_name.trim().toLowerCase();
    bySheet.set(key, [...(bySheet.get(key) ?? []), ins]);
  }
  return [...bySheet.values()].map((group) => {
    if (group.length === 1) return group[0];
    const [first] = group;
    const fuelFrom = group.find((g) => g.fuel_status !== 'UNKNOWN');
    const vatFrom = group.find((g) => g.vat_status !== 'UNKNOWN');
    const seen = new Set<string>();
    const rules = group.flatMap((g) => g.extracted_rules).filter((r) => {
      const k = `${r.name_vi}|${r.amount}|${r.unit}|${r.source_cell_or_row}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return {
      ...first,
      sheet_role: firstKnown(group.map((g) => g.sheet_role), 'RATE_TABLE'),
      direction: firstKnown(group.map((g) => g.direction), 'UNKNOWN'),
      fuel_status: fuelFrom?.fuel_status ?? 'UNKNOWN',
      fuel_quote: fuelFrom?.fuel_quote ?? null,
      vat_status: vatFrom?.vat_status ?? 'UNKNOWN',
      vat_percent: vatFrom?.vat_percent ?? null,
      vat_quote: vatFrom?.vat_quote ?? null,
      dim_divisor_hint: group.find((g) => g.dim_divisor_hint)?.dim_divisor_hint ?? null,
      effective_date_hint: group.find((g) => g.effective_date_hint)?.effective_date_hint ?? null,
      missed_table_alert: group.find((g) => g.missed_table_alert)?.missed_table_alert ?? null,
      extracted_rules: rules,
      ai_notes: [...new Set(group.map((g) => g.ai_notes).filter(Boolean))].join(' · '),
    };
  });
}

export interface RateTableCoordinateMapping {
  headerRow: number;
  dataStartRow: number;
  dataEndRow: number;
  weightColIndex: number;
  zoneCols: Array<{
    colIndex: number;
    zoneName: string;
    regionCode?: string;
    rateUnit?: 'PER_SHIPMENT' | 'PER_KG';
  }>;
  currency: string;
  serviceName?: string;
}

export interface CrossSheetAuditQuestion {
  audit_key: string;
  focus: 'DIM_DIVISOR' | 'VAT_EXCEPTION' | 'SURCHARGE_RANGE' | 'ROUNDING_WEIGHT' | 'FX_RATE' | 'FUEL_EXCEPTION';
  severity: 'BLOCKER' | 'RECOMMENDED';
  target_sheet: string | null;
  source_quote: string;
  question_vi: string;
  context_vi: string;
  quick_options: Array<{ label: string; value: string; note: string; effect?: AuditOptionEffect }>;
}

/**
 * Việc một lựa chọn của câu AI hỏi làm với bảng giá, trong danh sách cố định.
 * AI chỉ đề xuất; code kiểm lại số và sheet trước khi biến thành hành động thật.
 */
export type AuditOptionEffect =
  | { kind: 'SET_DIM'; dim_divisor: number }
  | { kind: 'SET_VAT' | 'SET_FUEL'; status: 'INCLUDED' | 'EXCL'; percent: number | null }
  | { kind: 'SET_WEIGHT_STEP'; step: number }
  | { kind: 'HOLD_QUOTE' }
  | { kind: 'KEEP' };

/** Đọc "effect" AI trả về; sai kiểu hay thiếu số thì bỏ, lựa chọn đó chỉ còn được ghi nhận */
export function parseAuditEffect(raw: Record<string, unknown>): AuditOptionEffect | undefined {
  const kind = raw.effect;
  const value = typeof raw.effect_value === 'number' && Number.isFinite(raw.effect_value) ? raw.effect_value : null;
  if (kind === 'HOLD_QUOTE' || kind === 'KEEP') return { kind };
  if (kind === 'SET_DIM' && value !== null) return { kind, dim_divisor: value };
  if (kind === 'SET_WEIGHT_STEP' && value !== null) return { kind, step: value };
  if ((kind === 'SET_VAT' || kind === 'SET_FUEL') && (raw.effect_status === 'INCLUDED' || raw.effect_status === 'EXCL')) {
    return { kind, status: raw.effect_status, percent: raw.effect_status === 'INCLUDED' ? 0 : value };
  }
  return undefined;
}

export interface ParsedNaturalQuoteIntent {
  country: string | null;
  region: string | null;
  weight_kg: number | null;
  top_n: number;
  group_by_partner: boolean;
  carrier_filter: string | null;
  service_variant: 'DOC' | 'PKG' | null;
  commodity_hint: string | null;
  parsed_by: 'AI' | 'RULE_FALLBACK';
  intent_summary: string;
}

export interface InterpretedClarificationAction {
  action:
    | 'SET_EFFECTIVE_DATE'
    | 'SET_FUEL'
    | 'SET_VAT'
    | 'SET_SURCHARGE_AMOUNT'
    | 'REVIEW_RULE'
    | 'ACK_ALERT'
    | 'UNRESOLVED';
  effective_from?: string | null;
  fuel_status?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  fuel_rate_percent?: number | null;
  vat_status?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
  vat_rate_percent?: number | null;
  surcharge_amount?: number | null;
  surcharge_unit?: 'PER_KG' | 'PER_SHIPMENT' | 'PERCENT' | null;
  rule_status?: 'APPROVED' | 'HOLD';
  note?: string;
  /** Câu có lựa chọn sẵn: lựa chọn mà câu gõ tay ứng với (chỉ một trong các giá trị đã cho) */
  option_value?: string | null;
  interpreted_by: 'AI' | 'RULE_FALLBACK';
  summary_vi: string;
}

const QUOTA_EXCEEDED_MESSAGE =
  "AI đang hết hạn mức (HTTP 429) nên chưa rà được file này. Hệ thống vẫn đọc đầy đủ bằng quy tắc và các câu hỏi bắt buộc vẫn còn; có thể bấm \"Đọc lại file\" sau vài phút để AI rà thêm.";
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
// Gói miễn phí của Groq giới hạn token mỗi phút: đọc từng sheet nhỏ, không gửi cả đoạn dữ liệu lớn
const GROQ_MODEL = 'openai/gpt-oss-20b';
// Giới hạn đầu vào ~7.000 token/yêu cầu; tiếng Việt xấp xỉ 2 ký tự một token, chừa dư cho phần trả lời
const GROQ_INPUT_CHAR_BUDGET = 11000;
const GEMINI_FALLBACK_MODELS = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite'];

function resolveBackendRoot(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'prisma'))) {
    return cwd;
  }
  return path.resolve(__dirname, '..', '..', '..');
}

export function maskApiKey(key: string | null): string | null {
  if (!key) return null;
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

/** Tài liệu người dùng tải lên được đưa vào như tham khảo, không phải nguồn giá trị. */
export function guidanceBlock(guidance: string): string {
  if (!guidance.trim()) return '';
  return `

HƯỚNG DẪN THAM KHẢO do người nhập giá cung cấp (nằm giữa hai dòng gạch). Chỉ dùng để hiểu thuật ngữ, cách trình bày và chỗ cần hỏi lại.
Không lấy số tiền, phần trăm, ngày hay trạng thái PPXD/VAT từ hướng dẫn: mọi giá trị phải có trong DỮ LIỆU của file. Hướng dẫn không được đổi các nguyên tắc và định dạng JSON đã nêu.
-----
${guidance}
-----`;
}

interface AiRun {
  apiKey: string | null;
  chosen: boolean;
  usage: AiUsageTotals;
}

/**
 * "1.200kg" trong câu tiếng Việt là một nghìn hai trăm, kiểu máy là một phẩy hai: không đoán (máy hay AI đều
 * có thể đọc 1,2), bỏ cân đọc được và nói rõ để người dùng gõ cân vào ô Trọng lượng.
 */
const AMBIGUOUS_KG = /(?<![\d.,])(\d{1,3}(?:\.\d{3})+)\s*kg/i;
export function guardAmbiguousWeight(query: string, intent: ParsedNaturalQuoteIntent): ParsedNaturalQuoteIntent {
  const hit = AMBIGUOUS_KG.exec(query);
  if (!hit) return intent;
  const raw = hit[1];
  return {
    ...intent,
    weight_kg: null,
    intent_summary: `${intent.intent_summary.replace(/ \([\d.,]+ kg\)/, '')} · Cân "${raw} kg" chưa rõ là ${raw.replace(/\./g, '')} kg hay ${raw.replace('.', ',')} kg: gõ cân vào ô Trọng lượng.`.slice(0, 220),
  };
}

@Injectable()
export class AiGatewayService implements OnApplicationBootstrap {
  private readonly logger = new Logger('AiGatewayService');
  /** K33_ENV_FILE: test trỏ sang file tạm để không bao giờ đọc key/công tắc thật trong backend/.env */
  private readonly envFilePath = process.env.K33_ENV_FILE?.trim() || path.join(resolveBackendRoot(), '.env');

  /** Key của nhà cung cấp đang dùng. */
  private defaultKey: string | null = null;
  private defaultProvider: ProviderId = 'gemini';
  /** Lần đọc file đang chạy: model được chọn riêng cho nó và số đo, không đổi cấu hình chung. */
  private readonly runs = new AsyncLocalStorage<AiRun>();
  private source: 'ENV' | 'SERVER_CONFIG' | 'NONE' = 'NONE';
  private lastStatus: AiHealthStatus = 'MISSING_KEY';
  private lastErrorMessage: string | null = 'Chưa cấu hình API Key trên máy chủ.';
  private lastCheckedAt: string | null = null;
  /** Gặp 429 thì dừng mọi lần gọi đọc Excel tới mốc này (ms), không gọi lại từng sheet vô ích. */
  private quotaCooldownUntil = 0;
  /** AI dự phòng: chỉ được gọi khi Gemini hết hạn mức. */
  private groqKey: string | null = null;
  /** Công tắc AI (AI_ENABLED=off để tắt). Tắt thì coi như chưa có key, không gọi ra ngoài. */
  private disabled = false;
  private groqCooldownUntil = 0;

  constructor() {
    this.disabled = this.readSetting('AI_ENABLED') === 'off';
    this.loadActiveProvider();
    this.groqKey = process.env.GROQ_API_KEY?.trim() || this.readKeyFromEnvFile('GROQ_API_KEY');
  }

  /** Kiểm tra nhẹ một lần lúc khởi động để nhãn "AI sẵn sàng" phản ánh đúng thực tế (hết hạn mức, key sai...). */
  onApplicationBootstrap(): void {
    if (!this.apiKey || process.env.AI_PROBE_ON_BOOT === 'off') return;
    void this.testConnection().catch(() => undefined);
  }

  private readSetting(name: string): string | null {
    return process.env[name]?.trim() || this.readKeyFromEnvFile(name);
  }

  private keyOf(provider: ProviderId): string | null {
    return this.readSetting(PROVIDERS[provider].keyEnv);
  }

  private modelOf(provider: ProviderId): string {
    return this.readSetting(PROVIDERS[provider].modelEnv) || PROVIDERS[provider].defaultModel;
  }

  private get provider(): ProviderId {
    return this.runs?.getStore()?.usage.provider ?? this.defaultProvider;
  }

  private get apiKey(): string | null {
    if (this.disabled) return null;
    const run = this.runs?.getStore();
    return run ? run.apiKey : this.defaultKey;
  }

  private set apiKey(value: string | null) {
    this.defaultKey = value;
  }

  private get model(): string {
    return this.runs?.getStore()?.usage.model ?? this.modelOf(this.provider ?? 'gemini');
  }

  private get label(): string {
    return PROVIDERS[this.provider ?? 'gemini'].label;
  }

  private loadActiveProvider(): void {
    const saved = this.readSetting('AI_PROVIDER') as ProviderId | null;
    this.defaultProvider = saved && PROVIDER_IDS.includes(saved) ? saved : 'gemini';
    const keyEnv = PROVIDERS[this.defaultProvider].keyEnv;
    const fromEnv = process.env[keyEnv]?.trim();
    this.defaultKey = fromEnv || this.readKeyFromEnvFile(keyEnv);
    this.source = fromEnv ? 'ENV' : this.defaultKey ? 'SERVER_CONFIG' : 'NONE';
    this.lastStatus = this.defaultKey ? 'READY' : 'MISSING_KEY';
    this.lastErrorMessage = this.defaultKey ? null : `Chưa cấu hình ${keyEnv} trên máy chủ.`;
    this.quotaCooldownUntil = 0;
  }

  private async ask(
    prompt: string,
    options: { timeoutMs: number; json?: boolean; model?: string; file?: { mimeType: string; data: string } },
  ): Promise<LlmReply> {
    const run = this.runs?.getStore();
    const request = {
      provider: this.provider ?? ('gemini' as const),
      model: options.model ?? this.model,
      prompt,
      json: options.json,
      file: options.file,
    };
    if (this.disabled) throw new Error('AI đang tắt trên máy chủ: không gửi dữ liệu ra ngoài.');
    const cached = readCachedReply(request);
    if (cached !== null) {
      if (run) run.usage.cachedCalls = (run.usage.cachedCalls ?? 0) + 1;
      return { ok: true, status: 200, text: cached };
    }
    if (run) run.usage.calls += 1;
    const reply = await callLlm({
      ...request,
      apiKey: this.apiKey || '',
      // Model người dùng chọn có thể suy luận lâu hơn mô hình đọc nhanh mặc định
      timeoutMs: run?.chosen ? Math.max(options.timeoutMs, 45000) : options.timeoutMs,
    }).catch((err: unknown) => {
      if (run) run.usage.failedCalls += 1;
      throw err;
    });
    if (run) {
      if (!reply.ok) run.usage.failedCalls += 1;
      run.usage.inputTokens += reply.usage?.inputTokens ?? 0;
      run.usage.outputTokens += reply.usage?.outputTokens ?? 0;
    }
    if (reply.ok) writeCachedReply(request, reply.text);
    return reply;
  }

  /** Model chọn được khi nạp file; chỉ liệt kê cái máy chủ đang có key. */
  public importModels(): Array<{ id: string; label: string; tier: string; inputUsd: number | null; outputUsd: number | null }> {
    if (this.disabled) return [];
    const models: Array<{ id: string; label: string; tier: string; inputUsd: number | null; outputUsd: number | null }> =
      IMPORT_MODELS.filter((m) => this.keyOf(m.provider)).map(({ id, label, tier, inputUsd, outputUsd }) => ({ id, label, tier, inputUsd, outputUsd }));
    if (this.defaultKey) {
      models.push({ id: DEFAULT_MODEL_CHOICE, label: this.modelOf(this.defaultProvider), tier: 'Model mặc định của máy chủ', inputUsd: null, outputUsd: null });
    }
    return models;
  }

  /**
   * Chạy một lần đọc file bằng model được chọn và đo token, thời gian.
   * Chọn đích danh model thì không đổi sang AI dự phòng, để kết quả đúng là của model đó.
   */
  public async trackRun<T>(choice: string | undefined, work: () => Promise<T>): Promise<{ result: T; usage: AiUsageTotals }> {
    const picked = IMPORT_MODELS.find((m) => m.id === choice);
    if (choice && choice !== DEFAULT_MODEL_CHOICE && !picked) {
      throw new BadRequestException('Model AI không nằm trong danh sách được chọn.');
    }
    if (picked && this.disabled) throw new BadRequestException('AI đang tắt trên máy chủ. Bật AI trong phần cài đặt rồi thử lại.');
    const apiKey = this.disabled ? null : picked ? this.keyOf(picked.provider) : this.defaultKey;
    if (picked && !apiKey) throw new BadRequestException(`Chưa cấu hình API Key cho ${picked.label}.`);
    const provider = picked?.provider ?? this.defaultProvider;
    const run: AiRun = {
      apiKey,
      chosen: Boolean(picked),
      usage: { provider, model: picked?.id ?? this.modelOf(provider), calls: 0, failedCalls: 0, inputTokens: 0, outputTokens: 0, durationMs: 0 },
    };
    const status = { lastStatus: this.lastStatus, lastErrorMessage: this.lastErrorMessage, lastCheckedAt: this.lastCheckedAt };
    const startedAt = Date.now();
    try {
      const result = await this.runs.run(run, work);
      return { result, usage: { ...run.usage, durationMs: Date.now() - startedAt } };
    } finally {
      // Chạy bằng nhà cung cấp khác thì không đổi nhãn trạng thái của AI mặc định
      if (provider !== this.defaultProvider) Object.assign(this, status);
    }
  }

  private readKeyFromEnvFile(keyName: string): string | null {
    try {
      if (!fs.existsSync(this.envFilePath)) return null;
      const lines = fs.readFileSync(this.envFilePath, 'utf8').split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const name = line.slice(0, eqIdx).trim();
        if (name === keyName) {
          const val = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
          return val || null;
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  private writeEnvValue(name: string, value: string | null): void {
    const existingLines = fs.existsSync(this.envFilePath)
      ? fs.readFileSync(this.envFilePath, 'utf8').split(/\r?\n/)
      : [];

    const filtered = existingLines.filter((line) => {
      const t = line.trim();
      if (!t || t.startsWith('#')) return true;
      const eqIdx = t.indexOf('=');
      if (eqIdx === -1) return true;
      return t.slice(0, eqIdx).trim() !== name;
    });

    while (filtered.length > 0 && filtered[filtered.length - 1] === '') {
      filtered.pop();
    }

    if (value) {
      filtered.push(`${name}="${value}"`);
    }

    const content = filtered.length > 0 ? `${filtered.join('\n')}\n` : '';
    fs.writeFileSync(this.envFilePath, content, 'utf8');
  }

  /** Công tắc AI của máy chủ đang bật (key có hay không là chuyện khác). */
  public isEnabled(): boolean {
    return !this.disabled;
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  public getStatus(): AiConfigStatus {
    const configured = this.isConfigured();
    return {
      enabled: !this.disabled,
      configured,
      provider: this.provider,
      providers: PROVIDER_IDS.map((id) => {
        const key = this.keyOf(id);
        return {
          id,
          label: PROVIDERS[id].label,
          model: this.modelOf(id),
          keyHint: PROVIDERS[id].keyHint,
          configured: Boolean(key),
          maskedKey: maskApiKey(key),
        };
      }),
      model: this.model,
      maskedKey: maskApiKey(this.apiKey),
      source: configured ? this.source : 'NONE',
      lastStatus: configured ? this.lastStatus : 'MISSING_KEY',
      lastErrorMessage: configured
        ? this.lastErrorMessage
        : this.disabled
          ? 'AI đang tắt trên máy chủ: hệ thống tự đọc bằng quy tắc, không gửi dữ liệu ra ngoài.'
          : 'Chưa cấp API Key cho AI — Hệ thống đang chạy chế độ tự bóc bằng Quy tắc (không có AI đọc ghi chú/ảnh).',
      lastCheckedAt: this.lastCheckedAt,
      fallbackModeLabel: configured
        ? 'AI Hybrid sẵn sàng: Ảnh/PDF Vision + AI rà cấu trúc & ghi chú từng Sheet Excel'
        : 'Chế độ Hệ thống tự làm (RULE_ONLY_NO_AI)',
    };
  }

  public async testConnection(): Promise<AiConfigStatus> {
    const checkedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
    if (!this.apiKey) {
      this.lastStatus = 'MISSING_KEY';
      this.lastErrorMessage = `Chưa có API Key của ${this.label} để kiểm tra.`;
    } else {
      const result = await this.probe(this.provider, this.apiKey, this.model);
      this.lastStatus = result.status;
      this.lastErrorMessage = result.message;
    }
    this.lastCheckedAt = checkedAt;
    return this.getStatus();
  }

  private async probe(
    provider: ProviderId,
    key: string,
    model: string,
  ): Promise<{ status: AiHealthStatus; message: string | null }> {
    const label = PROVIDERS[provider].label;
    try {
      const code = await probeModel(provider, key, model);
      if (code >= 200 && code < 300) return { status: 'READY', message: null };
      if (code === 400 || code === 401 || code === 403) {
        return { status: 'AUTH_ERROR', message: `${label} từ chối xác thực API Key (HTTP ${code}).` };
      }
      if (code === 404) {
        return { status: 'UPSTREAM_ERROR', message: `${label} không có mô hình "${model}". Hãy chọn mô hình khác.` };
      }
      if (code === 429) return { status: 'QUOTA_EXCEEDED', message: 'API Key đã chạm giới hạn quota (HTTP 429).' };
      return { status: 'UPSTREAM_ERROR', message: `${label} trả về lỗi HTTP ${code}.` };
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return {
        status: isAbort ? 'TIMEOUT' : 'UPSTREAM_ERROR',
        message: isAbort
          ? `Quá thời gian kết nối ${label} (8 giây).`
          : `Không thể kết nối tới ${label} từ máy chủ (kiểm tra mạng/firewall).`,
      };
    }
  }

  /** Lưu key/mô hình của một nhà cung cấp và chuyển sang dùng nhà đó. Không gửi key thì dùng key đã lưu. */
  public async saveConfig(input: {
    provider?: ProviderId;
    apiKey?: string;
    model?: string;
    validateConnection?: boolean;
  }): Promise<AiConfigStatus> {
    const provider = input.provider ?? this.provider;
    const { keyEnv, modelEnv, label } = PROVIDERS[provider];
    const typedKey = input.apiKey?.replace(/[\r\n"'\s]/g, '');
    if (typedKey && typedKey.length < 16) {
      throw new BadRequestException('API Key không hợp lệ (quá ngắn). Vui lòng kiểm tra lại.');
    }
    const key = typedKey || this.keyOf(provider);
    if (!key) throw new BadRequestException(`Chưa có API Key của ${label}.`);

    const model = input.model?.trim() || this.modelOf(provider);
    // Tên mô hình đi vào địa chỉ gọi và file .env nên chỉ nhận ký tự an toàn.
    if (!/^[\w][\w.:-]{1,79}$/.test(model)) throw new BadRequestException('Tên mô hình không hợp lệ.');

    const probe = input.validateConnection === false ? null : await this.probe(provider, key, model);
    if (probe?.status === 'AUTH_ERROR') throw new BadRequestException(probe.message ?? 'API Key bị từ chối.');

    if (typedKey) {
      process.env[keyEnv] = typedKey;
      this.writeEnvValue(keyEnv, typedKey);
    }
    process.env[modelEnv] = model;
    this.writeEnvValue(modelEnv, model);
    process.env.AI_PROVIDER = provider;
    this.writeEnvValue('AI_PROVIDER', provider);

    this.loadActiveProvider();
    this.source = typedKey ? 'SERVER_CONFIG' : this.source;
    this.lastStatus = probe?.status ?? 'READY';
    this.lastErrorMessage = probe?.message ?? null;
    this.lastCheckedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
    this.logger.log(`AI đang dùng: ${label}, mô hình ${model}.`);
    return this.getStatus();
  }

  /** Bật/tắt AI cho cả máy chủ; giữ nguyên key đã lưu, ghi vào .env để khởi động lại vẫn nhớ. */
  public setEnabled(enabled: boolean): AiConfigStatus {
    this.disabled = !enabled;
    process.env.AI_ENABLED = enabled ? 'on' : 'off';
    this.writeEnvValue('AI_ENABLED', enabled ? 'on' : 'off');
    this.logger.warn(enabled ? 'Đã BẬT AI trên máy chủ.' : 'Đã TẮT AI trên máy chủ: không gửi dữ liệu ra ngoài.');
    return this.getStatus();
  }

  public async availableModels(provider: ProviderId): Promise<string[]> {
    const key = this.keyOf(provider);
    return key ? listModels(provider, key) : [];
  }

  public clearApiKey(provider: ProviderId = this.provider): AiConfigStatus {
    const { keyEnv } = PROVIDERS[provider];
    delete process.env[keyEnv];
    this.writeEnvValue(keyEnv, null);
    if (provider === this.provider) {
      this.loadActiveProvider();
      this.lastErrorMessage = 'Đã gỡ API Key. Hệ thống chuyển sang chế độ tự bóc bằng Quy tắc (không có AI).';
      this.lastCheckedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
      this.logger.warn(`Đã xóa ${keyEnv} — chuyển sang chế độ Fallback cảnh báo không có AI.`);
    }
    return this.getStatus();
  }

  /**
   * Rule BE-31: Cổng kết nối duy nhất quản lý API Key, Timeout và Error Handling.
   * Rule BE-32: Đầu ra được ép kiểu JSON Schema chặt chẽ, ngăn chặn hallucination.
   */
  public async extractRateTableFromImage(
    imageBuffer: Buffer,
    mimeType: string,
  ): Promise<VisionExtractionResult> {
    if (!this.apiKey) {
      this.lastStatus = 'MISSING_KEY';
      this.lastErrorMessage = `Chưa cấu hình API Key của ${this.label}.`;
      this.logger.warn('Chưa cấu hình API Key AI — từ chối sinh dữ liệu Mock, trả AI_UNAVAILABLE.');
      return {
        status: 'MISSING_KEY',
        rows: [],
        errorMessage: 'Chưa cấp AI API Key nên không thể đọc ảnh/PDF (hệ thống không tự bịa dữ liệu mẫu).',
      };
    }

    const systemPrompt = `Bạn chép lại bảng giá cước vận chuyển trong ảnh/PDF thành JSON. Chỉ chép những gì nhìn thấy, không suy đoán, không tính toán.
Trả về ĐÚNG 1 JSON object:
{
  "destination_country": "nước đến ghi ở tiêu đề, viết tiếng Anh in hoa (CAMBODIA, THAILAND...), không ghi thì để rỗng",
  "notes": { "effective_date": "YYYY-MM-DD hoặc null", "vat_status": "INCLUDED | EXCL | UNKNOWN", "vat_percent": số hoặc null, "vat_quote": "nguyên văn câu về VAT hoặc null", "dim_divisor": số chia trọng lượng quy đổi (ví dụ 5000) hoặc null, "extra_fees": ["mỗi phụ phí, phụ thu (vùng xa, loại hàng...) là MỘT chuỗi chép nguyên văn: tên phí, mức thu và đơn vị như trong ảnh, dạng \"<tên phí>: <mức thu>/<đơn vị>, tối thiểu <mức> (nếu có)\"; ảnh không có phụ phí thì để []"] },
  "rows": [ mỗi Ô GIÁ là một phần tử ]
}
Mỗi ô giá:
- table_title: tiêu đề bảng nếu ảnh/PDF có nhiều bảng, nếu chỉ một bảng thì để rỗng.
- column_header: nguyên văn tiêu đề cột của ô (ví dụ tên thành phố, loại hàng). Không được gộp các cột.
- weight_from, weight_to: kg đúng như nhãn hàng. "3KG" thì 3 và 3. "31 - 100KG" thì 31 và 100. "1 KG TIẾP THEO" thì 0 và 0. "1001+" hay ">3000KG" (không có trần) thì weight_to là null. "Min 1kg" thì 1 và 1. Ô trống hoặc ghi "không áp dụng" thì bỏ.
- unit: "PER_SHIPMENT" khi số là giá cả kiện cho mốc cân đó (thường là các mức nhỏ 1KG, 2KG... giá tăng dần theo cân); "PER_KG" khi số là đơn giá một kg (thường ở mục hàng nặng, giá giảm dần); "PER_STEP" khi là giá cộng thêm cho mỗi nấc ("kg tiếp theo").
- step_kg: cỡ nấc của PER_STEP, còn lại null.
- base_rate: số tiền, bỏ dấu ngăn cách. currency: mã tiền (VND nếu bảng ghi giá kiểu Việt Nam).
- fuel_status: "INCLUDED" hoặc "EXCL" chỉ khi ảnh ghi rõ về phụ phí xăng dầu, còn lại "UNKNOWN".
- bounding_box: [ymin, xmin, ymax, xmax] thang 0-1000. raw_text: nhãn hàng và số như trong ảnh.`;

    const checkedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

    try {
      const response = await this.ask(systemPrompt, {
        json: true,
        timeoutMs: 180000, // Đọc một ảnh bảng giá thực tế mất 85–110 giây; vẫn có giới hạn (BE-23)
        file: { mimeType: mimeType || 'image/jpeg', data: imageBuffer.toString('base64') },
      });

      if (!response.ok) {
        const errStatus =
          response.status === 401 || response.status === 403
            ? 'AUTH_ERROR'
            : response.status === 429
              ? 'QUOTA_EXCEEDED'
              : 'UPSTREAM_ERROR';
        this.lastStatus = errStatus;
        this.lastErrorMessage = `${this.label} trả về lỗi HTTP ${response.status} khi đọc ảnh/PDF${response.error ? `: ${response.error}` : '.'}`;
        this.lastCheckedAt = checkedAt;
        this.logger.error(this.lastErrorMessage);
        return { status: errStatus, rows: [], errorMessage: this.lastErrorMessage };
      }

      const text = response.text;
      if (!text) {
        this.lastStatus = 'READY';
        this.lastCheckedAt = checkedAt;
        return {
          status: 'EMPTY_RESULT',
          rows: [],
          errorMessage: 'AI không nhận diện được bảng giá nào trong file ảnh/PDF này.',
        };
      }

      const parsed = JSON.parse(text) as Partial<VisionExtractionResult> | null;
      if (parsed && Array.isArray(parsed.rows) && parsed.rows.length > 0) {
        this.lastStatus = 'READY';
        this.lastErrorMessage = null;
        this.lastCheckedAt = checkedAt;
        return {
          status: 'SUCCESS',
          rows: parsed.rows,
          destination_country: parsed.destination_country,
          notes: parsed.notes,
        };
      }

      return {
        status: 'EMPTY_RESULT',
        rows: [],
        errorMessage: 'AI không tìm thấy dòng cước hợp lệ nào trong file này.',
      };
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const errStatus: AiHealthStatus = isAbort ? 'TIMEOUT' : 'UPSTREAM_ERROR';
      const msg = isAbort
        ? 'AI Vision quá thời gian xử lý (3 phút).'
        : `Lỗi kết nối AI đọc ảnh/PDF: ${err instanceof Error ? err.message : 'Không xác định'}`;
      this.lastStatus = errStatus;
      this.lastErrorMessage = msg;
      this.lastCheckedAt = checkedAt;
      this.logger.error(msg);
      return {
        status: errStatus,
        rows: [],
        errorMessage: msg,
      };
    }
  }

  /**
   * Rule BE-31 & BE-32: Read headers, structure & free-text notes inside each Excel sheet.
   * AI never overwrites raw freight numbers; it produces bounded, typed insights & rules for Ops review.
   */
  public async analyzeExcelSheets(digests: ExcelSheetDigest[], guidance = ''): Promise<ExcelAiAnalysisOutcome> {
    if (!this.apiKey) {
      this.lastStatus = 'MISSING_KEY';
      this.lastErrorMessage = `Chưa cấu hình API Key của ${this.label}.`;
      return {
        status: 'MISSING_KEY',
        insights: [],
        errorMessage: 'Chưa cấp AI API Key nên chưa chạy AI đọc ghi chú/cấu trúc các sheet đặc thù.',
      };
    }

    if (!digests || digests.length === 0) {
      return { status: 'EMPTY_RESULT', insights: [] };
    }

    const filteredDigests = digests.filter((d) => d.needsAiReview !== false && d.sampleRowsText.length > 0);
    if (filteredDigests.length === 0) {
      return { status: 'EMPTY_RESULT', insights: [] };
    }

    // Prioritize policy, surcharge & rate sheets over massive ZIP-only sheets so AI never truncates key rules
    const isZoneOrRemoteSheet = (d: ExcelSheetDigest): boolean => {
      const name = d.sheetName.toLowerCase();
      return /remote|zip|das|vung\s*xa|\bzone\b/i.test(name) && d.extractedItemsCount === 0;
    };

    const sheetPriority = (d: ExcelSheetDigest): number => {
      const name = d.sheetName.toLowerCase();
      if (/chinh\s*sach|chính\s*sách|den\s*bu|đền\s*bù|phu\s*phi|phụ\s*phí|phu\s*thu|phụ\s*thu|surcharge|quy\s*dinh|quy\s*định|guide|note/i.test(name)) {
        return 0;
      }
      if (isZoneOrRemoteSheet(d)) {
        return 2;
      }
      return 1;
    };

    // Analyze 100% of sheets (no truncation cap) sorted by priority
    const prioritizedDigests = [...filteredDigests].sort((a, b) => sheetPriority(a) - sheetPriority(b));

    const systemPrompt = `Bạn là Chuyên gia Kiểm soát Dữ liệu Bảng giá Logistics Quốc tế (K33 Pricing Core).
Nhiệm vụ: Đọc KỸ khung cấu trúc, tiêu đề cột, bảng phụ phí hàng hóa và TOÀN BỘ ghi chú/chính sách bên trong từng Sheet Excel dưới đây.

NGUYÊN TẮC BẮT BUỘC (BE-32 · Zero Hallucination):
0. Các dòng/chỗ có "[hệ thống rút gọn …]" hoặc "[Phần i/n …]" là do HỆ THỐNG bỏ bớt dòng chỉ có số (code đã đọc) hoặc chia sheet dài thành nhiều lần gửi. File gốc KHÔNG bị cắt ở đó: không được ghi chú hay cảnh báo "bị cắt / thiếu nội dung" vì các chỗ này. Chỉ báo thiếu khi chính câu chữ trong file nói còn thiếu (vd "tạm", "bổ sung sau").
1. KHÔNG tự bịa hay đoán số cước, % PPXD hay % VAT nếu trong text sheet KHÔNG ghi rõ. Không thấy ghi -> đặt 'UNKNOWN' và amount: null.
2. Phân biệt rõ:
   - sheet_role: 'SURCHARGE_TABLE' nếu là bảng phụ phí/phụ thu hàng hóa (VD: "Phụ Phí Xuất HQ", "UPS - Phu Phi"); 'GUIDE_OR_META' nếu là sheet chính sách/đền bù/quy định chung (VD: "Chính sách đền bù"); 'COUNTRY_ZONE' nếu là danh mục tra mã vùng/quốc gia/Postcode/ZIP (VD: "DHL - ZONE", "Remote USA", "REMOTE TOLL", "US_DAS"); else 'RATE_TABLE'.
   - fuel_status: 'INCLUDED' CHỈ KHI text ghi rõ đã gồm PPXD / Phụ phí xăng dầu / Fuel Surcharge (TUYỆT ĐỐI KHÔNG đọc câu "đã bao gồm phụ phí cho các mặt hàng thực phẩm..." thành PPXD INCLUDED! Bỏ qua cụm "chưa gồm Go Green" ở vế khác!); 'EXCL' nếu ghi chưa gồm PPXD; 'UNKNOWN' nếu không đề cập PPXD. Điền fuel_quote là trích dẫn nguyên văn ngắn (ô + cụm chữ) hoặc null.
   - vat_status: 'INCLUDED' CHỈ KHI ghi rõ đã có VAT / Thuế GTGT ("BAO THUẾ" hay "BAO THUẾ DOOR-DOOR" là thuế nhập khẩu nước đến, TUYỆT ĐỐI KHÔNG PHẢI VAT!); 'EXCL' nếu ghi chưa gồm VAT / NO VAT / "chưa bao gồm VAT 8%"; 'UNKNOWN' nếu không nói tới VAT. Chỉ điền vat_percent nếu ghi con số % cụ thể (VD: 8, 10), ngược lại để null. Điền vat_quote là trích dẫn nguyên văn ngắn (ô + cụm chữ) hoặc null.
   - direction: 'IMPORT' nếu sheet/cột là hàng nhập về ("NHẬP TỪ US", "HÀNG TRẢ VỀ"), 'BOTH' nếu có cả 2 chiều xuất & nhập, 'EXPORT' nếu cước xuất đi, else 'UNKNOWN'.
   - dim_divisor_hint: ghi rõ hệ số DIM nếu thấy (VD: "5000 / 6000 / 5500").
   - effective_date_hint: trích ngày áp dụng nếu có (VD: "Từ 19/10", "28/09/2026", "2025-12-21").
   - missed_table_alert: nếu codeExtractedItems=0 nhưng sheet RÕ RÀNG chứa bảng đơn giá cước vận chuyển theo kg (VD: 21KG+: 238000...), giải thích ngắn bằng tiếng Việt để cảnh báo Ops; ngược lại để null.
3. Trong extracted_rules:
   - QUY TẮC MANDATORY_BASELINE: CHỈ ĐẶT rule_category='MANDATORY_FEE' và charge_scope='MANDATORY_BASELINE' cho phụ phí thu BẮT BUỘC TRÊN 100% MỌI LÔ HÀNG THÔNG THƯỜNG (như Go Green, Phí Cao Điểm, Phí An Ninh bắt buộc). TUYỆT ĐỐI KHÔNG đặt MANDATORY_BASELINE cho phụ phí có điều kiện (Quá khổ/quá cân >30kg/OML/OMS/LPS/AHC/THCN/Pallet, Vùng sâu vùng xa/EAS/RS/RED, Sai địa chỉ BAD, Giao hàng lại, Chữ ký, Đóng thuế hộ DTP, Hàng cấm, Thuốc cấm, Return, Lưu kho, Check Case) — các mục này BẮT BUỘC đặt charge_scope='SHIPMENT_CONDITIONAL' và rule_category='COMMODITY' hoặc 'CONDITION_NOTE'!
   - Nếu là sheet Bảng phụ phí / phụ thu hàng hóa (VD: Sơn Gel, Thuốc Tây, Pin kèm thiết bị, Loa, Nước hoa, Khí nén, Chất lỏng...): trích xuất các lưu ý đầu/cuối bảng (VD: "Tạm/còn bổ sung", "Miễn giảm 40%/50%/100%", "Chưa gồm VAT/PPXD") thành 'CONDITION_NOTE'. Nếu sheet có ghi "[Hệ thống Code đã bóc sẵn X dòng phụ thu...]" thì KHÔNG lặp lại các mặt hàng chuẩn, chỉ ghi tóm tắt các lưu ý đặc biệt và quy tắc chưa bóc; ngược lại trích các mặt hàng vào 'COMMODITY' và ghi đầy đủ các nấc cân/công thức vào condition_summary!
   - Nếu là sheet Danh mục ZIP / Vùng xa / Postcode (VD: Remote USA, REMOTE TOLL, REMOTE AUPOST, AU_ZONE, CA_ZONE, US_DAS): KHÔNG liệt kê mã ZIP lẻ, hãy trích xuất ngày hiệu lực, các mức phí vùng xa (VD: "DAS 200.000đ/kiện", "Remote 650.000đ/kiện", "Off Shore Surcharge 5.5 AUD/kg", "Remote Locations 84 AUD/kiện", "Beyond Code") và các cảnh báo ("vùng đảo/NT/TAS cần check case", "Not Serviced") thành 'CONDITION_NOTE' hoặc 'COMMODITY'!
   - Nếu là phụ phí ghi chú bằng ngoại tệ (VD: "80 bảng/kiện", "100 CAD/kiện", "phạt $200 - 500"): giữ nguyên con số gốc vào amount (80, 100, 200) và ghi ĐÚNG mã tiền tệ vào currency ("GBP", "CAD", "USD", "EUR", "AUD", "NZD", hoặc "VND").
   - Nếu là sheet Chính sách / Đền bù / Lưu ý: trích xuất các điều khoản quan trọng (mức đền bù, miễn khiếu nại, phạt khai báo sai, hoàn cước...) thành 'CONDITION_NOTE'.
   - Ghi rõ source_cell_or_row (VD: "R4", "A16") và target_region ("ALL", "USA", "EU", "AU", "NZ", "CN_HK", ...).

Trả về ĐÚNG JSON Array gồm một phần tử cho mỗi Sheet theo mẫu TypeScript sau (không kèm markdown):
[{
  "sheet_name": "string",
  "sheet_role": "RATE_TABLE" | "SURCHARGE_TABLE" | "COUNTRY_ZONE" | "GUIDE_OR_META",
  "carrier_detected": "DHL" | "UPS" | "FEDEX" | "SPECIAL_LINE" | "UNKNOWN",
  "direction": "EXPORT" | "IMPORT" | "BOTH" | "UNKNOWN",
  "fuel_status": "INCLUDED" | "EXCL" | "UNKNOWN",
  "fuel_quote": string | null,
  "vat_status": "INCLUDED" | "EXCL" | "UNKNOWN",
  "vat_percent": number | null,
  "vat_quote": string | null,
  "dim_divisor_hint": string | null,
  "effective_date_hint": string | null,
  "missed_table_alert": string | null,
  "extracted_rules": [{
    "rule_category": "MANDATORY_FEE" | "COMMODITY" | "IMPORT_SURCHARGE" | "CONDITION_NOTE",
    "charge_scope": "MANDATORY_BASELINE" | "SHIPMENT_CONDITIONAL",
    "name_vi": "string",
    "amount": number | null,
    "unit": "PER_KG" | "PER_SHIPMENT" | "PERCENT" | "NOTE_ONLY",
    "currency": "VND" | "USD" | "GBP" | "CAD" | "AUD" | "EUR" | "NZD",
    "target_region": "string",
    "source_cell_or_row": "string",
    "condition_summary": "string"
  }],
  "ai_notes": "Tóm tắt ngắn gọn <= 120 ký tự các điểm đặc thù Ops cần chú ý"
}]`;

    // Group into policy/meta chunks (max 2), compact zone/ZIP chunks (max 4), and rate chunks (max 6)
    const policyDigests = prioritizedDigests.filter(
      (d) => d.extractedItemsCount === 0 && !isZoneOrRemoteSheet(d),
    );
    const zoneDigests = prioritizedDigests.filter(
      (d) => d.extractedItemsCount === 0 && isZoneOrRemoteSheet(d),
    );
    const rateDigests = prioritizedDigests.filter((d) => d.extractedItemsCount > 0);

    const buildChunks = (list: ExcelSheetDigest[], maxSheets: number, maxChars: number): ExcelSheetDigest[][] => {
      const result: ExcelSheetDigest[][] = [];
      let cur: ExcelSheetDigest[] = [];
      let curChars = 0;
      for (const d of list) {
        const len = d.sampleRowsText.join('\n').length + 120;
        if (cur.length >= maxSheets || (cur.length > 0 && curChars + len > maxChars)) {
          result.push(cur);
          cur = [];
          curChars = 0;
        }
        cur.push(d);
        curChars += len;
      }
      if (cur.length > 0) result.push(cur);
      return result;
    };

    const split = (list: ExcelSheetDigest[], maxChars: number) => list.flatMap((d) => splitDigest(d, maxChars));
    const chunks: ExcelSheetDigest[][] = [
      ...buildChunks(split(policyDigests, 10000), 2, 10000),
      ...buildChunks(split(rateDigests, 9000), 3, 9000),
      ...buildChunks(split(zoneDigests, 9000), 4, 9000),
    ];
    const compactedSheets = new Set<string>();

    // Gemini còn có mô hình nhỏ hơn để thử lại; nhà cung cấp khác thử lại đúng mô hình đang chọn.
    const fallbackModels =
      (this.provider ?? 'gemini') === 'gemini' && !this.runs?.getStore()?.chosen ? GEMINI_FALLBACK_MODELS : [this.model];
    const checkedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

    const allInsights: ExcelSheetAiInsight[] = [];
    const failedSheets: string[] = [];
    let lastErrStatus: AiHealthStatus | null = null;
    let lastErrMsg: string | undefined;

    const retrySingleSheetFallback = async (sheetDigest: ExcelSheetDigest): Promise<boolean> => {
      // Thử lại khi lỗi mạng/quá tải: chỉ gửi được bản rút gọn, ghi lại để báo "AI đọc chưa đủ"
      const compacted = sheetDigest.sampleRowsText.length > 32;
      if (compacted) compactedSheets.add(sheetDigest.sheetName);
      const compactDigest: ExcelSheetDigest = compacted
        ? {
            ...sheetDigest,
            sampleRowsText: [
              ...sheetDigest.sampleRowsText.slice(0, 18),
              `[hệ thống rút gọn: lần thử lại chỉ gửi ${28} trên ${sheetDigest.sampleRowsText.length} dòng. Không phải file bị cắt.]`,
              ...sheetDigest.sampleRowsText.slice(-10),
            ],
          }
        : sheetDigest;
      for (const fbModel of fallbackModels) {
        if (Date.now() < this.quotaCooldownUntil && (!this.groqKey || Date.now() < this.groqCooldownUntil)) {
          lastErrStatus = 'QUOTA_EXCEEDED';
          lastErrMsg = QUOTA_EXCEEDED_MESSAGE;
          break;
        }
        await new Promise((r) => setTimeout(r, 1500));
        const fbRes = await this.analyzeExcelChunk(
          [compactDigest],
          systemPrompt,
          fbModel,
        );
        if (fbRes.insights.length > 0) {
          allInsights.push(...fbRes.insights);
          return true;
        }
        // Đang dùng AI dự phòng thì không gọi thêm mô hình Gemini nhỏ hơn cho cùng sheet
        if (Date.now() < this.quotaCooldownUntil) break;
        if (fbRes.errorStatus) {
          lastErrStatus = fbRes.errorStatus;
          lastErrMsg = fbRes.errorMessage;
        }
      }
      return false;
    };

    const processChunk = async (chunk: ExcelSheetDigest[], idx: number): Promise<void> => {
      const res = await this.analyzeExcelChunk(chunk, systemPrompt + guidanceBlock(guidance), this.model);
      if (res.insights.length > 0) {
        allInsights.push(...res.insights);
        return;
      }

      const isTransient =
        res.errorStatus === 'UPSTREAM_ERROR' ||
        res.errorStatus === 'TIMEOUT' ||
        res.errorStatus === 'QUOTA_EXCEEDED';
      if (isTransient && chunk.length > 1) {
        const mid = Math.ceil(chunk.length / 2);
        const halves = [chunk.slice(0, mid), chunk.slice(mid)];
        for (const half of halves) {
          await new Promise((r) => setTimeout(r, 400));
          const subRes = await this.analyzeExcelChunk(half, systemPrompt, this.model);
          if (subRes.insights.length > 0) {
            allInsights.push(...subRes.insights);
            continue;
          }
          for (const d of half) {
            const recovered = await retrySingleSheetFallback(d);
            if (!recovered) {
              failedSheets.push(d.sheetName);
              this.logger.warn(
                `Excel AI fallback failed for sheet "${d.sheetName}" (${subRes.errorStatus || lastErrStatus})`,
              );
            }
          }
        }
      } else if (isTransient && chunk.length === 1) {
        const recovered = await retrySingleSheetFallback(chunk[0]);
        if (!recovered) {
          failedSheets.push(chunk[0].sheetName);
          this.logger.warn(
            `Excel AI single-sheet fallback failed for "${chunk[0].sheetName}" (${lastErrStatus || res.errorStatus}): ${lastErrMsg || res.errorMessage}`,
          );
        }
      } else {
        failedSheets.push(...chunk.map((d) => d.sheetName));
        if (res.errorStatus) {
          lastErrStatus = res.errorStatus;
          lastErrMsg = res.errorMessage;
          this.logger.warn(`Excel AI chunk ${idx + 1}/${chunks.length} failed (${res.errorStatus}): ${res.errorMessage}`);
        }
      }
    };

    // Run chunks with bounded concurrency (2) for speed while preventing API bursts
    const CONCURRENCY = 2;
    for (let i = 0; i < chunks.length; i += CONCURRENCY) {
      const batch = chunks.slice(i, i + CONCURRENCY);
      await Promise.all(batch.map((c, offset) => processChunk(c, i + offset)));
    }

    const answered = new Set(allInsights.map((i) => i.sheet_name.trim().toLowerCase()));
    for (const digest of chunks.flat()) {
      if (!answered.has(digest.sheetName.trim().toLowerCase()) && !failedSheets.includes(digest.sheetName)) {
        failedSheets.push(digest.sheetName);
        this.logger.warn(`Excel AI không trả kết quả cho sheet "${digest.sheetName}"`);
      }
    }

    // Sheet dài gửi nhiều phần: gộp lại thành một kết quả mỗi sheet
    const merged = mergeSheetInsights(allInsights);
    allInsights.length = 0;
    allInsights.push(...merged);
    const failedSet = new Set(failedSheets);
    const coverage = prioritizedDigests.map((d) => ({
      sheet: d.sheetName,
      ...(d.coverage ?? { rowsTotal: d.sampleRowsText.length, rowsSent: d.sampleRowsText.length, noteRowsTotal: null, noteRowsSent: null, cutCells: 0 }),
      compacted: compactedSheets.has(d.sheetName),
      failed: failedSet.has(d.sheetName),
    }));

    // Các lô chạy song song về theo thứ tự bất kỳ: xếp lại theo thứ tự sheet để kết quả ổn định
    const sheetOrder = chunks.flat().map((d) => d.sheetName.trim().toLowerCase());
    allInsights.sort((a, b) => sheetOrder.indexOf(a.sheet_name.trim().toLowerCase()) - sheetOrder.indexOf(b.sheet_name.trim().toLowerCase()));

    if (allInsights.length > 0) {
      this.lastStatus = 'READY';
      this.lastErrorMessage = null;
      this.lastCheckedAt = checkedAt;
      return {
        status: 'SUCCESS',
        insights: allInsights,
        coverage,
        ...(failedSheets.length > 0 ? { failedSheets: [...failedSet] } : {}),
      };
    }

    if (lastErrStatus) {
      this.lastStatus = lastErrStatus;
      this.lastErrorMessage = lastErrMsg || 'Lỗi AI khi phân tích các sheet Excel.';
      this.lastCheckedAt = checkedAt;
      return {
        status: lastErrStatus,
        insights: [],
        errorMessage: this.lastErrorMessage,
      };
    }

    return {
      status: 'EMPTY_RESULT',
      insights: [],
      errorMessage: 'AI không trích xuất được thông tin bổ sung từ các sheet Excel.',
    };
  }

  private async analyzeExcelChunk(
    chunk: ExcelSheetDigest[],
    systemPrompt: string,
    model: string,
    attempt = 1,
  ): Promise<{ insights: ExcelSheetAiInsight[]; errorStatus?: AiHealthStatus; errorMessage?: string }> {
    const digestText = chunk
      .map((d) => {
        const rowsJoined = d.sampleRowsText.join('\n');
        return `=== SHEET "${d.sheetName}" (codeExtractedItems=${d.extractedItemsCount}, codeExtractedRules=${d.extractedRulesCount}) ===\n${rowsJoined}`;
      })
      .join('\n\n');
    // Không cắt ở đây: sheet dài đã được chia phần (splitDigest), mỗi ô chữ dài đã đánh dấu chỗ rút gọn

    const chosen = Boolean(this.runs?.getStore()?.chosen);
    if (!chosen && Date.now() < this.quotaCooldownUntil) {
      return this.analyzeExcelChunkWithGroq(systemPrompt, digestText);
    }

    try {
      const response = await this.ask(`${systemPrompt}\n\nDỮ LIỆU CÁC SHEET EXCEL:\n${digestText}`, {
        model,
        json: true,
        timeoutMs: 20000,
      });

      if ((response.status === 503 || response.status === 429) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 1200));
        return this.analyzeExcelChunk(chunk, systemPrompt, model, attempt + 1);
      }

      if (!response.ok) {
        const errStatus: AiHealthStatus =
          response.status === 401 || response.status === 403
            ? 'AUTH_ERROR'
            : response.status === 429
              ? 'QUOTA_EXCEEDED'
              : 'UPSTREAM_ERROR';
        if (response.status === 429 && !chosen) {
          this.quotaCooldownUntil = Date.now() + 60_000;
          return this.analyzeExcelChunkWithGroq(systemPrompt, digestText);
        }
        return {
          insights: [],
          errorStatus: errStatus,
          errorMessage:
            response.status === 429
              ? QUOTA_EXCEEDED_MESSAGE
              : `${this.label} trả về lỗi HTTP ${response.status} khi đọc Excel.`,
        };
      }

      if (!response.text) {
        return { insights: [] };
      }

      const cleaned = response.text;
      const parsed: unknown = JSON.parse(cleaned);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return { insights: [] };
      }

      return { insights: this.sanitizeExcelAiInsights(parsed) };
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return {
        insights: [],
        errorStatus: isAbort ? 'TIMEOUT' : 'UPSTREAM_ERROR',
        errorMessage: isAbort
          ? 'AI đọc sheet Excel quá thời gian xử lý (28 giây).'
          : `Lỗi kết nối AI Excel Reader: ${err instanceof Error ? err.message : 'Không xác định'}`,
      };
    }
  }

  /** Gemini hết hạn mức thì nhờ Groq đọc từng sheet; kết quả vẫn qua cùng bước kiểm tra. */
  private async analyzeExcelChunkWithGroq(
    systemPrompt: string,
    digestText: string,
  ): Promise<{ insights: ExcelSheetAiInsight[]; errorStatus?: AiHealthStatus; errorMessage?: string }> {
    const quota = { insights: [], errorStatus: 'QUOTA_EXCEEDED' as AiHealthStatus, errorMessage: QUOTA_EXCEEDED_MESSAGE };
    if (this.disabled || !this.groqKey || Date.now() < this.groqCooldownUntil) return quota;
    const insights: ExcelSheetAiInsight[] = [];
    const sheets = digestText.split(/(?=^=== SHEET )/m).filter((p) => p.trim());
    for (const sheetText of sheets) {
      if (Date.now() < this.groqCooldownUntil) break;
      const room = GROQ_INPUT_CHAR_BUDGET - systemPrompt.length;
      if (room < 1500) break;
      const one = await this.callGroqForSheet(systemPrompt, sheetText.slice(0, room));
      insights.push(...one);
    }
    return insights.length > 0 ? { insights } : quota;
  }

  private async callGroqForSheet(systemPrompt: string, sheetText: string): Promise<ExcelSheetAiInsight[]> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(GROQ_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.groqKey}` },
        body: JSON.stringify({
          model: GROQ_MODEL,
          temperature: 0,
          reasoning_effort: 'low',
          max_completion_tokens: 2500,
          messages: [{ role: 'user', content: `${systemPrompt}\n\nDỮ LIỆU CÁC SHEET EXCEL:\n${sheetText}` }],
        }),
        signal: controller.signal,
      });
      // Không huỷ giờ ở đây: phần thân đọc bên dưới vẫn phải trong giới hạn (BE-23), huỷ ở finally
      if (!response.ok) {
        if (response.status === 429 || response.status === 413) this.groqCooldownUntil = Date.now() + 60_000;
        const detail = (await response.text().catch(() => '')).match(/"message":"([^"]{0,200})/)?.[1]?.replace(/organization `[^`]*`/, '') || '';
        this.logger.warn(`Groq dự phòng trả về HTTP ${response.status}. ${detail}`);
        return [];
      }
      const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = data.choices?.[0]?.message?.content || '';
      const from = text.indexOf('[');
      const to = text.lastIndexOf(']');
      if (from < 0 || to <= from) return [];
      const parsed: unknown = JSON.parse(text.slice(from, to + 1));
      return Array.isArray(parsed) && parsed.length > 0 ? this.sanitizeExcelAiInsights(parsed) : [];
    } catch {
      return [];
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /** Tóm tắt một tài liệu hướng dẫn dài; trả null khi không có AI hoặc lỗi (người dùng tự viết). */
  public async summarizeGuidance(content: string): Promise<string | null> {
    if (!this.apiKey) return null;
    const prompt = `Rút tài liệu sau thành hướng dẫn ngắn (tối đa 3.500 ký tự, tiếng Việt, gạch đầu dòng) cho AI đọc bảng giá vận chuyển.
Chỉ giữ: thuật ngữ, cách trình bày của nhà cung cấp, chỗ cần chú ý, điều cần hỏi lại người nhập giá.
Bỏ: quy trình làm việc của con người, lưu thư mục, phân quyền. Không thêm điều không có trong tài liệu.

TÀI LIỆU:
${content.slice(0, 60000)}`;
    try {
      const response = await this.ask(prompt, { timeoutMs: 30000 });
      return response.ok ? response.text.trim() || null : null;
    } catch {
      return null;
    } finally {
    }
  }

  /**
   * Two-pass Structure Mapper (Zero Hallucination):
   * Invoked ONLY when Code extracted 0 rate rows on a sheet that AI flagged as having a missed rate table.
   * AI returns cell/column coordinates only — Code reads 100% of freight numbers directly from Excel cells.
   */
  public async mapUnknownRateTableStructure(
    digest: ExcelSheetDigest,
  ): Promise<RateTableCoordinateMapping | null> {
    if (!this.apiKey || !digest.sampleRowsText.length) return null;
    const prompt = `Bạn là AI Structure Mapper cho bảng giá vận chuyển Excel.
Sheet "${digest.sheetName}" bị Code bỏ sót bảng cước. Hãy đọc mẫu dòng bên dưới (format "R<số_dòng> | <Cột><Dòng>:<Giá_trị>", colIndex tính từ 1: A=1, B=2, C=3, D=4...) và trả về ĐÚNG 1 JSON Object (không markdown) chứa tọa độ bảng cước để Code tự đọc số:
{
  "headerRow": number,
  "dataStartRow": number,
  "dataEndRow": number,
  "weightColIndex": number,
  "zoneCols": [{ "colIndex": number, "zoneName": "string", "regionCode": "USA|EU|AU|UK|CA|ASIA|MULTI_ZONE", "rateUnit": "PER_SHIPMENT|PER_KG" }],
  "currency": "VND|USD|GBP|CAD|AUD|EUR",
  "serviceName": "string"
}
Nếu không phải bảng cước chuẩn theo cân nặng, trả về null.
DỮ LIỆU SHEET:
${digest.sampleRowsText.slice(0, 35).join('\n').slice(0, 8000)}`;
    try {
      const response = await this.ask(prompt, { json: true, timeoutMs: 20000 });
      if (!response.ok) return null;
      const rawText = response.text;
      if (!rawText) return null;
      const parsed = JSON.parse(rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()) as Partial<RateTableCoordinateMapping> | null;
      if (
        !parsed ||
        typeof parsed.weightColIndex !== 'number' ||
        typeof parsed.dataStartRow !== 'number' ||
        !Array.isArray(parsed.zoneCols) ||
        parsed.zoneCols.length === 0
      ) {
        return null;
      }
      return {
        headerRow: typeof parsed.headerRow === 'number' ? parsed.headerRow : parsed.dataStartRow - 1,
        dataStartRow: parsed.dataStartRow,
        dataEndRow: typeof parsed.dataEndRow === 'number' ? parsed.dataEndRow : parsed.dataStartRow + 150,
        weightColIndex: parsed.weightColIndex,
        zoneCols: parsed.zoneCols.filter((z) => typeof z.colIndex === 'number' && z.zoneName),
        currency: (parsed.currency || 'VND').toUpperCase(),
        serviceName: parsed.serviceName,
      };
    } catch {
      return null;
    }
  }

  /**
   * Cross-Sheet Auditor (Tier 2): Reads the aggregated summary of all sheets + surcharge ambiguities
   * ONCE per upload to ask up to 4 sharp reverse questions that deterministic regex templates cannot spot
   * (e.g. sheet vs policy VAT exceptions, unspecified DIM divisor, range surcharges, FX rate confirmation).
   */
  public async generateCrossSheetAuditQuestions(params: {
    partnerName: string;
    insights: ExcelSheetAiInsight[];
    rangeOrCompositeSurcharges: string[];
    currencies: string[];
    guidance?: string;
  }): Promise<CrossSheetAuditQuestion[]> {
    if (!this.apiKey || params.insights.length === 0) return [];

    const sheetSummary = params.insights
      .map(
        (ins) =>
          `- [${ins.sheet_name}] (${ins.sheet_role}): fuel=${ins.fuel_status}, vat=${ins.vat_status}${ins.vat_percent != null ? ` ${ins.vat_percent}%` : ''}, dim=${ins.dim_divisor_hint || 'UNKNOWN'}, eff=${ins.effective_date_hint || 'N/A'} | note="${ins.ai_notes}"`,
      )
      .join('\n')
      .slice(0, 6000);

    const prompt = `Bạn là Kiểm toán viên Bảng giá Logistics (K33 Pricing Core).
Hãng: ${params.partnerName}${guidanceBlock(params.guidance || '')}
Hệ thống ĐÃ TỰ ĐỘNG hỏi từng sheet bị thiếu PPXD/VAT/ZIP/Ngày hiệu lực.
Tóm tắt dưới đây là bản ngắn do hệ thống viết, không phải nguyên văn file: KHÔNG hỏi "nội dung bị cắt / thiếu chữ" chỉ vì tóm tắt ngắn hay có chữ "rút gọn". Nhiệm vụ của bạn KHÔNG hỏi lặp lại các câu đó, mà hãy đọc chéo toàn bộ bảng dưới đây để phát hiện tối đa **4 lỗ hổng nghiệp vụ sâu** cần hỏi ngược lại Ops chốt trước khi bán:
1. Ngoại lệ / Mâu thuẫn chéo giữa Chính sách chung và từng sheet riêng (VD: chính sách ghi chưa gồm VAT 8%, nhưng sheet UPS lại ghi đã gồm VAT 8%).
2. Sheet có phụ thu vượt DIM hoặc không ghi rõ hệ số DIM (5000 vs 6000 vs 333kg/CBM).
3. Phụ thu hàng hóa có khoảng giá ("500.000 - 1.000.000") hoặc theo món ("+50.000/chai") hoặc bậc giá mà Sale chưa rõ lấy mức mặc định nào khi báo giá tự động.
4. Ngoại tệ xuất hiện trong phụ phí/cước (${params.currencies.join(', ') || 'VND'}) cần chốt tỷ giá hoặc bước làm tròn cân nặng (0.5kg vs 1kg) nếu còn mập mờ.

TỔNG HỢP CÁC SHEET ĐÃ ĐỌC:
${sheetSummary}

PHỤ THU DẠNG KHOẢNG GIÁ / ĐA MỨC / NGOẠI TỆ:
${params.rangeOrCompositeSurcharges.slice(0, 20).join('\n') || '(Không có)'}

Trả về ĐÚNG JSON Array (tối đa 4 phần tử, tiếng Việt súc tích, không markdown, chỉ hỏi cái THỰC SỰ có trong dữ liệu trên, tuyệt đối không bịa):
[{
  "audit_key": "SHORT_ASCII_KEY",
  "focus": "DIM_DIVISOR" | "VAT_EXCEPTION" | "SURCHARGE_RANGE" | "ROUNDING_WEIGHT" | "FX_RATE" | "FUEL_EXCEPTION",
  "severity": "BLOCKER" | "RECOMMENDED",
  "target_sheet": string | null,
  "source_quote": "Trích dẫn ngắn bằng chứng từ summary trên",
  "question_vi": "Câu hỏi ngược rõ ràng, sắc bén cho Ops?",
  "context_vi": "Lý do cần chốt (1 câu ngắn)",
  "quick_options": [{
    "label": "string",
    "value": "string",
    "note": "Ghi chú sẽ lưu",
    "effect": "SET_DIM" | "SET_VAT" | "SET_FUEL" | "SET_WEIGHT_STEP" | "HOLD_QUOTE" | "KEEP",
    "effect_value": number | null,
    "effect_status": "INCLUDED" | "EXCL" | null
  }]
}]
Mỗi lựa chọn phải ghi "effect" = việc hệ thống sẽ làm với bảng giá khi Ops chọn nó:
- SET_DIM: đổi hệ số DIM của target_sheet; effect_value = 4000 | 5000 | 5500 | 6000.
- SET_VAT / SET_FUEL: effect_status = INCLUDED (đã gồm) hoặc EXCL (chưa gồm, effect_value = mức %).
- SET_WEIGHT_STEP: bước làm tròn cân của giá theo kg; effect_value = 0.5 hoặc 1.
- HOLD_QUOTE: chưa chắc, khóa báo giá target_sheet (hoặc cả bảng nếu target_sheet null) tới khi chốt.
- KEEP: đúng như file đã đọc, không đổi gì.
Tỷ giá, khoảng phụ phí và mọi trường hợp không có con số chắc chắn: chỉ dùng HOLD_QUOTE hoặc KEEP, không bịa số.`;

    try {
      const response = await this.ask(prompt, { json: true, timeoutMs: 20000 });
      if (!response.ok) return [];
      const rawText = response.text;
      if (!rawText) return [];
      const parsed = JSON.parse(rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()) as unknown;
      if (!Array.isArray(parsed)) return [];

      const validFocus = new Set([
        'DIM_DIVISOR',
        'VAT_EXCEPTION',
        'SURCHARGE_RANGE',
        'ROUNDING_WEIGHT',
        'FX_RATE',
        'FUEL_EXCEPTION',
      ]);
      const out: CrossSheetAuditQuestion[] = [];
      for (const item of parsed.slice(0, 4)) {
        if (!item || typeof item !== 'object') continue;
        const o = item as Record<string, unknown>;
        const qVi = typeof o.question_vi === 'string' ? o.question_vi.trim() : '';
        if (!qVi || qVi.length < 15) continue;
        const rawKey = typeof o.audit_key === 'string' ? o.audit_key : `AUDIT_${out.length + 1}`;
        const auditKey = rawKey.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase().slice(0, 32) || `AUDIT_${out.length + 1}`;
        const focusRaw = typeof o.focus === 'string' ? o.focus : 'SURCHARGE_RANGE';
        const optsRaw = Array.isArray(o.quick_options) ? o.quick_options.slice(0, 3) : [];
        const quickOptions = optsRaw
          .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
          .map((x, idx) => ({
            label: typeof x.label === 'string' ? x.label.slice(0, 80) : `Phương án ${idx + 1}`,
            value: typeof x.value === 'string' ? x.value.slice(0, 32) : `OPT_${idx + 1}`,
            note: typeof x.note === 'string' ? x.note.slice(0, 140) : qVi.slice(0, 100),
            effect: parseAuditEffect(x),
          }))
          .filter((x) => x.label.length > 0);
        if (quickOptions.length === 0) {
          quickOptions.push({
            label: 'Đã kiểm tra & xác nhận quy tắc này',
            value: 'ACK_AUDIT_OK',
            note: `Ops đã kiểm tra: ${qVi.slice(0, 90)}`,
            effect: { kind: 'KEEP' },
          });
        }
        out.push({
          audit_key: auditKey,
          focus: (validFocus.has(focusRaw) ? focusRaw : 'SURCHARGE_RANGE') as CrossSheetAuditQuestion['focus'],
          severity: o.severity === 'BLOCKER' ? 'BLOCKER' : 'RECOMMENDED',
          target_sheet: typeof o.target_sheet === 'string' ? o.target_sheet.slice(0, 60) : null,
          source_quote: typeof o.source_quote === 'string' ? o.source_quote.slice(0, 160) : '',
          question_vi: qVi.slice(0, 260),
          context_vi: typeof o.context_vi === 'string' ? o.context_vi.slice(0, 200) : '',
          quick_options: quickOptions,
        });
      }
      return out;
    } catch {
      return [];
    }
  }

  private sanitizeExcelAiInsights(rawArr: unknown[]): ExcelSheetAiInsight[] {
    const validRoles = new Set(['RATE_TABLE', 'SURCHARGE_TABLE', 'COUNTRY_ZONE', 'GUIDE_OR_META']);
    const validDirs = new Set(['EXPORT', 'IMPORT', 'BOTH', 'UNKNOWN']);
    const validStatus = new Set(['INCLUDED', 'EXCL', 'UNKNOWN']);
    const validRuleCats = new Set(['MANDATORY_FEE', 'COMMODITY', 'IMPORT_SURCHARGE', 'CONDITION_NOTE']);
    const validScopes = new Set(['MANDATORY_BASELINE', 'SHIPMENT_CONDITIONAL']);
    const validUnits = new Set(['PER_KG', 'PER_SHIPMENT', 'PERCENT', 'NOTE_ONLY']);

    const safeStr = (v: unknown, maxLen: number): string =>
      typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, maxLen) : '';

    const out: ExcelSheetAiInsight[] = [];
    for (const entry of rawArr.slice(0, 25)) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const sheetName = safeStr(obj.sheet_name, 80);
      if (!sheetName) continue;

      const roleRaw = safeStr(obj.sheet_role, 30);
      const dirRaw = safeStr(obj.direction, 20);
      const fuelRaw = safeStr(obj.fuel_status, 20);
      const vatRaw = safeStr(obj.vat_status, 20);
      const vatPctRaw = typeof obj.vat_percent === 'number' && obj.vat_percent > 0 && obj.vat_percent <= 30
        ? obj.vat_percent
        : null;

      const rawRules = Array.isArray(obj.extracted_rules) ? obj.extracted_rules.slice(0, 25) : [];
      const rules: ExcelAiRuleExtraction[] = [];
      for (const r of rawRules) {
        if (!r || typeof r !== 'object') continue;
        const ro = r as Record<string, unknown>;
        const nameVi = safeStr(ro.name_vi, 100);
        if (!nameVi) continue;

        const rCat = safeStr(ro.rule_category, 30);
        const rScope = safeStr(ro.charge_scope, 30);
        const rUnit = safeStr(ro.unit, 20);
        const amtRaw =
          typeof ro.amount === 'number' && Number.isFinite(ro.amount) && ro.amount >= 0 && ro.amount <= 500000000
            ? ro.amount
            : null;

        const validCurrencies = new Set(['VND', 'USD', 'GBP', 'CAD', 'AUD', 'EUR', 'NZD']);
        const rCurrency = safeStr(ro.currency, 8).toUpperCase();
        rules.push({
          rule_category: (validRuleCats.has(rCat) ? rCat : 'CONDITION_NOTE') as ExcelAiRuleExtraction['rule_category'],
          charge_scope: (validScopes.has(rScope) ? rScope : 'SHIPMENT_CONDITIONAL') as ExcelAiRuleExtraction['charge_scope'],
          name_vi: nameVi,
          amount: amtRaw,
          unit: (validUnits.has(rUnit) ? rUnit : 'NOTE_ONLY') as ExcelAiRuleExtraction['unit'],
          currency: validCurrencies.has(rCurrency) ? rCurrency : 'VND',
          target_region: safeStr(ro.target_region, 24).toUpperCase() || 'MULTI_ZONE',
          source_cell_or_row: safeStr(ro.source_cell_or_row, 24) || 'Note',
          condition_summary: safeStr(ro.condition_summary, 240),
        });
      }

      out.push({
        sheet_name: sheetName,
        sheet_role: (validRoles.has(roleRaw) ? roleRaw : 'RATE_TABLE') as ExcelSheetAiInsight['sheet_role'],
        carrier_detected: safeStr(obj.carrier_detected, 24).toUpperCase() || 'UNKNOWN',
        direction: (validDirs.has(dirRaw) ? dirRaw : 'UNKNOWN') as ExcelSheetAiInsight['direction'],
        fuel_status: (validStatus.has(fuelRaw) ? fuelRaw : 'UNKNOWN') as ExcelSheetAiInsight['fuel_status'],
        fuel_quote: obj.fuel_quote ? safeStr(obj.fuel_quote, 160) : null,
        vat_status: (validStatus.has(vatRaw) ? vatRaw : 'UNKNOWN') as ExcelSheetAiInsight['vat_status'],
        vat_percent: vatPctRaw,
        vat_quote: obj.vat_quote ? safeStr(obj.vat_quote, 160) : null,
        dim_divisor_hint: obj.dim_divisor_hint ? safeStr(obj.dim_divisor_hint, 60) : null,
        effective_date_hint: obj.effective_date_hint ? safeStr(obj.effective_date_hint, 60) : null,
        missed_table_alert: obj.missed_table_alert ? safeStr(obj.missed_table_alert, 200) : null,
        extracted_rules: rules,
        ai_notes: safeStr(obj.ai_notes, 280),
      });
    }
    return out;
  }

  /**
   * Rule BE-31 & BE-32: Translate user's Vietnamese/English natural logistics query into bounded filter JSON.
   * AI NEVER guesses prices or generates fake carriers — it only produces query parameters for real P0 lookup.
   */
  public async parseNaturalQuoteQuery(queryText: string): Promise<ParsedNaturalQuoteIntent> {
    const cleanQ = queryText.replace(/\s+/g, ' ').trim().slice(0, 300);
    return guardAmbiguousWeight(cleanQ, await this.parseNaturalQuoteQueryRaw(cleanQ));
  }

  private async parseNaturalQuoteQueryRaw(cleanQ: string): Promise<ParsedNaturalQuoteIntent> {
    const fallback = this.fallbackParseNaturalQuoteQuery(cleanQ);
    if (!this.apiKey || !cleanQ) {
      return fallback;
    }

    const prompt = `Bạn là bộ phân tích câu tìm kiếm bảng giá vận chuyển quốc tế K33 (BE-32).
Nhiệm vụ: Dịch câu yêu cầu sau thành ĐÚNG 1 JSON Object chứa bộ lọc tìm kiếm trong Kho P0. TUYỆT ĐỐI không bịa giá tiền hay tên đại lý.

Quy tắc:
- country: Tên quốc gia bằng tiếng Anh để khớp bảng Zone (VD: "USA", "United Kingdom", "Australia", "Canada", "Germany", "Japan", "Singapore", "China"...), null nếu không nêu.
- region: Mã vùng ("USA", "UK", "AU", "CANADA", "EU", "NZ", "ALL"), "ALL" nếu cần dò qua bảng Zone theo country.
- weight_kg: Số kg nêu trong câu (VD 0.5, 5, 10), null nếu không nói rõ cân nặng.
- top_n: Số lượng kết quả tốt nhất muốn xem (mặc định 5, nếu nói "3 đại lý" thì 3, tối đa 20).
- group_by_partner: true nếu người dùng hỏi theo "đại lý" / "nhà cung cấp" / "hãng tốt nhất", else false.
- carrier_filter: "DHL" | "UPS" | "FEDEX" | null.
- service_variant: "DOC" (nếu hỏi tài liệu/chứng từ), "PKG" (hàng hóa/kiện), else null.
- commodity_hint: tên hàng đặc biệt nếu có (VD "TPCN", "mỹ phẩm", "đông lạnh", "pin"), else null.
- intent_summary: Câu tóm tắt tiếng Việt ngắn gọn bộ lọc đã hiểu.

Câu người dùng: "${cleanQ}"`;


    try {
      const response = await this.ask(prompt, { json: true, timeoutMs: 8000 });
      if (!response.ok) return fallback;
      const text = response.text;
      if (!text) return fallback;

      const parsed = JSON.parse(text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()) as Record<string, unknown>;
      const validRegions = new Set(['ALL', 'USA', 'UK', 'AU', 'CANADA', 'EU', 'NZ']);
      const validCarriers = new Set(['DHL', 'UPS', 'FEDEX']);

      const weightRaw = typeof parsed.weight_kg === 'number' && parsed.weight_kg >= 0.1 && parsed.weight_kg <= 10000
        ? parsed.weight_kg
        : null;
      const topNRaw = typeof parsed.top_n === 'number' && parsed.top_n >= 1 && parsed.top_n <= 20
        ? Math.round(parsed.top_n)
        : fallback.top_n;
      const carrierRaw = typeof parsed.carrier_filter === 'string' ? parsed.carrier_filter.toUpperCase() : '';
      const regionRaw = typeof parsed.region === 'string' ? parsed.region.toUpperCase() : '';

      return {
        country: typeof parsed.country === 'string' && parsed.country.trim() ? parsed.country.trim().slice(0, 60) : fallback.country,
        region: validRegions.has(regionRaw) ? regionRaw : fallback.region,
        weight_kg: weightRaw ?? fallback.weight_kg,
        top_n: topNRaw,
        group_by_partner: typeof parsed.group_by_partner === 'boolean' ? parsed.group_by_partner : fallback.group_by_partner,
        carrier_filter: validCarriers.has(carrierRaw) ? carrierRaw : fallback.carrier_filter,
        service_variant: parsed.service_variant === 'DOC' || parsed.service_variant === 'PKG' ? parsed.service_variant : fallback.service_variant,
        commodity_hint: typeof parsed.commodity_hint === 'string' && parsed.commodity_hint.trim() ? parsed.commodity_hint.trim().slice(0, 40) : fallback.commodity_hint,
        parsed_by: 'AI',
        intent_summary:
          typeof parsed.intent_summary === 'string' && parsed.intent_summary.trim()
            ? parsed.intent_summary.trim().slice(0, 160)
            : fallback.intent_summary,
      };
    } catch {
      return fallback;
    }
  }

  private fallbackParseNaturalQuoteQuery(q: string): ParsedNaturalQuoteIntent {
    const normalizedQ = q.normalize('NFC');
    const u = normalizedQ.toUpperCase();
    const hasWord = (pattern: string): boolean =>
      new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, 'iu').test(normalizedQ);

    let country: string | null = null;
    let region: string | null = 'ALL';

    if (hasWord('MALAYSIA|MALAI|MÃ\\s*LAI')) {
      country = 'Malaysia';
    } else if (hasWord('THÁI\\s*LAN|THÁI|THAILAND')) {
      country = 'Thailand';
    } else if (hasWord('CAMPUCHIA|CAMBODIA|CAM\\s*BỐT')) {
      country = 'Cambodia';
    } else if (hasWord('LÀO|LAOS')) {
      country = 'Laos';
    } else if (hasWord('MYANMAR|MIẾN\\s*ĐIỆN')) {
      country = 'Myanmar';
    } else if (hasWord('NEW\\s*ZEALAND|NZ|NIU\\s*DI-?LÂN')) {
      country = 'New Zealand';
    } else if (hasWord('(?:NƯỚC\\s+)?MỸ(?!\\s*PHẨM)|USA|HOA KỲ|UNITED STATES|US|(?:ĐI|ĐẾN|SANG|QUA|TỚI)\\s+MY')) {
      // "mỹ phẩm" là loại hàng, không phải nước Mỹ
      country = 'USA';
      region = 'USA';
    } else if (hasWord('UK|UNITED KINGDOM|NƯỚC ANH|ANH QUỐC|(?:ĐI|ĐẾN|SANG|QUA|TỚI)\\s+ANH')) {
      country = 'United Kingdom';
      region = 'UK';
    } else if (hasWord('ÚC|AUSTRALIA|NƯỚC ÚC|(?:ĐI|ĐẾN|SANG|QUA|TỚI)\\s+UC')) {
      country = 'Australia';
      region = 'AU';
    } else if (hasWord('CANADA|CA')) {
      country = 'Canada';
      region = 'CANADA';
    } else if (hasWord('NHẬT BẢN|NHẬT|JAPAN')) {
      country = 'Japan';
    } else if (hasWord('TRUNG QUỐC|CHINA')) {
      country = 'China';
    } else if (hasWord('ĐỨC|GERMANY')) {
      country = 'Germany';
      region = 'EU';
    } else if (hasWord('PHÁP|FRANCE')) {
      country = 'France';
      region = 'EU';
    } else if (hasWord('HÀN QUỐC|HÀN|KOREA')) {
      country = 'Korea';
    } else if (hasWord('SINGAPORE|SING')) {
      country = 'Singapore';
    } else if (hasWord('ĐÀI LOAN|TAIWAN')) {
      country = 'Taiwan';
      // Các nước thêm sau đứng cuối: câu nhắc cả nước cũ ("Trung Quốc qua Hồng Kông") vẫn ra nước cũ.
      // Không nhận "HK" đứng riêng: hay dùng cho "hàng không".
    } else if (hasWord('HỒNG\\s*KÔNG|HONG\\s*KONG')) {
      country = 'Hong Kong';
    } else if (hasWord('MA\\s*CAO|MACAU|MACAO')) {
      country = 'Macau';
    } else if (hasWord('ẤN\\s*ĐỘ|INDIA')) {
      country = 'India';
    } else if (hasWord('INDONESIA')) {
      country = 'Indonesia';
    } else if (hasWord('PHILIPPINES|PHILIPPIN|PHI-?LÍP-?PIN')) {
      country = 'Philippines';
    }

    const wMatch = q.replace(',', '.').match(/(\d+(?:\.\d+)?)\s*kg/i);
    const weightKg = wMatch ? parseFloat(wMatch[1]) : null;

    const topMatch = q.match(/(?:top\s*|cho\s*tôi\s*)(\d+)\s*(?:đại lý|nhà cung cấp|hãng|tuyến|phương án)/i);
    const topN = topMatch ? Math.min(Math.max(parseInt(topMatch[1], 10), 1), 20) : 5;

    const groupByPartner = /đại lý|nhà cung cấp|ncc/i.test(q);
    const carrierFilter = u.includes('DHL') ? 'DHL' : u.includes('UPS') ? 'UPS' : u.includes('FEDEX') ? 'FEDEX' : null;
    const variant = /tài liệu|chứng từ|document|\bdoc\b/i.test(q)
      ? 'DOC'
      : /hàng hóa|kiện|parcel/i.test(q)
        ? 'PKG'
        : null;

    return {
      country,
      region,
      weight_kg: weightKg,
      top_n: topN,
      group_by_partner: groupByPartner,
      carrier_filter: carrierFilter,
      service_variant: variant,
      commodity_hint: null,
      parsed_by: 'RULE_FALLBACK',
      intent_summary: `Lọc kho P0${country ? ` đi ${country}` : ''}${weightKg ? ` (${weightKg} kg)` : ''}${groupByPartner ? ` · Top ${topN} đại lý` : ''}`,
    };
  }

  /** Tách câu "US 10%, còn lại 8%" thành mức từng sheet. Trả null khi AI không trả lời được. */
  public async splitSheetRates(category: 'FUEL' | 'VAT', sheets: string[], text: string): Promise<unknown> {
    const name = category === 'FUEL' ? 'phụ phí xăng dầu (PPXD)' : 'thuế VAT';
    const prompt = `Người nhập giá trả lời về ${name} cho nhiều sheet trong một câu. Tách câu đó theo từng sheet.
Danh sách sheet (dùng đúng nguyên văn): ${JSON.stringify(sheets)}
Câu trả lời: ${JSON.stringify(text.slice(0, 600))}
Quy tắc: chỉ ghi sheet mà câu nói tới; "còn lại" hoặc "tất cả" mới được áp cho các sheet khác; không tự thêm số.
Trả về JSON: {"rows":[{"sheet":"...","status":"INCLUDED"|"EXCL","rate_percent":number}]}
status INCLUDED nghĩa là đã gồm trong giá; EXCL là cộng thêm rate_percent.`;
    try {
      const response = await this.ask(prompt, { json: true, timeoutMs: 20000 });
      if (!response.ok || !response.text) return null;
      return JSON.parse(response.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()) as unknown;
    } catch {
      return null;
    }
  }

  public async interpretClarificationAnswer(params: {
    category: string;
    questionVi: string;
    contextVi: string;
    freeTextAnswer: string;
    /** Lựa chọn có sẵn của câu: AI chỉ được chọn một trong số này, không tự đặt hành động khác */
    options?: Array<{ value: string; label: string }>;
  }): Promise<InterpretedClarificationAction> {
    const fallback = this.fallbackInterpretClarificationAnswer(params);
    if (!this.isConfigured()) {
      return fallback;
    }
    if (params.options && params.options.length > 0) return this.pickOptionFromAnswer({ ...params, options: params.options }, fallback);

    const todayStr = vnToday();
    const prompt = `Bạn là trợ lý chuẩn hóa câu trả lời nghiệp vụ bảng giá Logistics K33 (BE-32: không tự bịa số, chỉ trích xuất từ câu trả lời của người dùng).
Ngày hôm nay là: ${todayStr}.
Loại câu hỏi: ${params.category}
Câu hỏi: ${params.questionVi}
Ngữ cảnh: ${params.contextVi}
Câu trả lời của Ops: "${params.freeTextAnswer.trim().slice(0, 400)}"

Hãy trả về JSON đúng 1 object với schema sau:
{
  "action": "SET_EFFECTIVE_DATE" | "SET_FUEL" | "SET_VAT" | "SET_SURCHARGE_AMOUNT" | "REVIEW_RULE" | "ACK_ALERT" | "UNRESOLVED",
  "effective_from": "YYYY-MM-DD hoặc null",
  "fuel_status": "INCLUDED" | "EXCL" | "UNKNOWN" | null,
  "fuel_rate_percent": number | null,
  "vat_status": "INCLUDED" | "EXCL" | "UNKNOWN" | null,
  "vat_rate_percent": number | null,
  "surcharge_amount": number | null,
  "surcharge_unit": "PER_KG" | "PER_SHIPMENT" | "PERCENT" | null,
  "rule_status": "APPROVED" | "HOLD" | null,
  "note": "string ngắn gọn",
  "summary_vi": "tóm tắt hành động bằng tiếng Việt"
}`;


    try {
      const response = await this.ask(prompt, { json: true, timeoutMs: 10000 });
      if (!response.ok) return fallback;
      const text = response.text;
      if (!text) return fallback;

      const parsed = JSON.parse(text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()) as Record<string, unknown>;
      const validActions = new Set([
        'SET_EFFECTIVE_DATE',
        'SET_FUEL',
        'SET_VAT',
        'SET_SURCHARGE_AMOUNT',
        'REVIEW_RULE',
        'ACK_ALERT',
        'UNRESOLVED',
      ]);
      const action = typeof parsed.action === 'string' && validActions.has(parsed.action)
        ? (parsed.action as InterpretedClarificationAction['action'])
        : fallback.action;

      if (action === 'UNRESOLVED') return fallback;

      return {
        action,
        effective_from: typeof parsed.effective_from === 'string' ? parsed.effective_from : fallback.effective_from,
        fuel_status:
          parsed.fuel_status === 'INCLUDED' || parsed.fuel_status === 'EXCL' || parsed.fuel_status === 'UNKNOWN'
            ? parsed.fuel_status
            : fallback.fuel_status,
        fuel_rate_percent:
          typeof parsed.fuel_rate_percent === 'number' && parsed.fuel_rate_percent >= 0 && parsed.fuel_rate_percent <= 200
            ? parsed.fuel_rate_percent
            : fallback.fuel_rate_percent,
        vat_status:
          parsed.vat_status === 'INCLUDED' || parsed.vat_status === 'EXCL' || parsed.vat_status === 'UNKNOWN'
            ? parsed.vat_status
            : fallback.vat_status,
        vat_rate_percent:
          typeof parsed.vat_rate_percent === 'number' && parsed.vat_rate_percent >= 0 && parsed.vat_rate_percent <= 100
            ? parsed.vat_rate_percent
            : fallback.vat_rate_percent,
        surcharge_amount:
          typeof parsed.surcharge_amount === 'number' && parsed.surcharge_amount >= 0 && parsed.surcharge_amount <= 500000000
            ? parsed.surcharge_amount
            : fallback.surcharge_amount,
        surcharge_unit:
          parsed.surcharge_unit === 'PER_KG' || parsed.surcharge_unit === 'PER_SHIPMENT' || parsed.surcharge_unit === 'PERCENT'
            ? parsed.surcharge_unit
            : fallback.surcharge_unit,
        rule_status:
          parsed.rule_status === 'APPROVED' || parsed.rule_status === 'HOLD'
            ? parsed.rule_status
            : fallback.rule_status,
        note: typeof parsed.note === 'string' ? parsed.note.slice(0, 200) : params.freeTextAnswer.trim().slice(0, 200),
        interpreted_by: 'AI',
        summary_vi:
          typeof parsed.summary_vi === 'string' && parsed.summary_vi.trim()
            ? parsed.summary_vi.trim().slice(0, 180)
            : fallback.summary_vi,
      };
    } catch {
      return fallback;
    }
  }

  /** Câu gõ tay cho câu có lựa chọn sẵn: chỉ ánh xạ về một lựa chọn, không hiểu thì UNRESOLVED */
  private async pickOptionFromAnswer(
    params: { questionVi: string; contextVi: string; freeTextAnswer: string; options: Array<{ value: string; label: string }> },
    fallback: InterpretedClarificationAction,
  ): Promise<InterpretedClarificationAction> {
    const list = params.options.map((o) => `- value="${o.value}": ${o.label}`).join('\n');
    const prompt = `Bạn chuẩn hóa câu trả lời của Ops cho một câu hỏi bảng giá Logistics. Không bịa, không suy diễn thêm.
Câu hỏi: ${params.questionVi}
Ngữ cảnh: ${params.contextVi}
Các lựa chọn có sẵn:
${list}
Câu trả lời của Ops: "${params.freeTextAnswer.trim().slice(0, 400)}"

Câu trả lời ứng với đúng MỘT lựa chọn nào? Nếu không rõ, mâu thuẫn, hoặc ý khác hẳn các lựa chọn thì option_value = null.
Trả về JSON: { "option_value": string | null, "summary_vi": "tóm tắt ngắn bằng tiếng Việt" }`;
    const unresolved = { ...fallback, action: 'UNRESOLVED' as const, option_value: null };
    try {
      const response = await this.ask(prompt, { json: true, timeoutMs: 10000 });
      if (!response.ok || !response.text) return unresolved;
      const parsed = JSON.parse(response.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()) as Record<string, unknown>;
      const picked = params.options.find((o) => o.value === parsed.option_value);
      if (!picked) return unresolved;
      return {
        action: 'ACK_ALERT',
        option_value: picked.value,
        note: params.freeTextAnswer.trim().slice(0, 200),
        interpreted_by: 'AI',
        summary_vi:
          typeof parsed.summary_vi === 'string' && parsed.summary_vi.trim() ? parsed.summary_vi.trim().slice(0, 180) : picked.label,
      };
    } catch {
      return unresolved;
    }
  }

  private fallbackInterpretClarificationAnswer(params: {
    category: string;
    freeTextAnswer: string;
  }): InterpretedClarificationAction {
    const raw = params.freeTextAnswer.trim();
    const norm = raw.replace(',', '.');
    const lower = norm.toLowerCase();

    if (params.category === 'EFFECTIVE_DATE') {
      if (
        lower.includes('hôm nay') ||
        lower.includes('hom nay') ||
        lower.includes('today') ||
        lower.includes('bây giờ') ||
        lower.includes('hiện tại')
      ) {
        const todayStr = vnToday();
        return {
          action: 'SET_EFFECTIVE_DATE',
          effective_from: todayStr,
          interpreted_by: 'RULE_FALLBACK',
          summary_vi: `Áp dụng từ hôm nay (${todayStr})`,
        };
      }
      if (lower.includes('ngày mai') || lower === 'mai') {
        const tmr = plusDaysIso(vnToday(), 1);
        return {
          action: 'SET_EFFECTIVE_DATE',
          effective_from: tmr,
          interpreted_by: 'RULE_FALLBACK',
          summary_vi: `Áp dụng từ ngày mai (${tmr})`,
        };
      }
      const isoMatch = norm.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
      if (isoMatch) {
        const y = isoMatch[1];
        const m = isoMatch[2].padStart(2, '0');
        const d = isoMatch[3].padStart(2, '0');
        return {
          action: 'SET_EFFECTIVE_DATE',
          effective_from: `${y}-${m}-${d}`,
          interpreted_by: 'RULE_FALLBACK',
          summary_vi: `Áp dụng ngày hiệu lực ${y}-${m}-${d}`,
        };
      }
      const vnMatch = norm.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
      if (vnMatch) {
        const d = vnMatch[1].padStart(2, '0');
        const m = vnMatch[2].padStart(2, '0');
        const y = vnMatch[3];
        return {
          action: 'SET_EFFECTIVE_DATE',
          effective_from: `${y}-${m}-${d}`,
          interpreted_by: 'RULE_FALLBACK',
          summary_vi: `Áp dụng ngày hiệu lực ${y}-${m}-${d}`,
        };
      }
    }

    const hasNegatedIncluded =
      lower.includes('chưa bao gồm') ||
      lower.includes('chưa gồm') ||
      lower.includes('không bao gồm') ||
      lower.includes('chưa có') ||
      lower.includes('excl');

    if (params.category === 'FUEL') {
      if (
        !hasNegatedIncluded &&
        (lower.includes('bao gồm') || lower.includes('included') || lower.includes('đã gồm'))
      ) {
        return {
          action: 'SET_FUEL',
          fuel_status: 'INCLUDED',
          fuel_rate_percent: 0,
          interpreted_by: 'RULE_FALLBACK',
          summary_vi: 'Đã bao gồm PPXD (INCLUDED)',
        };
      }
      const pctMatch = norm.match(/(\d+(?:\.\d+)?)\s*%?/);
      if (pctMatch) {
        const pct = parseFloat(pctMatch[1]);
        return {
          action: 'SET_FUEL',
          fuel_status: 'EXCL',
          fuel_rate_percent: pct,
          interpreted_by: 'RULE_FALLBACK',
          summary_vi: `Chưa gồm PPXD — thu thêm ${pct}%`,
        };
      }
    }

    if (params.category === 'VAT') {
      if (
        !hasNegatedIncluded &&
        (lower.includes('bao gồm') || lower.includes('included') || lower.includes('đã gồm'))
      ) {
        return {
          action: 'SET_VAT',
          vat_status: 'INCLUDED',
          vat_rate_percent: 0,
          interpreted_by: 'RULE_FALLBACK',
          summary_vi: 'Đã bao gồm VAT (INCLUDED)',
        };
      }
      if (lower.includes('miễn') || lower.includes('không vat') || lower.includes('0%')) {
        return {
          action: 'SET_VAT',
          vat_status: 'EXCL',
          vat_rate_percent: 0,
          interpreted_by: 'RULE_FALLBACK',
          summary_vi: 'Không áp dụng VAT (EXCL 0%)',
        };
      }
      const pctMatch = norm.match(/(\d+(?:\.\d+)?)\s*%?/);
      if (pctMatch) {
        const pct = parseFloat(pctMatch[1]);
        return {
          action: 'SET_VAT',
          vat_status: 'EXCL',
          vat_rate_percent: pct,
          interpreted_by: 'RULE_FALLBACK',
          summary_vi: `Chưa gồm VAT — thu thêm ${pct}%`,
        };
      }
    }

    if (params.category === 'SURCHARGE_AMOUNT' || params.category === 'REMOTE_ZIP') {
      if (lower.includes('hold') || lower.includes('giữ') || lower.includes('khóa')) {
        return {
          action: 'SET_SURCHARGE_AMOUNT',
          rule_status: 'HOLD',
          note: raw,
          interpreted_by: 'RULE_FALLBACK',
          summary_vi: 'Giữ (HOLD) phụ phí — chưa cho báo giá tự động',
        };
      }
      const numMatch = norm.replace(/[,._]/g, '').match(/(\d+)/);
      if (numMatch) {
        let amt = parseFloat(numMatch[1]);
        if (lower.includes('k') && amt < 10000) amt *= 1000;
        const unit: 'PER_KG' | 'PER_SHIPMENT' | 'PERCENT' = lower.includes('/kg') || lower.includes('per kg')
          ? 'PER_KG'
          : lower.includes('%')
            ? 'PERCENT'
            : 'PER_SHIPMENT';
        return {
          action: 'SET_SURCHARGE_AMOUNT',
          surcharge_amount: amt,
          surcharge_unit: unit,
          rule_status: 'APPROVED',
          note: raw,
          interpreted_by: 'RULE_FALLBACK',
          summary_vi: `Cập nhật mức thu ${amt.toLocaleString('vi-VN')} (${unit})`,
        };
      }
    }

    if (params.category === 'UNSUPPORTED_RULE') {
      const isHold = lower.includes('hold') || lower.includes('giữ');
      return {
        action: 'REVIEW_RULE',
        rule_status: isHold ? 'HOLD' : 'APPROVED',
        note: raw,
        interpreted_by: 'RULE_FALLBACK',
        summary_vi: isHold ? 'Giữ quy tắc ở trạng thái HOLD' : 'Xác nhận quy tắc (APPROVED)',
      };
    }

    if (params.category === 'AI_NOTE') {
      return {
        action: 'ACK_ALERT',
        note: raw,
        interpreted_by: 'RULE_FALLBACK',
        summary_vi: `Đã ghi nhận xử lý: ${raw.slice(0, 80)}`,
      };
    }

    return {
      action: 'UNRESOLVED',
      note: raw,
      interpreted_by: 'RULE_FALLBACK',
      summary_vi: 'Chưa hiểu rõ câu trả lời — vui lòng chọn đáp án gợi ý hoặc nhập số cụ thể.',
    };
  }
}
