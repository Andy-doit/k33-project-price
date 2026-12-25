const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const { callLlm, probeModel } = require(path.join(__dirname, '../../dist/infrastructure/ai-gateway/llm-providers'));

async function withFetch(handler, run) {
  const original = global.fetch;
  const calls = [];
  global.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: new Headers(init.headers), body: init.body ? JSON.parse(init.body) : null });
    return handler();
  };
  try {
    return { result: await run(), calls };
  } finally {
    global.fetch = original;
  }
}

const base = { apiKey: 'khoa-gia-de-thu', prompt: 'Đọc bảng', json: true, timeoutMs: 5000 };
const pdf = { mimeType: 'application/pdf', data: 'JVBERi0=' };

test('OpenAI: gửi PDF dạng file, bỏ khung ``` quanh JSON', async () => {
  const reply = () => new Response(JSON.stringify({ choices: [{ message: { content: '```json\n[1]\n```' } }] }), { status: 200 });
  const { result, calls } = await withFetch(reply, () => callLlm({ ...base, provider: 'openai', model: 'm-1', file: pdf }));
  assert.deepEqual(result, { ok: true, status: 200, text: '[1]' });
  assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(calls[0].headers.get('authorization'), 'Bearer khoa-gia-de-thu');
  assert.equal(calls[0].body.messages[0].content[1].type, 'file');
});

function sse(stopReason, text) {
  const events = [
    ['message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }],
    ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
    ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }],
    ['content_block_stop', { type: 'content_block_stop', index: 0 }],
    ['message_delta', { type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 2 } }],
    ['message_stop', { type: 'message_stop' }],
  ];
  const body = events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join('');
  return () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

test('Claude: gửi PDF dạng document, đọc chữ từ luồng trả lời', async () => {
  const { result, calls } = await withFetch(sse('end_turn', '[2]'), () =>
    callLlm({ ...base, provider: 'anthropic', model: 'claude-opus-5-5', file: pdf }),
  );
  assert.deepEqual(result, { ok: true, status: 200, text: '[2]', usage: { inputTokens: 1, outputTokens: 2 } });
  assert(calls[0].url.startsWith('https://api.anthropic.com/v1/messages'));
  assert.equal(calls[0].headers.get('authorization'), 'Bearer khoa-gia-de-thu');
  assert.equal(calls[0].body.messages[0].content[0].type, 'document');
  assert.equal(calls[0].body.fallbacks, 'default');
});

test('Claude: câu trả lời bị cắt thì không dùng dữ liệu dở dang', async () => {
  const { result } = await withFetch(sse('max_tokens', '[{"a":'), () =>
    callLlm({ ...base, provider: 'anthropic', model: 'claude-opus-5-5' }),
  );
  assert.equal(result.text, '');
});

test('Claude: quá tải 529 được xử lý như 503; key sai trả 401', async () => {
  const fail = (status) => () => new Response(JSON.stringify({ type: 'error', error: { type: 'x', message: 'x' } }), { status });
  const overloaded = await withFetch(fail(529), () => callLlm({ ...base, provider: 'anthropic', model: 'claude-opus-5-5' }));
  assert.equal(overloaded.result.status, 503);
  const denied = await withFetch(fail(401), () => probeModel('anthropic', 'khoa-gia-de-thu', 'claude-opus-5-5'));
  assert.equal(denied.result, 401);
});

// BE-23: nhà cung cấp gửi header rồi treo phần thân thì lời gọi vẫn phải dừng đúng giới hạn giờ,
// không được treo mãi (worker đọc file chạy lần lượt: treo một lượt là kẹt cả hàng đợi).
test('AI gửi header rồi treo phần thân: lời gọi dừng theo timeoutMs, không treo', async () => {
  const http = require('node:http');
  const server = http.createServer((req, res) => {
    req.resume();
    res.writeHead(200, { 'content-type': 'application/json' });
    res.write('{"candidates":[{"content":'); // không bao giờ gửi nốt (Gemini: OpenAI/Claude bị nâng giờ chờ tối thiểu 30 s)
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const original = global.fetch;
  global.fetch = (_url, init) => original(`http://127.0.0.1:${port}/`, init);
  const started = Date.now();
  try {
    const settled = await Promise.race([
      callLlm({ ...base, provider: 'gemini', model: 'm-1', timeoutMs: 300 }).then((r) => ({ r }), (e) => ({ e })),
      new Promise((r) => setTimeout(() => r({ hung: true }), 4000)),
    ]);
    assert.ok(!settled.hung, 'lời gọi treo quá 4 giây dù timeoutMs = 300');
    assert.ok(Date.now() - started < 3000);
    if (settled.r) assert.equal(settled.r.ok, false);
  } finally {
    global.fetch = original;
    server.closeAllConnections?.();
    server.close();
  }
});

