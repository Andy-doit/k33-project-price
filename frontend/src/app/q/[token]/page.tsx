import type { Metadata } from 'next';
import { PublicQuote } from '@/components/features/PublicQuote';

export const metadata: Metadata = {
  title: 'Báo giá vận chuyển',
  // Link riêng gửi khách: không cho máy tìm kiếm lưu, không gửi địa chỉ link sang trang khác
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function PublicQuotePage({ params }: { params: { token: string } }) {
  return <PublicQuote token={params.token} />;
}
