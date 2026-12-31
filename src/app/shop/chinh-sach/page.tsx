import type { Metadata } from 'next';
import { getPolicyFacts } from '@/lib/site/legal';
import { buildPolicy, POLICY_LINKS, POLICY_UPDATED } from '@/lib/site/policies';
import { PolicyShell, shopBase } from './shared';
import { TITLE } from '@/lib/shop/uiTokens';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Chính sách & điều kiện giao dịch | Chum Chum Bakery' };

export default async function PoliciesIndex() {
  const base = shopBase();
  const { legal, facts } = await getPolicyFacts();
  return (
    <PolicyShell base={base} legal={legal}>
      <h1 className={`${TITLE} text-4xl`}>Chính sách & điều kiện giao dịch</h1>
      <p className="mt-2 text-sm text-shop-mut">Cập nhật ngày {POLICY_UPDATED}</p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {POLICY_LINKS.map((l) => {
          const p = buildPolicy(l.slug, legal, facts);
          return (
            <a key={l.slug} href={`${base}/chinh-sach/${l.slug}`} className="rounded-md border border-shop-line bg-white p-5 hover:border-shop-choc">
              <div className="font-semibold">{l.title}</div>
              <div className="mt-1 text-sm text-shop-mut">{p?.summary}</div>
            </a>
          );
        })}
      </div>
    </PolicyShell>
  );
}
