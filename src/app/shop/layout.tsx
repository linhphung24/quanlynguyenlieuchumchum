import favicon from '@/assets/brand/favicon-64.png';
import appleIcon from '@/assets/brand/apple-180.png';
import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { getLegalInfo } from '@/lib/site/legal';
import { getShopSettings } from '@/lib/shop/settings';
import { POLICY_LINKS } from '@/lib/site/policies';
import { LegalProvider, type FooterLegal } from '@/components/shop/LegalContext';

/** Chân trang pháp lý đọc CSDL lúc xem → không dựng sẵn lúc build */
export const dynamic = 'force-dynamic';

// Asap (giấy phép OFL), lưu sẵn trong repo. Trục độ rộng 75–125%: tiêu đề và giá dùng bản hẹp (TITLE ở shopCommon).
const asapLatin = localFont({
  src: '../fonts/asap-latin.woff2',
  weight: '100 900',
  declarations: [{ prop: 'font-stretch', value: '75% 125%' }],
  variable: '--font-shop-latin',
  display: 'swap',
  adjustFontFallback: false,
});
const asapVi = localFont({
  src: '../fonts/asap-vietnamese.woff2',
  weight: '100 900',
  declarations: [{ prop: 'font-stretch', value: '75% 125%' }],
  variable: '--font-shop-vi',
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
  themeColor: '#351500',
};

let legalCache: { at: number; value: FooterLegal } | null = null;
/** Nhớ 60 giây; lỗi CSDL → null, chân trang tự tải lại qua /api/shop/legal */
async function footerLegal(): Promise<FooterLegal | null> {
  if (legalCache && Date.now() - legalCache.at < 60_000) return legalCache.value;
  try {
    const s = await getShopSettings();
    const { stores: _stores, ...legal } = await getLegalInfo(s);
    legalCache = { at: Date.now(), value: { legal, policies: POLICY_LINKS, contact: { cakeUrl: s.cakeContactUrl, snackUrl: s.snackContactUrl } } };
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
      className={`${asapLatin.variable} ${asapVi.variable} min-h-[100dvh] bg-white text-shop-choc [&_:is(button,input,textarea,select)]:![font-family:inherit] [&_:focus-visible]:outline [&_:focus-visible]:outline-[3px] [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-shop-leaf`}
      style={{ fontFamily: 'var(--font-shop-latin), var(--font-shop-vi), system-ui, sans-serif' }}
    >
      <LegalProvider value={legal}>{children}</LegalProvider>
    </div>
  );
}
