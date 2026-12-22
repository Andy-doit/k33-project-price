import type { Metadata } from 'next';
import '@/styles/tailwind-base.css';
// Chỉ nạp các bảng màu Radix đang dùng (đủ bộ 30 màu nặng gấp mấy lần). Dùng màu mới cho Badge/Button thì thêm file màu ở đây.
import '@radix-ui/themes/tokens/base.css';
import '@radix-ui/themes/tokens/colors/blue.css';
import '@radix-ui/themes/tokens/colors/slate.css';
import '@radix-ui/themes/tokens/colors/gray.css';
import '@radix-ui/themes/tokens/colors/red.css';
import '@radix-ui/themes/tokens/colors/amber.css';
import '@radix-ui/themes/tokens/colors/green.css';
import '@radix-ui/themes/components.css';
import '@radix-ui/themes/utilities.css';
import './globals.css';
import Providers from './providers';

export const metadata: Metadata = {
  title: 'K33 Pricing Core — Hệ Thống Quản Trị & Báo Giá Logistics',
  description: 'Tiếp nhận bảng giá đa định dạng, kiểm duyệt Ops và tính giá 3 cấp độ K33 Express & Logistics',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="vi">
      <body className="bg-slate-50 text-slate-900 antialiased min-h-screen">
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  );
}
