import type { MetadataRoute } from 'next';

/** PWA: cài lên màn hình chính điện thoại (bắt buộc trên iPhone để nhận thông báo đẩy). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Chum Chum Bakery',
    short_name: 'Chum Chum',
    description: 'Quản lý tiệm bánh Chum Chum & chat đa kênh',
    start_url: '/?tab=chat-inbox',
    scope: '/',
    display: 'standalone',
    background_color: '#fdf6ec',
    theme_color: '#c8773a',
    lang: 'vi',
    icons: [
      { src: '/pwa-icon/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa-icon/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/pwa-icon/maskable', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
