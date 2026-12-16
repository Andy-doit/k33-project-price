// Công tắc AI của máy chủ: tắt thì không gửi gì ra ngoài dù đã có key; bật lại thì dùng tiếp key cũ.
// Không đụng file .env thật: file cấu hình trỏ sang thư mục tạm, mọi lời gọi mạng bị chặn.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
require('tsconfig-paths').register({ baseUrl: path.join(root, 'dist'), paths: {
  '@domain/*': ['domain/*'], '@modules/*': ['modules/*'], '@infrastructure/*': ['infrastructure/*'],
} });
require('reflect-metadata');
const dist = (p) => require(path.join(root, 'dist', p));
const { AiGatewayService } = dist('infrastructure/ai-gateway/ai-gateway.service');
const { SetAiEnabledDto } = dist('infrastructure/ai-gateway/ai-gateway.controller');
const { ValidationPipe } = require('@nestjs/common');

let temp;
const calls = [];
const realFetch = global.fetch;
const saved = {};
const ENV = ['GEMINI_API_KEY', 'GROQ_API_KEY', 'AI_PROVIDER', 'AI_ENABLED', 'K33_AI_CACHE_DIR'];

before(() => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-aiswitch-'));
  for (const k of ENV) saved[k] = process.env[k];
  Object.assign(process.env, { GEMINI_API_KEY: 'test-key-1234567890', GROQ_API_KEY: 'test-key', AI_PROVIDER: 'gemini', K33_AI_CACHE_DIR: path.join(temp, 'cache') });
  global.fetch = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"rows":[]}' }] } }] }));
  };
});
after(() => {
  global.fetch = realFetch;
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

/** Gateway ghi cấu hình vào file tạm, không phải backend/.env */
function gatewayWithTempEnv() {
  const gw = new AiGatewayService();
  Object.defineProperty(gw, 'envFilePath', { value: path.join(temp, '.env') });
  return gw;
}

test('AI_ENABLED=off: coi như chưa có AI, đọc ảnh không gọi ra ngoài, không cho chọn model', async () => {
  process.env.AI_ENABLED = 'off';
  const gw = gatewayWithTempEnv();
  calls.length = 0;
  const status = gw.getStatus();
  assert.equal(status.enabled, false);
  assert.equal(status.configured, false);
  assert.match(status.lastErrorMessage, /AI đang tắt/);
  assert.equal(gw.isConfigured(), false);
  assert.deepEqual(gw.importModels(), []);
  await gw.extractRateTableFromImage(Buffer.from('x'), 'image/png').catch(() => undefined);
  await assert.rejects(gw.trackRun('gpt-6.1-terra', async () => 1), /AI đang tắt/);
  assert.equal(calls.length, 0, 'không được gửi gì ra ngoài');
});

test('bật/tắt bằng công tắc: giữ nguyên key, ghi nhớ vào file cấu hình', async () => {
  delete process.env.AI_ENABLED;
  const gw = gatewayWithTempEnv();
  assert.equal(gw.getStatus().enabled, true);
  assert.equal(gw.isConfigured(), true);

  const off = gw.setEnabled(false);
  assert.equal(off.enabled, false);
  assert.equal(gw.isConfigured(), false);
  assert.match(fs.readFileSync(path.join(temp, '.env'), 'utf8'), /AI_ENABLED="?off"?/);
  calls.length = 0;
  await gw.extractRateTableFromImage(Buffer.from('x'), 'image/png').catch(() => undefined);
  assert.equal(calls.length, 0);

  const on = gw.setEnabled(true);
  assert.equal(on.enabled, true);
  assert.equal(gw.isConfigured(), true, 'key cũ dùng lại được, không phải nhập lại');
  assert.match(fs.readFileSync(path.join(temp, '.env'), 'utf8'), /AI_ENABLED="?on"?/);
});

test('lệnh bật/tắt chỉ nhận true/false', async () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true });
  await assert.rejects(pipe.transform({ enabled: 'off' }, { type: 'body', metatype: SetAiEnabledDto }));
  assert.equal((await pipe.transform({ enabled: false }, { type: 'body', metatype: SetAiEnabledDto })).enabled, false);
});
