'use client';

import { useEffect, useState } from 'react';
import { useShopBase } from './shopCommon';
import { useServerLegal, type FooterLegal } from './LegalContext';

let cache: Promise<FooterLegal | null> | null = null;
function loadLegal() {
  if (!cache) {
    cache = fetch('/api/shop/legal')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return cache;
}

/**
 * Chân trang pháp lý của website bán hàng: thông tin doanh nghiệp, link các trang chính sách,
 * logo "Đã thông báo Bộ Công Thương" (chỉ khi đã dán link xác nhận ở Cài đặt cửa hàng online).
 */
export default function LegalFooter({ note }: { note?: React.ReactNode }) {
  const base = useShopBase();
  const fromServer = useServerLegal();
  const [data, setData] = useState<FooterLegal | null>(fromServer);
  useEffect(() => {
    if (!fromServer) loadLegal().then(setData);
  }, [fromServer]);
  const l = data?.legal;

  return (
    <footer className="mx-auto mt-20 max-w-[1240px] border-t border-shop-line px-4 pb-28 pt-8 text-sm leading-relaxed text-shop-mut sm:px-6 sm:pb-10">
      <div className="flex flex-col gap-6 md:flex-row md:justify-between">
        <div className="space-y-1">
          {l && (
            <>
              <div className="text-sm font-semibold uppercase text-shop-choc">{l.companyName}</div>
              {l.taxCode && (
                <div>
                  Mã số doanh nghiệp: {l.taxCode}
                  {l.bizRegDate && ` · cấp ngày ${l.bizRegDate}`}
                  {l.bizRegPlace && ` · nơi cấp: ${l.bizRegPlace}`}
                </div>
              )}
              {l.representative && <div>Người đại diện: {l.representative}</div>}
              {l.address && <div>Địa chỉ: {l.address}</div>}
              {(l.phone || l.email) && (
                <div>
                  {l.phone && (
                    <>
                      Điện thoại: <a href={`tel:${l.phone.replace(/[^\d+]/g, '')}`}>{l.phone}</a>
                    </>
                  )}
                  {l.phone && l.email && ' · '}
                  {l.email && (
                    <>
                      Email: <a href={`mailto:${l.email}`}>{l.email}</a>
                    </>
                  )}
                </div>
              )}
            </>
          )}
          {note && <div className="pt-1">{note}</div>}
          {data?.policies && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2">
              {data.policies.map((p) => (
                <a key={p.slug} href={`${base}/chinh-sach/${p.slug}`} className="text-shop-mut underline-offset-2 hover:underline">
                  {p.title}
                </a>
              ))}
            </div>
          )}
        </div>
        {l?.bctNoticeUrl && (
          <a href={l.bctNoticeUrl} target="_blank" rel="noopener noreferrer" className="self-start md:self-center" title="Đã thông báo Bộ Công Thương">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={l.bctLogoUrl} alt="Đã thông báo Bộ Công Thương" className="h-12 w-auto" />
          </a>
        )}
      </div>
      <div className="mt-6">© {new Date().getFullYear()} {l?.companyName || 'Chum Chum Bakery'}</div>
    </footer>
  );
}
