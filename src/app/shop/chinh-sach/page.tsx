import type { Metadata } from 'next';
import { getPolicyFacts } from '@/lib/site/legal';
import { buildPolicy, POLICY_LINKS, POLICY_UPDATED } from '@/lib/site/policies';
import { PolicyShell, SERIF, shopBase } from './shared';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Chính sách & điều kiện giao dịch | Chum Chum Bakery' };

export default async function PoliciesIndex() {
  const base = shopBase();
  const { legal, facts } = await getPolicyFacts();
  return (
    <PolicyShell base={base} legal={legal}>
      <h1 className={`${SERIF} text-3xl font-bold`}>Chính sách & điều kiện giao dịch</h1>
      <p className="mt-2 text-sm text-[#8a7a6b]">Cập nhật ngày {POLICY_UPDATED}</p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {POLICY_LINKS.map((l) => {
          const p = buildPolicy(l.slug, legal, facts);
          return (
            <a key={l.slug} href={`${base}/chinh-sach/${l.slug}`} className="rounded-2xl border border-[#ece4d8] bg-white p-5 hover:border-[#c8773a]">
              <div className="font-semibold">{l.title}</div>
              <div className="mt-1 text-sm text-[#6b5a4b]">{p?.summary}</div>
            </a>
          );
        })}
      </div>
    </PolicyShell>
  );
}
