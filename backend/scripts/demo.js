// Chạy backend để demo: database và kho file riêng ở data/demo, không đụng dữ liệu thật, không gọi AI.
//   npm run demo              chạy tiếp trên dữ liệu demo đang có
//   npm run demo -- --reset   xoá sạch dữ liệu demo rồi chạy
//   npm run demo -- --ai      bật AI (gửi nội dung file tới nhà cung cấp AI, tốn credit)
//   npm run demo -- --dir=x   dùng thư mục data/x thay cho data/demo
// Tắt backend thường trước (cùng cổng 3001). Cần npm run build trước.
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');

const backend = path.resolve(__dirname, '..');
// --dir=<tên>: chạy trên thư mục riêng data/<tên> (VD thử nghiệm), không đụng data/demo
const dirArg = process.argv.find((a) => a.startsWith('--dir='))?.slice(6);
const demo = path.resolve(backend, '../data', dirArg && /^[\w-]+$/.test(dirArg) ? dirArg : 'demo');
if (process.argv.includes('--reset')) fs.rmSync(demo, { recursive: true, force: true });
fs.mkdirSync(demo, { recursive: true });

process.env.K33_STORAGE_DIR = path.join(demo, 'raw');
const useAi = process.argv.includes('--ai');
process.env.K33_AI_CACHE_DIR = path.join(demo, 'ai-cache');
const schemaFile = path.join(demo, 'schema.prisma');
const schema = fs.readFileSync(path.join(backend, 'prisma/schema.prisma'), 'utf8');
// Giữ tham số kết nối của bản chạy thật (socket_timeout…) để demo khoá DB giống hệt
const dbQuery = schema.match(/url\s*=\s*"[^"?]*(\?[^"]*)"/)?.[1] ?? '';
const dbUrl = `file:${path.join(demo, 'demo.db').replace(/\\/g, '/')}${dbQuery}`;
fs.writeFileSync(schemaFile, schema.replace(/url\s*=\s*"[^"]*"/, 'url = "file:./demo.db"'));
execFileSync(process.execPath, [path.join(backend, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaFile], { stdio: 'pipe' });

// Tắt AI phải chặn ở đường ra mạng: phần đọc ảnh/PDF tự nhìn API key, không hỏi isConfigured()
if (!useAi) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const { hostname } = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (hostname === '127.0.0.1' || hostname === 'localhost') return realFetch(input, init);
    return Promise.reject(new Error('Demo đang tắt AI: không gửi dữ liệu ra ngoài'));
  };
}

const load = Module._load;
let prismaClient;
Module._load = function (request, ...rest) {
  const exported = load.call(this, request, ...rest);
  if (request === '@prisma/client') {
    prismaClient ??= {
      ...exported,
      PrismaClient: class extends exported.PrismaClient {
        constructor(options = {}) {
          super({ ...options, datasources: { db: { url: dbUrl } } });
        }
      },
    };
    return prismaClient;
  }
  // Sao lưu tự động trỏ vào DB thật: demo không được ghi đè các bản sao đó
  if (/db-backup(\.js)?$/.test(request)) return { backupDatabase: async () => null, backupLiveDatabase: async () => null };
  if (!useAi && /ai-gateway\.service(\.js)?$/.test(request) && exported.AiGatewayService) {
    exported.AiGatewayService.prototype.isConfigured = () => false;
    exported.AiGatewayService.prototype.onApplicationBootstrap = () => {};
  }
  return exported;
};

console.log(`[demo] Dữ liệu demo: ${demo} · AI ${useAi ? 'BẬT' : 'tắt'}`);

// DB demo mới chưa có ai: tạo sẵn 3 tài khoản thử (Quản trị, Ops, Sales) cùng một mật khẩu.
// Mật khẩu lấy từ K33_DEMO_PASSWORD, không có thì tạo ngẫu nhiên và ghi vào data/<thư mục>/demo-logins.txt.
async function seedDemoUsers() {
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient();
  try {
    if ((await prisma.user.count()) > 0) return;
    const password = process.env.K33_DEMO_PASSWORD || require('node:crypto').randomBytes(9).toString('base64url');
    const { AuthService } = require(path.join(backend, 'dist/modules/auth/auth.service'));
    const auth = new AuthService(prisma);
    for (const [username, role, displayName] of [
      ['admin', 'ADMIN', 'Quản trị (demo)'],
      ['ops', 'OPS', 'Ops (demo)'],
      ['sale', 'SALES', 'Sales (demo)'],
    ]) {
      await auth.createUser({ username, role, displayName, password });
    }
    const file = path.join(demo, 'demo-logins.txt');
    fs.writeFileSync(file, `Tài khoản demo: admin / ops / sale\nMật khẩu: ${password}\n`);
    console.log(`[demo] Đã tạo tài khoản demo admin, ops, sale. Mật khẩu ghi ở ${file}`);
  } finally {
    await prisma.$disconnect();
  }
}

seedDemoUsers()
  .then(() => require(path.join(backend, 'dist/main')))
  .catch((error) => {
    console.error('[demo] Không tạo được tài khoản demo:', error.message);
    process.exit(1);
  });
