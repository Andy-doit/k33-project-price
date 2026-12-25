import * as fs from 'fs';
import * as path from 'path';
import { parseEnv } from 'util';

/**
 * Cấu hình máy chủ (backend/.env, trên VPS là link tới shared/backend.env) phải có hiệu lực trước khi
 * nạp các module khác, vì có module đọc biến ngay lúc nạp (khóa mã tham chiếu K33_REF_SECRET).
 * - Biến đã có trong môi trường (pm2, dòng lệnh) giữ nguyên, file không ghi đè.
 * - Key và công tắc AI không nạp ở đây: phần AI tự đọc file mỗi lần để "Gỡ key" trên giao diện có hiệu lực ngay.
 */
const MANAGED_BY_AI = /^AI_|_API_KEY$|_MODEL$/;

export function envFilePath(): string {
  return process.env.K33_ENV_FILE?.trim() || path.resolve(__dirname, '..', '.env');
}

/** Trả về tên các biến vừa nạp (không trả giá trị). */
export function loadBackendEnv(file: string = envFilePath(), env: NodeJS.ProcessEnv = process.env): string[] {
  let text: string;
  try {
    // Bỏ BOM đầu file (lưu bằng Notepad): không thì biến đầu tiên mang tên sai, bị bỏ qua lặng lẽ (F174)
    text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return [];
  }
  const loaded: string[] = [];
  for (const [name, value] of Object.entries(parseEnv(text))) {
    if (MANAGED_BY_AI.test(name) || env[name] !== undefined) continue;
    env[name] = value;
    loaded.push(name);
  }
  return loaded;
}

loadBackendEnv();
