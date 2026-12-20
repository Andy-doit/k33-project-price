// Nạp trước mọi test (node --require): không dùng backend/.env thật (key AI, AI_ENABLED).
// Prisma client tự nạp backend/.env vào process.env nhưng không ghi đè biến đã có,
// nên đặt sẵn các biến AI bằng chuỗi rỗng; còn file cấu hình AI thì trỏ sang thư mục tạm.
const os = require('node:os');
const path = require('node:path');

process.env.K33_ENV_FILE = path.join(os.tmpdir(), `k33-test-env-${process.pid}`, '.env');
for (const name of ['AI_ENABLED', 'AI_PROVIDER', 'GEMINI_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GROQ_API_KEY', 'GEMINI_MODEL', 'OPENAI_MODEL', 'ANTHROPIC_MODEL']) {
  process.env[name] = '';
}
process.env.AI_PROBE_ON_BOOT = 'off';
