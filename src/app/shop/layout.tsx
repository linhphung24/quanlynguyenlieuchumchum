import type { Metadata, Viewport } from 'next';
import { Playfair_Display } from 'next/font/google';

const serif = Playfair_Display({
  subsets: ['latin', 'vietnamese'],
  weight: ['500', '600', '700'],
  variable: '--font-shop-serif',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Chum Chum Bakery — Đặt bánh online',
  description: 'Bánh làm mỗi ngày. Đặt online, nhận tại tiệm hoặc giao tận nơi.',
  // Trang công khai cho khách: không dùng manifest / biểu tượng app nội bộ
  manifest: null,
  appleWebApp: { capable: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#fbf8f3',
};

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${serif.variable} min-h-[100dvh] bg-[#fbf8f3] text-[#1a0f07]`}>{children}</div>;
}
