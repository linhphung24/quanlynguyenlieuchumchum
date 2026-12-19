import { getCompanyInfo } from '@/services/companyInfoService';
import { listStores, type Store } from '@/lib/stores';
import { getShopItems, type ShopItem } from '@/lib/shop/catalog';
import { publicCakeCatalog } from '@/lib/shop/cakes';
import { FOUNDED_YEAR, SITE_CONTENT as C } from '@/lib/site/content';
import { getLegalInfo, type LegalInfo } from '@/lib/site/legal';
import { POLICY_LINKS } from '@/lib/site/policies';
import logo from '@/assets/logo-chumchum.png';
import { ceilMoney } from '@/lib/utils';

/**
 * Trang giới thiệu công ty — phục vụ ở tên miền gốc chumchumbakery.com (middleware viết lại "/" → /gioi-thieu).
 * Chữ: lib/site/content.ts. Số liệu, ảnh, cửa hàng, liên hệ: đọc CSDL lúc xem (lỗi phần nào thì ẩn phần đó).
 */
export const dynamic = 'force-dynamic';

const SERIF = 'font-[family-name:var(--font-site-serif)]';
const ACCENT = '#c8773a';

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
const vnd = (n: number) => ceilMoney(n).toLocaleString('vi-VN') + 'đ';

/** Món có ảnh để trưng bày: ưu tiên mỗi danh mục 1 món, rồi lấp cho đủ. */
function pickShowcase(items: ShopItem[], max: number) {
  const withImg = items.filter((i) => i.isActive && i.price > 0 && !i.hidden && i.imageUrl);
  const out: ShopItem[] = [];
  const seenCat = new Set<string>();
  for (const i of withImg) {
    if (out.length >= max) break;
    if (seenCat.has(i.category)) continue;
    seenCat.add(i.category);
    out.push(i);
  }
  for (const i of withImg) {
    if (out.length >= max) break;
    if (!out.includes(i)) out.push(i);
  }
  return out;
}

