import favicon from '@/assets/brand/favicon-64.png';
import appleIcon from '@/assets/brand/apple-180.png';
import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';

// Cùng bộ font tiêu đề với trang shop (lưu sẵn trong repo, src/app/fonts)
const serifLatin = localFont({
  src: '../fonts/playfair-latin.woff2',
  weight: '400 900',
  variable: '--font-site-serif-latin',
  display: 'swap',
  adjustFontFallback: false,
});
const serifVi = localFont({
  src: '../fonts/playfair-vietnamese.woff2',
  weight: '400 900',
  variable: '--font-site-serif-vi',
  display: 'swap',
  adjustFontFallback: false,
  preload: false,
});

export const metadata: Metadata = {
  title: 'Chum Chum Bakery — Bánh làm mỗi ngày',
  description: 'Chum Chum Bakery: bánh làm mỗi ngày. Bánh sinh nhật theo mẫu, bánh ngọt, bánh mì — đặt online, nhận tại tiệm hoặc giao tận nơi.',
  // Trang công khai: không dùng manifest / biểu tượng app nội bộ
  manifest: null,
  appleWebApp: { capable: false },
  // Logo tiệm trên tab trình duyệt (thay biểu tượng mặc định)
  icons: { icon: [{ url: favicon.src, type: 'image/png', sizes: '64x64' }], apple: [{ url: appleIcon.src, sizes: '180x180' }] },
  // Xác minh quyền sở hữu chumchumbakery.com với Google Search Console (dùng cho Play Console tài khoản tổ chức).
  // KHÔNG xoá: Google kiểm tra lại định kỳ, mất thẻ là mất xác minh.
  verification: { google: 'GVAU2XB-Zbd4zVyDlRqUjkwAG7Y28kI658nztJprc8s' },
  openGraph: {
    title: 'Chum Chum Bakery — Bánh làm mỗi ngày',
    description: 'Bánh làm mỗi ngày. Đặt online, nhận tại tiệm hoặc giao tận nơi.',
    type: 'website',
    locale: 'vi_VN',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#fbf8f3',
};

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={`${serifLatin.variable} ${serifVi.variable} min-h-[100dvh] bg-[#fbf8f3] text-[#1a0f07]`}
      style={{ ['--font-site-serif' as string]: 'var(--font-site-serif-latin), var(--font-site-serif-vi), Georgia, serif' }}
    >
      {children}
    </div>
  );
}
