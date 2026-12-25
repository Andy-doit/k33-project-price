import Anthropic from '@anthropic-ai/sdk';

/** Cách gọi từng nhà cung cấp AI. Mọi nơi khác chỉ thấy một dạng: gửi lời nhắc (kèm file), nhận chữ. */

export type ProviderId = 'gemini' | 'openai' | 'anthropic';

export const PROVIDERS: Record<
  ProviderId,
  { label: string; keyEnv: string; modelEnv: string; defaultModel: string; keyHint: string }
> = {
  gemini: {
    label: 'Google Gemini',
    keyEnv: 'GEMINI_API_KEY',
    modelEnv: 'GEMINI_MODEL',
    defaultModel: 'gemini-3-flash-preview',
    keyHint: 'AIza...',
  },
  openai: {
    label: 'OpenAI (GPT)',
    keyEnv: 'OPENAI_API_KEY',
    modelEnv: 'OPENAI_MODEL',
    defaultModel: 'gpt-5.6-terra',
    keyHint: 'sk-...',
  },
  anthropic: {
    label: 'Anthropic (Claude)',
    keyEnv: 'ANTHROPIC_API_KEY',
    modelEnv: 'ANTHROPIC_MODEL',
    defaultModel: 'claude-opus-5-5',
    keyHint: 'sk-ant-...',
  },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

export interface LlmRequest {
  provider: ProviderId;
  apiKey: string;
  model: string;
  prompt: string;
  /** Ảnh hoặc PDF dạng base64. */
  file?: { mimeType: string; data: string };
  /** Yêu cầu câu trả lời là JSON. */
  json?: boolean;
  timeoutMs: number;
}

/** status 0 không dùng: lỗi mạng được ném ra; quá giờ ném lỗi tên AbortError. */
export interface LlmReply {
  ok: boolean;
  status: number;
  text: string;
  /** Nhà cung cấp không trả thì bỏ trống. */
  usage?: { inputTokens: number; outputTokens: number };
  /** Lời báo lỗi của nhà cung cấp (không chứa khoá), để biết vì sao bị từ chối */
  error?: string;
}

/** Lấy câu báo lỗi trong thân phản hồi lỗi; cắt ngắn, che mọi chuỗi giống khoá */
async function providerError(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.text()).slice(0, 2000);
    let message = body;
    try {
      const parsed = JSON.parse(body) as { error?: { message?: string } | string };
      message = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message ?? body;
    } catch {
      // thân lỗi không phải JSON: giữ nguyên chữ
    }
    return message.replace(/(sk|AIza)[-\w]{8,}/g, '[ẩn]').slice(0, 300) || undefined;
  } catch {
    return undefined;
  }
}

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const OPENAI_BASE = 'https://api.openai.com/v1';
const ANTHROPIC_BASE = 'https://api.anthropic.com';
type ImageType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

function stripFence(text: string): string {
  return text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
}

function abortError(): Error {
  const err = new Error('timeout');
  err.name = 'AbortError';
  return err;
}

