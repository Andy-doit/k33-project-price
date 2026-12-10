/**
 * Nhớ câu trả lời của AI theo đúng nội dung đã gửi: cùng file, cùng model thì dùng lại,
 * không tốn token và không ra kết quả khác. Chỉ bật khi máy chủ đặt K33_AI_CACHE_DIR.
 */
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface CacheKeyInput {
  provider: string;
  model: string;
  prompt: string;
  json?: boolean;
  file?: { mimeType: string; data: string };
}

function cachePath(input: CacheKeyInput): string | null {
  const dir = process.env.K33_AI_CACHE_DIR;
  if (!dir) return null;
  const key = createHash('sha256')
    .update(JSON.stringify([input.provider, input.model, input.prompt, Boolean(input.json), input.file?.mimeType, input.file?.data]))
    .digest('hex');
  return path.join(dir, `${key}.txt`);
}

export function readCachedReply(input: CacheKeyInput): string | null {
  const file = cachePath(input);
  return file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

/** Câu trả lời hỏng không được nhớ, để lần sau còn đọc lại. */
export function writeCachedReply(input: CacheKeyInput, text: string): void {
  const file = cachePath(input);
  if (!file || !text.trim()) return;
  if (input.json) {
    try {
      JSON.parse(text);
    } catch {
      return;
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}
