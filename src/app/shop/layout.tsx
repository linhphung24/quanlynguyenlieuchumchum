import favicon from '@/assets/brand/favicon-64.png';
import appleIcon from '@/assets/brand/apple-180.png';
import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { getLegalInfo } from '@/lib/site/legal';
import { POLICY_LINKS } from '@/lib/site/policies';
import { LegalProvider, type FooterLegal } from '@/components/shop/LegalContext';

/** Chân trang pháp lý đọc CSDL lúc xem → không dựng sẵn lúc build */
export const dynamic = 'force-dynamic';

// Font lưu sẵn trong repo (src/app/fonts) — build không phụ thuộc Google Fonts. Bộ latin + bộ tiếng Việt ghép ở --font-shop-serif.
const serifLatin = localFont({
  src: '../fonts/playfair-latin.woff2',
  weight: '400 900',
  variable: '--font-shop-serif-latin',
  display: 'swap',
  adjustFontFallback: false,
});
const serifVi = localFont({
  src: '../fonts/playfair-vietnamese.woff2',
  weight: '400 900',
  variable: '--font-shop-serif-vi',
  display: 'swap',
  adjustFontFallback: false,
  preload: false,
});

export const metadata: Metadata = {
  title: 'Chum Chum Bakery | Đặt bánh online',
  description: 'Bánh làm mỗi ngày. Đặt online, nhận tại tiệm hoặc giao tận nơi.',
  // Trang công khai cho khách: không dùng manifest / biểu tượng app nội bộ
  manifest: null,
  appleWebApp: { capable: false },
  // Logo tiệm trên tab trình duyệt (thay biểu tượng mặc định)
  icons: { icon: [{ url: favicon.src, type: 'image/png', sizes: '64x64' }], apple: [{ url: appleIcon.src, sizes: '180x180' }] },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#fbf8f3',
};

let legalCache: { at: number; value: FooterLegal } | null = null;
/** Nhớ 60 giây; lỗi CSDL → null, chân trang tự tải lại qua /api/shop/legal */
async function footerLegal(): Promise<FooterLegal | null> {
  if (legalCache && Date.now() - legalCache.at < 60_000) return legalCache.value;
  try {
    const { stores: _stores, ...legal } = await getLegalInfo();
    legalCache = { at: Date.now(), value: { legal, policies: POLICY_LINKS } };
    return legalCache.value;
  } catch (e) {
    console.error('[shop] không nạp được thông tin pháp lý', e);
    return null;
  }
}

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const legal = await footerLegal();
  return (
    <div
      className={`${serifLatin.variable} ${serifVi.variable} min-h-[100dvh] bg-[#fbf8f3] text-[#1a0f07]`}
      style={{ ['--font-shop-serif' as string]: 'var(--font-shop-serif-latin), var(--font-shop-serif-vi), Georgia, serif' }}
    >
      <LegalProvider value={legal}>{children}</LegalProvider>
    </div>
  );
}
