import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'K33 Pricing Core — Module M01 Console',
    short_name: 'K33 Pricing',
    description: 'Duyệt bảng giá đại lý và báo giá vận chuyển',
    start_url: '/',
    display: 'standalone',
    background_color: '#f8fafc',
    theme_color: '#2563eb',
  };
}
