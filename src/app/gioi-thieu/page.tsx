import { getCompanyInfo } from '@/lib/services/companyInfoService';
import { listStores, type Store } from '@/lib/stores';
import { getShopItems, type ShopItem } from '@/lib/shop/catalog';
import { publicCakeCatalog } from '@/lib/shop/cakes';
import { getShopSettings, type ShopSettings } from '@/lib/shop/settings';
import { SITE_CONTENT as C } from '@/lib/site/content';
import { getLegalInfo, type LegalInfo } from '@/lib/site/legal';
import { POLICY_LINKS } from '@/lib/site/policies';
import logo from '@/assets/logo-chumchum.png';
import { fmtVnd } from '@/lib/utils';
import SiteMenu from './SiteMenu';

/**
 * Trang giới thiệu công ty — phục vụ ở tên miền gốc chumchumbakery.com (middleware viết lại "/" → /gioi-thieu).
 * Chữ + món trưng bày: lib/site/content.ts. Ảnh, giá, cửa hàng, liên hệ: đọc CSDL lúc xem (lỗi phần nào thì ẩn phần đó).
 * Nút đặt bánh chỉ dẫn sang trang shop khi ở đó CÓ thứ để đặt; chưa có thì chuyển thành gọi điện.
 * Màu: nâu logo #351500, cam #c8773a (chữ trên nền cam là nâu đậm, không dùng trắng), kem #fbf8f3.
 */
export const dynamic = 'force-dynamic';

const SERIF = 'font-[family-name:var(--font-site-serif)]';
const H2 = `${SERIF} text-3xl font-bold leading-tight md:text-5xl`;
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current';
const BTN = `inline-flex min-h-[48px] items-center justify-center whitespace-nowrap rounded-full px-6 text-base font-semibold transition-colors ${FOCUS}`;
const BTN_CARAMEL = `${BTN} bg-[#c8773a] text-[#1a0f07] hover:bg-[#d98a4e]`;
const TEXT_LINK = `font-semibold underline underline-offset-4 hover:no-underline ${FOCUS}`;

async function safe<T>(p: Promise<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch (e) {
    console.error('[gioi-thieu]', e);
    return fallback;
  }
}

