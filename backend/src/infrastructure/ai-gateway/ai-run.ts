/**
 * Model người nạp file được chọn, và sổ đo mỗi lần AI đọc một file (token, chi phí, thời gian).
 */
import * as fs from 'fs';
import * as path from 'path';
import type { ProviderId } from './llm-providers';

/** "default" = nhà cung cấp và mô hình đang cấu hình trên máy chủ. */
export const DEFAULT_MODEL_CHOICE = 'default';

/** Giá USD cho 1 triệu token, mức Standard (tra ngày 2026-12-10). Dùng để ước tính, chưa trừ giảm giá cache. */
export const IMPORT_MODELS = [
  { id: 'gpt-6.2-sol', provider: 'openai', label: 'GPT-6.2 Sol', tier: 'Phân tích chuyên sâu', inputUsd: 2, outputUsd: 10 },
  { id: 'gpt-6.1-terra', provider: 'openai', label: 'GPT-6.1 Terra', tier: 'Cân bằng', inputUsd: 1, outputUsd: 5 },
  { id: 'gpt-6-luna', provider: 'openai', label: 'GPT-6 Luna', tier: 'Tiết kiệm', inputUsd: 0.1, outputUsd: 0.5 },
] as const satisfies ReadonlyArray<{ id: string; provider: ProviderId; label: string; tier: string; inputUsd: number; outputUsd: number }>;

export interface TokenUsage {
  inputTokens: number;
  /** Gồm cả token suy luận được tính phí. */
  outputTokens: number;
}

export interface AiUsageTotals extends TokenUsage {
  provider: ProviderId;
  model: string;
  calls: number;
  failedCalls: number;
  /** Câu trả lời lấy từ bộ nhớ, không gọi AI và không tốn token. */
  cachedCalls?: number;
  durationMs: number;
}

/** null = model chưa có bảng giá hoặc nhà cung cấp không trả số token; không coi là 0 đồng. */
export function estimateCostUsd(usage: Pick<AiUsageTotals, 'model' | 'calls' | 'failedCalls'> & TokenUsage): number | null {
  const price = IMPORT_MODELS.find((m) => m.id === usage.model);
  if (!price) return null;
  if (usage.calls > usage.failedCalls && usage.inputTokens === 0) return null;
  const cost = (usage.inputTokens * price.inputUsd + usage.outputTokens * price.outputUsd) / 1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export interface AiRunRecord extends AiUsageTotals {
  at: string;
  filename: string;
  fileSha256: string;
  /** false = chạy thử, không ghi vào bảng giá. */
  applied: boolean;
  costUsd: number | null;
  status: string;
  sheetsRead: number;
  sheetsFailed: number;
  aiRules: number;
  totalRows: number;
  blockerFindings: number;
  otherFindings: number;
}

const runLogPath = () =>
  process.env.K33_AI_RUN_LOG || path.resolve(__dirname, '..', '..', '..', '..', 'data', 'ai-runs.jsonl');

export function appendAiRun(record: AiRunRecord): void {
  fs.mkdirSync(path.dirname(runLogPath()), { recursive: true });
  fs.appendFileSync(runLogPath(), `${JSON.stringify(record)}\n`, 'utf8');
}

/** Các lần chạy của một file, mới nhất trước. */
export function listAiRuns(fileSha256: string, limit = 12): AiRunRecord[] {
  if (!fs.existsSync(runLogPath())) return [];
  return fs
    .readFileSync(runLogPath(), 'utf8')
    .split('\n')
    .filter((line) => line.includes(fileSha256))
    .map((line) => JSON.parse(line) as AiRunRecord)
    .reverse()
    .slice(0, limit);
}
