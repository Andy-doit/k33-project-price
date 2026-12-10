import type { Metadata } from 'next';
import '@/styles/tailwind-base.css';
import '@radix-ui/themes/styles.css';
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