function shopUrl() {
  const h = (process.env.SHOP_HOST || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return h ? `https://${h}` : '/shop';
}

const mapsLink = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
const telLink = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

/** Ảnh tải lên → bản thu nhỏ (route /api/chat/files hỗ trợ ?w=); ảnh ngoài giữ nguyên. */
function sized(url: string, w: 480 | 960 | 1440) {
  if (!url.startsWith('/api/chat/files/')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}w=${w}`;
}

/** Món theo mã đã chọn trong content.ts, thiếu thì lấp bằng món khác có ảnh (mỗi danh mục 1 món, bỏ hàng Trung thu theo mùa). */
function pickItems(items: ShopItem[], codes: string[], max: number, used: Set<number>) {
  const withImg = items.filter((i) => i.onWeb && i.imageUrl);
  const out: ShopItem[] = [];
  const cats = new Set<string>();
  const add = (i?: ShopItem) => {
    if (!i || out.length >= max || used.has(i.id)) return;
    used.add(i.id);
    cats.add(i.category);
    out.push(i);
  };
  for (const c of codes) add(withImg.find((i) => i.code === c));
  const rest = withImg.filter((i) => !/trung thu/i.test(i.category));
  for (const i of rest) if (!cats.has(i.category)) add(i);
  for (const i of rest) add(i);
  return out;
}

export default async function CompanyPage() {
  const [company, stores, items, cakes, legal, settings] = await Promise.all([
    getCompanyInfo(),
    safe(listStores(), [] as Store[]),
    safe(getShopItems(), [] as ShopItem[]),
    safe(publicCakeCatalog(), { categories: [], designs: [], hasUncategorized: false } as Awaited<ReturnType<typeof publicCakeCatalog>>),
    safe(getLegalInfo(), null as LegalInfo | null),
    safe(getShopSettings(), null as ShopSettings | null),
  ]);

  const shop = shopUrl();
  const phone = company.Phone || stores.find((s) => s.Kind === 'store' && s.IsActive && s.Phone)?.Phone || '';
  const name = company.Name || 'CHUM CHUM BAKERY';

  const canOrder = !!settings?.enabled;
  const designs =
    canOrder && settings?.cakeEnabled
      ? [...cakes.designs].filter((d) => d.images.length).sort((a, b) => Number(b.featured) - Number(a.featured)).slice(0, 6)
      : [];
  const inStock = canOrder && items.some((i) => i.onWeb && i.available > 0);

  const used = new Set<number>();
  const heroItem = pickItems(items, [C.heroItem], 1, used)[0];
  const storyItem = pickItems(items, [C.storyItem], 1, used)[0];
  const featured = pickItems(items, C.featured, 5, used);

  // Việc khách làm được ngay lúc này
  const order = inStock
    ? { href: shop, label: 'Xem bánh hôm nay', short: 'Đặt bánh' }
    : designs.length
      ? { href: `${shop}/dat-banh`, label: 'Đặt bánh theo mẫu', short: 'Đặt bánh' }
      : phone
        ? { href: telLink(phone), label: `Gọi đặt bánh ${phone}`, short: 'Gọi đặt bánh' }
        : { href: shop, label: 'Vào cửa hàng online', short: 'Đặt bánh' };
  const second =
    inStock && designs.length
      ? { href: `${shop}/dat-banh`, label: 'Đặt bánh theo mẫu' }
      : featured.length
        ? { href: '#san-pham', label: 'Xem các loại bánh' }
        : null;

  // Cửa hàng chưa khai địa chỉ thì không hiện ô trống; không có cửa hàng nào đủ thông tin → dùng địa chỉ công ty
  const places = stores.filter((s) => s.Kind === 'store' && s.IsActive && s.Address).map((s) => ({ name: s.Name, address: s.Address as string, phone: s.Phone || phone }));
  if (!places.length && company.Address) places.push({ name: 'Địa chỉ công ty', address: company.Address, phone });

  const howTo = settings
    ? [
        {
          title: 'Chọn bánh',
          text: inStock || designs.length ? 'Đặt trên cửa hàng online, hoặc gọi cho tiệm nếu bạn cần tư vấn.' : 'Gọi cho tiệm, nói loại bánh, số lượng và giờ bạn cần.',
        },
        {
          title: 'Nhận bánh',
          text: `${settings.allowDelivery ? 'Nhận tại tiệm hoặc giao tận nơi' : 'Nhận tại tiệm'}, từ ${settings.openTime} đến ${settings.closeTime}.`,
        },
        {
          title: 'Bánh sinh nhật',
          text: 'Nhớ báo trước dòng chữ muốn viết trên bánh. Tiệm viết tay theo đúng ý bạn.',
        },
      ]
    : [];

  const nav = [
    featured.length || designs.length ? { href: featured.length ? '#san-pham' : '#banh-dat', label: 'Bánh của tiệm' } : null,
    { href: '#cau-chuyen', label: 'Câu chuyện' },
    places.length ? { href: '#cua-hang', label: 'Địa chỉ' } : null,
    { href: '#lien-he', label: 'Liên hệ' },
  ].filter(Boolean) as { href: string; label: string }[];

  return (
    <div>
      <style>{`@media (prefers-reduced-motion: no-preference){html{scroll-behavior:smooth}}`}</style>

      {/* ───── Thanh trên: cùng màu nâu nền logo nên logo liền vào trang ───── */}
      <header className="sticky top-0 z-30 bg-[#351500] text-[#fbf3e8]">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-5 md:h-20 md:px-8">
          <a href="#" aria-label={`${C.brand}, về đầu trang`} className={`block shrink-0 ${FOCUS}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logo.src} width={logo.width} height={logo.height} alt={C.brand} className="h-14 w-auto md:h-[72px]" />
          </a>
          <div className="flex items-center gap-1 md:gap-8">
            <nav className="hidden items-center gap-8 text-base md:flex">
              {nav.map((n) => (
                <a key={n.href} href={n.href} className={`py-2 hover:underline hover:underline-offset-4 ${FOCUS}`}>
                  {n.label}
                </a>
              ))}
            </nav>
            <a href={order.href} className={`${BTN_CARAMEL} !min-h-[44px] !px-4 md:!px-5`}>
              {order.short}
            </a>
            <SiteMenu items={nav} />
          </div>
        </div>
      </header>

      {/* ───── Mở đầu: 1 ảnh bánh lớn ───── */}
      <section className={`bg-[#351500] text-[#fbf3e8] ${heroItem ? 'md:grid md:min-h-[min(calc(100dvh-5rem),760px)] md:grid-cols-[1.05fr_1fr]' : ''}`}>
        <div className="flex flex-col justify-center px-5 pb-10 pt-10 md:px-8 md:py-16 lg:pl-[max(2rem,calc((100vw-80rem)/2+2rem))]">
          <h1 className={`${SERIF} max-w-[9ch] text-[3.25rem] font-bold leading-[1.28] md:text-7xl md:leading-[1.25] lg:text-[5.5rem] lg:leading-[1.25]`}>{C.tagline}</h1>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-[#ecdcc6] md:mt-7 md:text-xl">{C.heroLead}</p>
          <div className="mt-7 flex flex-wrap items-center gap-x-7 gap-y-3 md:mt-9">
            <a href={order.href} className={BTN_CARAMEL}>
              {order.label}
            </a>
            {second && (
              <a href={second.href} className={`inline-flex min-h-[44px] items-center ${TEXT_LINK}`}>
                {second.label}
              </a>
            )}
          </div>
        </div>
        {heroItem && (
          <div className="relative aspect-[5/4] md:aspect-auto">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={sized(heroItem.imageUrl as string, 960)}
              srcSet={`${sized(heroItem.imageUrl as string, 960)} 960w, ${sized(heroItem.imageUrl as string, 1440)} 1440w`}
              sizes="(min-width: 768px) 50vw, 100vw"
              alt={heroItem.name}
              fetchPriority="high"
              className="absolute inset-0 h-full w-full object-cover"
            />
          </div>
        )}
      </section>

      {/* ───── Bánh của tiệm: 1 món lớn + 4 món nhỏ (món còn hàng mới bấm sang shop được) ───── */}
      {featured.length > 0 && (
        <section id="san-pham" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-16 md:px-8 md:py-24">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 className={H2}>{C.productsTitle}</h2>
            {inStock && (
              <a href={shop} className={TEXT_LINK}>
                Xem bánh còn hàng
              </a>
            )}
          </div>
          <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-8 md:mt-12 md:grid-cols-4 md:gap-x-6 md:gap-y-10">
            {featured.map((i, idx) => (
              <ProductTile key={i.id} item={i} big={idx === 0} href={canOrder && i.available > 0 ? `${shop}?mon=${i.id}` : undefined} />
            ))}
          </div>
        </section>
      )}

      {/* ───── Bánh đặt theo mẫu (chỉ khi đã có mẫu) ───── */}
      {designs.length > 0 && (
        <section id="banh-dat" className="scroll-mt-20 bg-[#f3ebe0] py-16 md:py-24">
          <div className="mx-auto max-w-7xl px-5 md:px-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 className={H2}>Bánh sinh nhật và sự kiện</h2>
              <a href={`${shop}/dat-banh`} className={TEXT_LINK}>
                Xem tất cả mẫu
              </a>
            </div>
            <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-8 md:mt-12 md:grid-cols-3 md:gap-x-6">
              {designs.map((d) => (
                <a key={d.id} href={`${shop}/dat-banh?mau=${d.id}`} className={`group block ${FOCUS}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={sized(d.images[0], 960)} alt={d.name} loading="lazy" className="aspect-square w-full rounded-lg bg-[#eadfce] object-cover" />
                  <div className="mt-3 text-lg font-semibold leading-snug group-hover:underline group-hover:underline-offset-4">{d.name}</div>
                  <div className="mt-1 text-[#5b4636]">Từ {fmtVnd(d.fromPrice)}đ</div>
                </a>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ───── Câu chuyện ───── */}
      <section id="cau-chuyen" className="scroll-mt-20 bg-[#f3ebe0]">
        <div className={storyItem ? 'md:grid md:grid-cols-[1fr_1.15fr]' : 'mx-auto max-w-3xl'}>
          {storyItem && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={sized(storyItem.imageUrl as string, 960)} alt={storyItem.name} loading="lazy" className="aspect-[4/3] w-full object-cover md:aspect-auto md:h-full md:min-h-[560px]" />
          )}
          <div className="flex flex-col justify-center px-5 py-14 md:px-14 md:py-20 lg:pr-[max(3.5rem,calc((100vw-80rem)/2+2rem))]">
            <h2 className={H2}>{C.storyTitle}</h2>
            <div className="mt-6 max-w-xl space-y-5 text-lg leading-relaxed text-[#4a3829]">
              {C.story.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ───── Đặt và nhận bánh ───── */}
      {howTo.length > 0 && (
        <section className="mx-auto grid max-w-7xl gap-8 px-5 py-16 md:grid-cols-[1fr_1.6fr] md:gap-12 md:px-8 md:py-24">
          <h2 className={H2}>Đặt và nhận bánh</h2>
          <dl className="space-y-8 md:space-y-10">
            {howTo.map((h) => (
              <div key={h.title} className="sm:grid sm:grid-cols-[11rem_1fr] sm:gap-6">
                <dt className="text-xl font-semibold">{h.title}</dt>
                <dd className="mt-1 max-w-lg text-lg leading-relaxed text-[#4a3829] sm:mt-0">{h.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {/* ───── Địa chỉ + gọi đặt ───── */}
      {places.length > 0 && (
        <section id="cua-hang" className="scroll-mt-20 bg-[#c8773a] text-[#1a0f07]">
          <div className={`mx-auto grid max-w-7xl gap-12 px-5 py-16 md:px-8 md:py-24 ${places.length > 1 ? 'md:grid-cols-2' : ''}`}>
            {places.map((s) => (
              <div key={s.name + s.address}>
                <h2 className="text-lg font-semibold">{s.name}</h2>
                <p className={`${SERIF} mt-3 font-bold leading-snug ${places.length > 1 ? 'text-2xl md:text-3xl' : 'max-w-4xl text-3xl md:text-5xl md:leading-tight'}`}>{s.address}</p>
                <div className="mt-7 flex flex-wrap items-center gap-x-7 gap-y-3">
                  <a href={mapsLink(s.address)} target="_blank" rel="noopener noreferrer" className={`${BTN} bg-[#1a0f07] text-[#fbf3e8] hover:bg-[#351500]`}>
                    Chỉ đường
                  </a>
                  {s.phone && (
                    <a href={telLink(s.phone)} className={`inline-flex min-h-[44px] items-center text-lg ${TEXT_LINK}`}>
                      Gọi {s.phone}
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ───── Chân trang ───── */}
      <footer id="lien-he" className="scroll-mt-20">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 md:grid-cols-3 md:px-8">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logo.src} width={logo.width} height={logo.height} alt={C.brand} className="h-28 w-auto rounded-xl" />
          </div>
          <div className="space-y-2 text-sm text-[#5b4636]">
            <div className="font-semibold uppercase tracking-wider text-[#1a0f07]">{name}</div>
            {company.TaxCode && (
              <p>
                Mã số doanh nghiệp: {company.TaxCode}
                {legal?.bizRegDate && `, cấp ngày ${legal.bizRegDate}`}
                {legal?.bizRegPlace && ` tại ${legal.bizRegPlace}`}
              </p>
            )}
            {legal?.representative && <p>Người đại diện: {legal.representative}</p>}
            {company.Address && <p>Địa chỉ: {company.Address}</p>}
            {phone && (
              <p>
                Điện thoại: <a href={telLink(phone)} className="hover:underline">{phone}</a>
              </p>
            )}
            {legal?.email && (
              <p>
                Email: <a href={`mailto:${legal.email}`} className="hover:underline">{legal.email}</a>
              </p>
            )}
          </div>
          <div className="space-y-2 text-sm">
            <a href={shop} className="block hover:underline">Cửa hàng online</a>
            {designs.length > 0 && <a href={`${shop}/dat-banh`} className="block hover:underline">Đặt bánh theo mẫu</a>}
            <a href={`${shop}/don-hang`} className="block hover:underline">Tra cứu đơn hàng</a>
            {POLICY_LINKS.map((p) => (
              <a key={p.slug} href={`${shop}/chinh-sach/${p.slug}`} className="block hover:underline">
                {p.title}
              </a>
            ))}
            {legal?.bctNoticeUrl && (
              <a href={legal.bctNoticeUrl} target="_blank" rel="noopener noreferrer" className="inline-block pt-2" title="Đã thông báo Bộ Công Thương">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={legal.bctLogoUrl} alt="Đã thông báo Bộ Công Thương" className="h-12 w-auto" />
              </a>
            )}
          </div>
        </div>
        <div className="border-t border-[#eadfce] py-5 text-center text-xs text-[#7a6553]">
          © {new Date().getFullYear()} {name}
        </div>
      </footer>
    </div>
  );
}

function ProductTile({ item, big, href }: { item: ShopItem; big: boolean; href?: string }) {
  const src = item.imageUrl as string;
  const body = (
    <>
      <div className={`overflow-hidden rounded-lg bg-[#eadfce] ${big ? 'aspect-square md:aspect-auto md:min-h-0 md:flex-1' : 'aspect-square'}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={sized(src, big ? 960 : 480)} srcSet={big ? undefined : `${sized(src, 480)} 480w, ${sized(src, 960)} 960w`} sizes={big ? undefined : '(min-width: 768px) 22vw, 45vw'} alt={item.name} loading="lazy" className="h-full w-full object-cover" />
      </div>
      <div className={`mt-3 font-semibold leading-snug group-hover:underline group-hover:underline-offset-4 ${big ? 'text-xl md:text-2xl' : 'text-base md:text-lg'}`}>{item.name}</div>
      <div className="mt-1 text-[#5b4636]">{fmtVnd(item.price)}đ</div>
    </>
  );
  const cls = `group flex flex-col ${big ? 'col-span-2 md:row-span-2' : ''}`;
  return href ? (
    <a href={href} className={`${cls} ${FOCUS}`}>
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  );
}
