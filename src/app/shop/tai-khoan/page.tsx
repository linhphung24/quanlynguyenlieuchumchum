import type { Metadata } from 'next';
import AccountApp from '@/components/shop/AccountApp';

export const metadata: Metadata = { title: 'Tài khoản — Chum Chum Bakery', robots: { index: false } };

export default function AccountPage() {
  return <AccountApp />;
}
