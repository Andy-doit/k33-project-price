// Chạy K33 trên server bằng pm2: `pm2 start ecosystem.config.js` rồi `pm2 save`.
// Cả hai chỉ nghe ở 127.0.0.1; ra ngoài đi qua nginx (HTTPS) tới cổng 3000.
// Khóa AI nằm ở backend/.env, mật khẩu trang ở frontend/.env.production.local: không ghi vào file này.
module.exports = {
  apps: [
    {
      name: 'k33-backend',
      cwd: './backend',
      script: 'dist/main.js',
      // Một tiến trình: giới hạn gọi API, khóa đăng nhập sai và SQLite đều cần vậy. Không đổi sang cluster.
      instances: 1,
      exec_mode: 'fork',
      env: { NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '3001' },
      max_memory_restart: '1G',
      // Tắt/khởi động lại: chờ tối đa 10 giây để đóng DB gọn (mặc định pm2 chỉ chờ 1,6 giây rồi giết hẳn)
      kill_timeout: 10000,
      time: true, // thêm giờ vào mỗi dòng log, để tra lỗi theo thời điểm
    },
    {
      name: 'k33-frontend',
      cwd: './frontend',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -H 127.0.0.1 -p 3000',
      env: { NODE_ENV: 'production' },
      time: true,
    },
  ],
};
