import { headers } from 'next/headers';
import type { LegalInfo } from '@/lib/site/legal';
import { POLICY_LINKS } from '@/lib/site/policies';
import { ShopLogo } from '@/components/shop/ShopLogo';

export const SERIF = 'font-[family-name:var(--font-shop-serif)]';

/** Tiền tố link trang khách: '' trên tên miền shop (middleware viết lại), '/shop' trên tên miền chính */
export function shopBase(): string {
  const h = headers();
  const host = (h.get('x-forwarded-host') || h.get('host') || '').split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
  const shopHost = (process.env.SHOP_HOST || '').trim().toLowerCase();
  return host.startsWith('shop.') || (shopHost && host === shopHost) ? '' : '/shop';
}

export function PolicyShell({ base, legal, active, children }: { base: string; legal: LegalInfo; active?: string; children: React.ReactNode }) {
  return (
    <div className="min-h-[100dvh]">
      <header className="sticky top-0 z-30 border-b border-[#ece4d8] bg-[#fbf8f3]/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <a href={base || '/'} aria-label="Chum Chum Bakery" className="block">
            <ShopLogo />
          </a>
          <a href={base || '/'} className="rounded-full bg-[#1a0f07] px-4 py-2 text-sm font-medium text-white">
            Đặt bánh
          </a>
        </div>
      </header>
      <div className="mx-auto grid max-w-5xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[14rem_1fr]">
        <nav className="space-y-1 text-sm md:sticky md:top-24 md:self-start">
          <a href={`${base}/chinh-sach`} className={`block rounded-lg px-3 py-2 ${!active ? 'bg-[#f3ebdf] font-medium' : 'text-[#5c4a3a] hover:bg-[#f3ebdf]'}`}>
            Tất cả chính sách
          </a>
          {POLICY_LINKS.map((p) => (
            <a
              key={p.slug}
              href={`${base}/chinh-sach/${p.slug}`}
              className={`block rounded-lg px-3 py-2 ${active === p.slug ? 'bg-[#f3ebdf] font-medium text-[#1a0f07]' : 'text-[#5c4a3a] hover:bg-[#f3ebdf]'}`}
            >
              {p.title}
            </a>
          ))}
        </nav>
        <main className="min-w-0">{children}</main>
      </div>
      <LegalFooterStatic legal={legal} base={base} />
    </div>
  );
}

/** Chân trang pháp lý dạng server (trang chính sách). Bản client cho các trang shop: components/shop/LegalFooter.tsx */
export function LegalFooterStatic({ legal, base }: { legal: LegalInfo; base: string }) {
  return (
    <footer className="border-t border-[#ece4d8] bg-white/50">
      <div className="mx-auto grid max-w-5xl gap-6 px-4 py-8 text-xs leading-relaxed text-[#6b5a4b] sm:px-6 md:grid-cols-[1fr_auto]">
        <div className="space-y-1">
          <div className="text-sm font-semibold uppercase text-[#1a0f07]">{legal.companyName}</div>
          {legal.taxCode && (
            <div>
              Mã số doanh nghiệp: {legal.taxCode}
              {legal.bizRegDate && ` · cấp ngày ${legal.bizRegDate}`}
              {legal.bizRegPlace && ` · nơi cấp: ${legal.bizRegPlace}`}
            </div>
          )}
          {legal.representative && <div>Người đại diện: {legal.representative}</div>}
          {legal.address && <div>Địa chỉ: {legal.address}</div>}
          <div>
            {legal.phone && <>Điện thoại: {legal.phone}</>}
            {legal.phone && legal.email && ' · '}
            {legal.email && <>Email: {legal.email}</>}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2">
            {POLICY_LINKS.map((p) => (
              <a key={p.slug} href={`${base}/chinh-sach/${p.slug}`} className="underline-offset-2 hover:underline">
                {p.title}
              </a>
            ))}
          </div>
        </div>
        {legal.bctNoticeUrl && (
          <a href={legal.bctNoticeUrl} target="_blank" rel="noopener noreferrer" className="self-center" title="Đã thông báo Bộ Công Thương">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={legal.bctLogoUrl} alt="Đã thông báo Bộ Công Thương" className="h-12 w-auto" />
          </a>
        )}
      </div>
    </footer>
  );
}
