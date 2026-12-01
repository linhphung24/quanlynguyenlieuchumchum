import type { Metadata } from 'next';
import CakeOrderApp from '@/components/shop/CakeOrderApp';

export const metadata: Metadata = { title: 'Đặt bánh theo mẫu — Chum Chum Bakery' };

export default function CakeOrderPage() {
  return <CakeOrderApp />;
}
