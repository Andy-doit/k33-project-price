/** @type {import('next').NextConfig} */
// BACKEND_URL và NEXT_DIST_DIR chỉ dùng để chạy bản thử song song với DB tạm; mặc định giữ như cũ.
const backend = process.env.BACKEND_URL || "http://127.0.0.1:3001";
const nextConfig = {
  reactStrictMode: true,
  // Đọc file bằng model suy luận có thể mất vài phút; mặc định proxy cắt sau 30 giây
  experimental: { proxyTimeout: 600_000 },
  distDir: process.env.NEXT_DIST_DIR || ".next",
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${backend}/api/:path*`, // NestJS Backend port
      },
    ];
  },
};

export default nextConfig;