export default async function CompanyPage() {
  const [company, stores, items, cakes, legal] = await Promise.all([
    getCompanyInfo(),
    safe(listStores(), [] as Store[]),
    safe(getShopItems(), [] as ShopItem[]),
    safe(publicCakeCatalog(), { categories: [], designs: [], hasUncategorized: false } as Awaited<ReturnType<typeof publicCakeCatalog>>),
    safe(getLegalInfo(), null as LegalInfo | null),
  ]);

  const shop = shopUrl();
  const shopStores = stores.filter((s) => s.Kind === 'store' && s.IsActive);
  const years = new Date().getFullYear() - FOUNDED_YEAR;
  const menuCount = items.filter((i) => i.isActive && i.price > 0).length;
  const designs = [...cakes.designs].filter((d) => d.images.length).sort((a, b) => Number(b.featured) - Number(a.featured)).slice(0, 6);
  const showcase = pickShowcase(items, 8);
  const heroImages = [...designs.map((d) => d.images[0]), ...showcase.map((i) => i.imageUrl as string)].slice(0, 3);
  const phone = company.Phone || shopStores.find((s) => s.Phone)?.Phone || '';
  const name = company.Name || 'CHUM CHUM BAKERY';

  const stats = [
    { value: String(FOUNDED_YEAR), label: 'Năm thành lập' },
    { value: `${years}+`, label: 'Năm làm bánh' },
    shopStores.length ? { value: String(shopStores.length), label: 'Cửa hàng' } : null,
    menuCount ? { value: `${menuCount}+`, label: 'Loại bánh & đồ uống' } : null,
    cakes.designs.length ? { value: `${cakes.designs.length}+`, label: 'Mẫu bánh đặt' } : null,
  ].filter(Boolean) as { value: string; label: string }[];

  const nav = [
    { href: '#cau-chuyen', label: 'Câu chuyện' },
    { href: '#san-pham', label: 'Sản phẩm' },
    { href: '#cua-hang', label: 'Cửa hàng' },
    { href: '#lien-he', label: 'Liên hệ' },
  ];

  return (
    <div className="scroll-smooth">
      {/* ───── Thanh trên ───── */}
      <header className="sticky top-0 z-30 border-b border-[#eadfce] bg-[#fbf8f3]/90 backdrop-blur">
        <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-5">
          <a href="#" aria-label={C.brand} className="block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logo.src} width={logo.width} height={logo.height} alt={C.brand} className="h-14 w-auto rounded-lg" />
          </a>
          <nav className="hidden items-center gap-7 text-sm text-[#5b4636] md:flex">
            {nav.map((n) => (
              <a key={n.href} href={n.href} className="hover:text-[#1a0f07]">
                {n.label}
              </a>
            ))}
            <a href={shop} className="rounded-full px-4 py-2 font-medium text-white" style={{ background: ACCENT }}>
              Đặt bánh online
            </a>
          </nav>
          <details className="relative md:hidden">
            <summary className="list-none cursor-pointer rounded-full border border-[#d9c9b3] px-4 py-1.5 text-sm">Menu</summary>
            <div className="absolute right-0 mt-2 w-48 rounded-xl border border-[#eadfce] bg-white p-2 shadow-lg">
              {nav.map((n) => (
                <a key={n.href} href={n.href} className="block rounded-lg px-3 py-2 text-sm hover:bg-[#fbf3e8]">
                  {n.label}
                </a>
              ))}
              <a href={shop} className="mt-1 block rounded-lg px-3 py-2 text-sm font-medium text-white" style={{ background: ACCENT }}>
                Đặt bánh online
              </a>
            </div>
          </details>
        </div>
      </header>

      {/* ───── Hero ───── */}
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-14 md:grid-cols-2 md:py-24">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.3em]" style={{ color: ACCENT }}>
            Since {FOUNDED_YEAR}
          </p>
          <h1 className={`${SERIF} mt-4 text-4xl font-bold leading-tight md:text-6xl`}>{C.tagline}</h1>
          <p className="mt-6 max-w-lg text-lg leading-relaxed text-[#5b4636]">{C.heroLead}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href={shop} className="rounded-full px-6 py-3 font-medium text-white" style={{ background: ACCENT }}>
              Xem bánh hôm nay
            </a>
            <a href={`${shop}/dat-banh`} className="rounded-full border border-[#1a0f07] px-6 py-3 font-medium hover:bg-[#1a0f07] hover:text-white">
              Đặt bánh theo mẫu
            </a>
          </div>
        </div>
        <HeroVisual images={heroImages} />
      </section>

      {/* ───── Số liệu ───── */}
      {stats.length > 0 && (
        <section className="border-y border-[#eadfce] bg-white">
          <div className="mx-auto grid max-w-6xl grid-cols-2 divide-[#eadfce] px-5 sm:grid-cols-3 md:flex md:divide-x">
            {stats.map((s) => (
              <div key={s.label} className="flex-1 px-4 py-8 text-center">
                <div className={`${SERIF} text-3xl font-bold md:text-4xl`}>{s.value}</div>
                <div className="mt-1 text-sm text-[#7a6553]">{s.label}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ───── Câu chuyện ───── */}
      <section id="cau-chuyen" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-20">
        <div className="grid gap-12 md:grid-cols-[1fr_1.4fr]">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.3em]" style={{ color: ACCENT }}>
              {FOUNDED_YEAR} — {new Date().getFullYear()}
            </p>
            <h2 className={`${SERIF} mt-3 text-3xl font-bold md:text-4xl`}>{C.storyTitle}</h2>
          </div>
          <div className="space-y-5 text-lg leading-relaxed text-[#4a3829]">
            {C.story.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </div>

        <div className="mt-16 grid gap-6 md:grid-cols-3">
          {C.values.map((v, i) => (
            <div key={v.title} className="rounded-2xl border border-[#eadfce] bg-white p-7">
              <div className={`${SERIF} text-2xl font-bold`} style={{ color: ACCENT }}>
                0{i + 1}
              </div>
              <h3 className="mt-3 text-lg font-semibold">{v.title}</h3>
              <p className="mt-2 leading-relaxed text-[#5b4636]">{v.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ───── Sản phẩm ───── */}
      {(designs.length > 0 || showcase.length > 0) && (
        <section id="san-pham" className="scroll-mt-24 bg-[#f3ebe0] py-20">
          <div className="mx-auto max-w-6xl px-5">
            {designs.length > 0 && (
              <>
                <SectionHead
                  eyebrow="Bánh đặt theo mẫu"
                  title="Bánh sinh nhật & sự kiện"
                  action={{ href: `${shop}/dat-banh`, label: 'Xem tất cả mẫu' }}
                />
                <div className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-3">
                  {designs.map((d) => (
                    <a key={d.id} href={`${shop}/dat-banh?mau=${d.id}`} className="group overflow-hidden rounded-2xl bg-white">
                      <div className="aspect-square overflow-hidden bg-[#eadfce]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={d.images[0]} alt={d.name} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                      </div>
                      <div className="p-4">
                        <div className="font-medium">{d.name}</div>
                        <div className="mt-0.5 text-sm text-[#7a6553]">Từ {vnd(d.fromPrice)}</div>
                      </div>
                    </a>
                  ))}
                </div>
              </>
            )}

            {showcase.length > 0 && (
              <div className={designs.length ? 'mt-16' : ''}>
                <SectionHead eyebrow="Trên quầy mỗi ngày" title="Bánh ngọt, bánh mì & đồ uống" action={{ href: shop, label: 'Đặt online' }} />
                <div className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-4">
                  {showcase.map((i) => (
                    <div key={i.id} className="overflow-hidden rounded-2xl bg-white">
                      <div className="aspect-[4/3] overflow-hidden bg-[#eadfce]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={i.imageUrl as string} alt={i.name} loading="lazy" className="h-full w-full object-cover" />
                      </div>
                      <div className="p-4">
                        <div className="text-xs uppercase tracking-wider text-[#9a8470]">{i.category}</div>
                        <div className="mt-1 font-medium leading-snug">{i.name}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ───── Cửa hàng ───── */}
      {shopStores.length > 0 && (
        <section id="cua-hang" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-20">
          <SectionHead eyebrow="Ghé tiệm" title={shopStores.length > 1 ? 'Hệ thống cửa hàng' : 'Cửa hàng'} />
          <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {shopStores.map((s) => (
              <div key={s.Id} className="flex flex-col rounded-2xl border border-[#eadfce] bg-white p-6">
                <h3 className={`${SERIF} text-xl font-bold`}>{s.Name}</h3>
                {s.Address && <p className="mt-3 leading-relaxed text-[#5b4636]">{s.Address}</p>}
                {s.Phone && (
                  <a href={telLink(s.Phone)} className="mt-2 font-medium" style={{ color: ACCENT }}>
                    {s.Phone}
                  </a>
                )}
                {s.Address && (
                  <a href={mapsLink(s.Address)} target="_blank" rel="noopener noreferrer" className="mt-auto pt-5 text-sm font-medium underline underline-offset-4">
                    Chỉ đường trên Google Maps
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ───── Kêu gọi đặt bánh ───── */}
      <section className="bg-[#1a0f07] text-[#fbf3e8]">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 py-16 md:flex-row md:items-center">
          <div>
            <h2 className={`${SERIF} text-3xl font-bold`}>{C.closingTitle}</h2>
            <p className="mt-2 text-[#d9c9b3]">{C.closingText}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a href={shop} className="rounded-full px-6 py-3 font-medium text-white" style={{ background: ACCENT }}>
              Đặt bánh online
            </a>
            {phone && (
              <a href={telLink(phone)} className="rounded-full border border-[#fbf3e8]/40 px-6 py-3 font-medium hover:bg-white/10">
                Gọi {phone}
              </a>
            )}
          </div>
        </div>
      </section>

      {/* ───── Chân trang ───── */}
      <footer id="lien-he" className="scroll-mt-24 border-t border-[#eadfce]">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 md:grid-cols-3">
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
            <a href={`${shop}/dat-banh`} className="block hover:underline">Đặt bánh theo mẫu</a>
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
        <div className="border-t border-[#eadfce] py-5 text-center text-xs text-[#9a8470]">
          © {new Date().getFullYear()} {name}. Since {FOUNDED_YEAR}.
        </div>
      </footer>
    </div>
  );
}

function SectionHead({ eyebrow, title, action }: { eyebrow: string; title: string; action?: { href: string; label: string } }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.3em]" style={{ color: ACCENT }}>
          {eyebrow}
        </p>
        <h2 className={`${SERIF} mt-3 text-3xl font-bold md:text-4xl`}>{title}</h2>
      </div>
      {action && (
        <a href={action.href} className="text-sm font-medium underline underline-offset-4">
          {action.label} →
        </a>
      )}
    </div>
  );
}

/** Ảnh ghép từ ảnh mẫu bánh / món thật; chưa có ảnh → khối chữ "2013". */
function HeroVisual({ images }: { images: string[] }) {
  if (!images.length) {
    return (
      <div className="flex aspect-square items-center justify-center rounded-[2rem] bg-[#f3ebe0]">
        <div className="text-center">
          <div className={`${SERIF} text-7xl font-bold md:text-8xl`} style={{ color: ACCENT }}>
            {FOUNDED_YEAR}
          </div>
          <div className="mt-2 text-sm uppercase tracking-[0.3em] text-[#7a6553]">Since</div>
        </div>
      </div>
    );
  }
  const [a, b, c] = images;
  return (
    <div className="relative grid aspect-square grid-cols-2 grid-rows-2 gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={a} alt="" className={`h-full w-full rounded-[1.5rem] object-cover ${b ? 'row-span-2' : 'col-span-2 row-span-2'}`} />
      {b && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={b} alt="" className={`h-full w-full rounded-[1.5rem] object-cover ${c ? '' : 'row-span-2'}`} />
      )}
      {c && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={c} alt="" className="h-full w-full rounded-[1.5rem] object-cover" />
      )}
      <div className="absolute -bottom-4 -left-4 rounded-full bg-[#1a0f07] px-5 py-3 text-sm font-semibold text-[#fbf3e8] shadow-lg">
        Since {FOUNDED_YEAR}
      </div>
    </div>
  );
}
