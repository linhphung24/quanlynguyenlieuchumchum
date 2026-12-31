import { headers } from 'next/headers';
import type { LegalInfo } from '@/lib/site/legal';
import { POLICY_LINKS } from '@/lib/site/policies';
import ShopHeader from '@/components/shop/ShopHeader';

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
      <ShopHeader />
      <div className="mx-auto grid max-w-[1240px] gap-8 px-4 py-10 sm:px-6 md:grid-cols-[14rem_1fr]">
        <nav className="space-y-1 text-sm md:sticky md:top-24 md:self-start">
          <a href={`${base}/chinh-sach`} className={`block rounded-md px-3 py-2 ${!active ? 'bg-shop-tag font-medium' : 'text-shop-mut hover:bg-shop-tag'}`}>
            Tất cả chính sách
          </a>
          {POLICY_LINKS.map((p) => (
            <a
              key={p.slug}
              href={`${base}/chinh-sach/${p.slug}`}
              className={`block rounded-md px-3 py-2 ${active === p.slug ? 'bg-shop-tag font-medium text-shop-choc' : 'text-shop-mut hover:bg-shop-tag'}`}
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
    <footer className="border-t border-shop-line bg-white">
      <div className="mx-auto grid max-w-[1240px] gap-6 px-4 py-8 text-sm leading-relaxed text-shop-mut sm:px-6 md:grid-cols-[1fr_auto]">
        <div className="space-y-1">
          <div className="text-sm font-semibold uppercase text-shop-choc">{legal.companyName}</div>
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
