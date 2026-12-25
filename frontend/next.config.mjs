/** @type {import('next').NextConfig} */
// BACKEND_URL và NEXT_DIST_DIR chỉ dùng để chạy bản thử song song với DB tạm; mặc định giữ như cũ.
const backend = process.env.BACKEND_URL || "http://127.0.0.1:3001";

/**
 * CSP không cần nonce: script, kết nối, ảnh, font chỉ từ chính trang. Next cần script nội tuyến ('unsafe-inline'),
 * nên lớp chặn chính là: không tải script từ máy khác, không gửi dữ liệu ra máy khác (connect-src, img-src),
 * không nhúng trang vào trang khác. Ảnh: logo dạng data: (Cài đặt phiếu), ảnh gốc qua /api.
 * `next dev` cần eval và websocket để nạp lại code nóng: chỉ mở khi không phải bản build production.
 */
export function contentSecurityPolicy(dev = process.env.NODE_ENV !== "production") {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "frame-src 'self'",
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}
const nextConfig = {
  reactStrictMode: true,
  // Đọc file bằng model suy luận có thể mất vài phút; mặc định proxy cắt sau 30 giây
  // proxy.ts chạy trên cả /api nên Next chỉ giữ 10 MB đầu của body: file 10–25 MB bị cắt cụt và máy chủ báo
  // "Unexpected end of form". Để 26 MB: file quá 25 MB vẫn đến máy chủ đủ để nó trả lỗi "File quá lớn".
  experimental: { proxyTimeout: 600_000, proxyClientMaxBodySize: "26mb" },
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Header bảo mật cho trang: không cho trang khác nhúng (chống bấm lừa), không đoán kiểu file,
  // không gửi đường dẫn ra ngoài. CSP: xem contentSecurityPolicy ở trên.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Content-Security-Policy", value: contentSecurityPolicy() },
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
