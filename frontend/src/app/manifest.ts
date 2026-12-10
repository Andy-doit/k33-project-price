import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'K33 Pricing Core — Module M01 Console',
    short_name: 'K33 Pricing',
    description: 'Hệ thống Quản trị Nguồn giá, Cổng Duyệt Ops P0 & Báo giá 3 Cấp độ',
    start_url: '/',
    display: 'standalone',
    background_color: '#f8fafc',
    theme_color: '#2563eb',
  };
}
