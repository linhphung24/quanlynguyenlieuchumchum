import type { Metadata } from 'next';
import TrackOrder from '@/components/shop/TrackOrder';

export const metadata: Metadata = { title: 'Tra cứu đơn hàng — Chum Chum Bakery' };

export default function TrackOrderPage() {
  return <TrackOrder />;
}
