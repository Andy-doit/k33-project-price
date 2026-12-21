import type { Metadata } from 'next';
import { PublicQuote } from '@/components/features/PublicQuote';

export const metadata: Metadata = {
  title: 'Báo giá vận chuyển',
  // Link riêng gửi khách: không cho máy tìm kiếm lưu, không gửi địa chỉ link sang trang khác
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function PublicQuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicQuote token={token} />;
}