/**
 * Gọi và đọc hết thân trả lời trong cùng một giới hạn giờ (BE-23). fetch xong khi mới có header;
 * nếu huỷ giờ lúc đó thì nhà cung cấp gửi header rồi treo phần thân sẽ làm lời gọi (và hàng đợi đọc file) treo mãi.
 */
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const body = await res.arrayBuffer();
    const noBody = [101, 204, 205, 304].includes(res.status);
    return new Response(noBody ? null : body, { status: res.status, statusText: res.statusText, headers: res.headers });
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(req: LlmRequest): Promise<LlmReply> {
  const parts: Array<Record<string, unknown>> = [{ text: req.prompt }];
  if (req.file) parts.push({ inlineData: { mimeType: req.file.mimeType, data: req.file.data } });
  const response = await fetchWithTimeout(
    `${GEMINI_BASE}/${req.model}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': req.apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0, ...(req.json ? { responseMimeType: 'application/json' } : {}) },
      }),
    },
    req.timeoutMs,
  );
  if (!response.ok) return { ok: false, status: response.status, text: '', error: await providerError(response) };
  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  };
  const meta = data.usageMetadata;
  const usage = meta && {
    inputTokens: meta.promptTokenCount ?? 0,
    outputTokens: (meta.candidatesTokenCount ?? 0) + (meta.thoughtsTokenCount ?? 0),
  };
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  return { ok: true, status: response.status, text: req.json ? stripFence(text) : text, ...(usage ? { usage } : {}) };
}

async function callOpenAi(req: LlmRequest): Promise<LlmReply> {
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: req.prompt }];
  if (req.file) {
    const url = `data:${req.file.mimeType};base64,${req.file.data}`;
    content.push(
      req.file.mimeType === 'application/pdf'
        ? { type: 'file', file: { filename: 'bang-gia.pdf', file_data: url } }
        : { type: 'image_url', image_url: { url } },
    );
  }
  const response = await fetchWithTimeout(
    `${OPENAI_BASE}/chat/completions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${req.apiKey}` },
      body: JSON.stringify({ model: req.model, messages: [{ role: 'user', content }] }),
    },
    req.timeoutMs,
  );
  if (!response.ok) return { ok: false, status: response.status, text: '', error: await providerError(response) };
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = data.choices?.[0]?.message?.content ?? '';
  const usage = data.usage && {
    inputTokens: data.usage.prompt_tokens ?? 0,
    outputTokens: data.usage.completion_tokens ?? 0,
  };
  return { ok: true, status: response.status, text: req.json ? stripFence(text) : text, ...(usage ? { usage } : {}) };
}

function anthropicClient(apiKey: string, timeoutMs: number): Anthropic {
  // Chỉ dùng key người dùng cấp: không nhận token hay địa chỉ khác từ biến môi trường của máy.
  return new Anthropic({ apiKey, authToken: null, baseURL: ANTHROPIC_BASE, timeout: timeoutMs, maxRetries: 0 });
}

async function callAnthropic(req: LlmRequest): Promise<LlmReply> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (req.file?.mimeType === 'application/pdf') {
    content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: req.file.data } });
  } else if (req.file) {
    content.push({
      type: 'image',
      source: { type: 'base64', media_type: req.file.mimeType as ImageType, data: req.file.data },
    });
  }
  content.push({ type: 'text', text: req.prompt });

  try {
    const stream = anthropicClient(req.apiKey, req.timeoutMs).beta.messages.stream(
      {
        model: req.model,
        max_tokens: 32000,
        messages: [{ role: 'user', content }],
        // Đọc và trích dữ liệu, không cần suy luận sâu.
        ...(/haiku/.test(req.model) ? {} : { output_config: { effort: 'low' as const } }),
        // Bị bộ lọc an toàn từ chối thì máy chủ Anthropic tự chuyển sang mô hình dự phòng.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      },
      { signal: AbortSignal.timeout(req.timeoutMs) },
    );
    const message = await stream.finalMessage();
    const usage = {
      inputTokens:
        message.usage.input_tokens +
        (message.usage.cache_creation_input_tokens ?? 0) +
        (message.usage.cache_read_input_tokens ?? 0),
      outputTokens: message.usage.output_tokens,
    };
    // Bị cắt hoặc bị từ chối thì coi như không có kết quả, không dùng dữ liệu dở dang.
    if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
      return { ok: true, status: 200, text: '', usage };
    }
    const text = message.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
    return { ok: true, status: 200, text: req.json ? stripFence(text) : text, ...(usage ? { usage } : {}) };
  } catch (err) {
    if (err instanceof Anthropic.APIUserAbortError || err instanceof Anthropic.APIConnectionTimeoutError) {
      throw abortError();
    }
    if (err instanceof Anthropic.APIError && typeof err.status === 'number') {
      return { ok: false, status: err.status === 529 ? 503 : err.status, text: '' };
    }
    throw err;
  }
}

export function callLlm(req: LlmRequest): Promise<LlmReply> {
  if (req.provider === 'gemini') return callGemini(req);
  // Các mô hình này trả lời chậm hơn Gemini Flash nên được chờ lâu hơn.
  const slow = { ...req, timeoutMs: Math.max(req.timeoutMs * 4, 30000) };
  return req.provider === 'openai' ? callOpenAi(slow) : callAnthropic(slow);
}

/** Kiểm tra key và tên mô hình mà không tốn token. Trả mã HTTP (200 là được). */
export async function probeModel(provider: ProviderId, apiKey: string, model: string): Promise<number> {
  const timeoutMs = 8000;
  if (provider === 'anthropic') {
    try {
      await anthropicClient(apiKey, timeoutMs).models.retrieve(model);
      return 200;
    } catch (err) {
      if (err instanceof Anthropic.APIConnectionTimeoutError) throw abortError();
      if (err instanceof Anthropic.APIError && typeof err.status === 'number') return err.status;
      throw err;
    }
  }
  const response =
    provider === 'gemini'
      ? await fetchWithTimeout(`${GEMINI_BASE}/${model}`, { method: 'GET', headers: { 'x-goog-api-key': apiKey } }, timeoutMs)
      : await fetchWithTimeout(`${OPENAI_BASE}/models/${model}`, { method: 'GET', headers: { Authorization: `Bearer ${apiKey}` } }, timeoutMs);
  return response.status;
}

/** Danh sách mô hình mà key này dùng được; rỗng khi không lấy được. */
export async function listModels(provider: ProviderId, apiKey: string): Promise<string[]> {
  try {
    if (provider === 'anthropic') {
      const page = await anthropicClient(apiKey, 8000).models.list({ limit: 50 });
      return page.data.map((m) => m.id);
    }
    if (provider === 'openai') {
      const res = await fetchWithTimeout(`${OPENAI_BASE}/models`, { headers: { Authorization: `Bearer ${apiKey}` } }, 8000);
      if (!res.ok) return [];
      const data = (await res.json()) as { data?: Array<{ id: string }> };
      return (data.data ?? []).map((m) => m.id).filter((id) => /^(gpt|o\d)/.test(id)).sort();
    }
    const res = await fetchWithTimeout(`${GEMINI_BASE}?pageSize=100`, { headers: { 'x-goog-api-key': apiKey } }, 8000);
    if (!res.ok) return [];
    const data = (await res.json()) as { models?: Array<{ name: string; supportedGenerationMethods?: string[] }> };
    return (data.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''));
  } catch {
    return [];
  }
}
