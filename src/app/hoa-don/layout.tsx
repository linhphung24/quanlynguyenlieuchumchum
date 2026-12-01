import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'Xuất hóa đơn — Chum Chum Bakery',
  description: 'Xuất hóa đơn điện tử cho đơn hàng tại Chum Chum Bakery',
  // Trang công khai cho khách: không dùng manifest / biểu tượng app nội bộ, không cho máy tìm kiếm lập chỉ mục
  manifest: null,
  appleWebApp: { capable: false },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#fbf8f3',
};

export default function InvoiceRequestLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-[100dvh] bg-[#fbf8f3] text-[#1a0f07]">{children}</div>;
}
