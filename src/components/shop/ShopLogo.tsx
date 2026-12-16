import logo from '@/assets/logo-chumchum.png';

/** Logo tiệm ở đầu trang khách (shop, đặt bánh, tài khoản, tra cứu đơn, chính sách). Không dùng hook → chạy được cả server lẫn client. */
export function ShopLogo({ name, className = 'h-11' }: { name?: string; className?: string }) {
  return (
    <span className="flex items-center gap-2.5 min-w-0">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logo.src} width={logo.width} height={logo.height} alt={name || 'Chum Chum Bakery'} className={`${className} w-auto rounded-md shrink-0`} />
    </span>
  );
}
