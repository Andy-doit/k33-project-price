/** @type {import('next').NextConfig} */
// BACKEND_URL và NEXT_DIST_DIR chỉ dùng để chạy bản thử song song với DB tạm; mặc định giữ như cũ.
const backend = process.env.BACKEND_URL || "http://127.0.0.1:3001";
const nextConfig = {
  reactStrictMode: true,
  // Đọc file bằng model suy luận có thể mất vài phút; mặc định proxy cắt sau 30 giây
  // proxy.ts chạy trên cả /api nên Next chỉ giữ 10 MB đầu của body: file 10–25 MB bị cắt cụt và máy chủ báo
  // "Unexpected end of form". Để 26 MB: file quá 25 MB vẫn đến máy chủ đủ để nó trả lỗi "File quá lớn".
  experimental: { proxyTimeout: 600_000, proxyClientMaxBodySize: "26mb" },
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Header bảo mật cho trang: không cho trang khác nhúng (chống bấm lừa), không đoán kiểu file,
  // không gửi đường dẫn ra ngoài. CSP chỉ khóa phần không ảnh hưởng script của Next (không cần nonce).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
        ],
      },
    ];
  },
  poweredByHeader: false,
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
