import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPolicyFacts } from '@/lib/site/legal';
import { buildPolicy, POLICY_LINKS, POLICY_UPDATED } from '@/lib/site/policies';
import { PolicyShell, SERIF, shopBase } from '../shared';

export const dynamic = 'force-dynamic';

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const l = POLICY_LINKS.find((x) => x.slug === params.slug);
  return { title: `${l?.title || 'Chính sách'} | Chum Chum Bakery` };
}

export default async function PolicyPage({ params }: { params: { slug: string } }) {
  if (!POLICY_LINKS.some((x) => x.slug === params.slug)) notFound();
  const base = shopBase();
  const { legal, facts } = await getPolicyFacts();
  const p = buildPolicy(params.slug, legal, facts);
  if (!p) notFound();
  return (
    <PolicyShell base={base} legal={legal} active={p.slug}>
      <article className="max-w-none">
        <h1 className={`${SERIF} text-3xl font-bold`}>{p.title}</h1>
        <p className="mt-2 text-sm text-[#8a7a6b]">Cập nhật ngày {POLICY_UPDATED}</p>
        {p.sections.map((s) => (
          <section key={s.heading} className="mt-8">
            <h2 className="text-lg font-semibold">{s.heading}</h2>
            {s.blocks.map((b, i) =>
              Array.isArray(b) ? (
                <ul key={i} className="mt-3 list-disc space-y-1.5 pl-5 leading-relaxed text-[#3d2e22]">
                  {b.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              ) : (
                <p key={i} className="mt-3 leading-relaxed text-[#3d2e22]">
                  {b}
                </p>
              )
            )}
          </section>
        ))}
      </article>
    </PolicyShell>
  );
}
