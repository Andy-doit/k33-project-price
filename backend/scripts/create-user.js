// Tạo tài khoản (vd. Quản trị đầu tiên). Cần npm run build trước.
//   node scripts/create-user.js --username=admin --role=ADMIN --name="Quản trị"
//   node scripts/create-user.js --username=sale1 --role=SALES --dir=demo   (DB demo ở data/demo)
// Mật khẩu đọc từ biến K33_NEW_PASSWORD, không có thì hỏi trên terminal (không ghi vào lịch sử lệnh).
const path = require('node:path');
const readline = require('node:readline');

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const username = arg('username');
const role = (arg('role') || '').toUpperCase();
const displayName = arg('name');
const dir = arg('dir');
if (!username || !role) {
  console.error('Thiếu --username=... hoặc --role=ADMIN|OPS|SALES|CUSTOMER');
  process.exit(1);
}

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => rl.output.write(s.startsWith(question) ? s : '*');
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

(async () => {
  const { PrismaClient } = require('@prisma/client');
  const options = {};
  if (dir) {
    if (!/^[\w-]+$/.test(dir)) throw new Error('--dir chỉ gồm chữ, số, gạch');
    const file = path.resolve(__dirname, '../../data', dir, 'demo.db').replace(/\\/g, '/');
    options.datasources = { db: { url: `file:${file}` } };
  }
  const prisma = new PrismaClient(options);
  const password = process.env.K33_NEW_PASSWORD || (await ask(`Mật khẩu cho ${username}: `));
  const { AuthService } = require(path.join(__dirname, '../dist/modules/auth/auth.service'));
  try {
    const user = await new AuthService(prisma).createUser({ username, displayName, password, role });
    console.log(`Đã tạo ${user.username} (${user.role}).`);
  } catch (error) {
    console.error(error.response?.message || error.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
