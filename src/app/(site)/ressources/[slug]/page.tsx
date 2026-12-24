import Link from "next/link";
import { notFound } from "next/navigation";
import { GUIDES } from "@/content/guides";
import { ContentPage } from "@/components/content-page";
import { ComparisonTable } from "@/components/comparison-table";
import { ButtonLink } from "@/components/ui/button";
import { ARTICLE_AUTHOR, pageMetadata } from "@/lib/seo";
import { JsonLd, articleLd, breadcrumbLd, faqLd } from "@/components/json-ld";

export function generateStaticParams() {
  return GUIDES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata(props: PageProps<"/ressources/[slug]">) {
  const { slug } = await props.params;
  const g = GUIDES.find((x) => x.slug === slug);
  if (!g) return { title: "Guide introuvable" };
  return pageMetadata({ title: g.title, description: g.description, path: `/ressources/${g.slug}` });
}

export default async function GuidePage(props: PageProps<"/ressources/[slug]">) {
  const { slug } = await props.params;
  const g = GUIDES.find((x) => x.slug === slug);
  if (!g) notFound();
  return (
    <ContentPage eyebrow={g.table ? "Comparatif" : "Guide pratique"} title={g.title} intro={g.description} updated={g.updated} dateLabel="Informations vérifiées">
      <JsonLd
        data={[
          articleLd({ title: g.title, description: g.description, path: `/ressources/${g.slug}` }),
          breadcrumbLd([
            { name: "Ressources", path: "/ressources" },
            { name: g.title, path: `/ressources/${g.slug}` },
          ]),
          ...(g.faq?.length ? [faqLd(g.faq)] : []),
        ]}
      />
      {g.table && <ComparisonTable {...g.table} />}
      {g.sections.map((s) => (
        <section key={s.heading}>
          <h2>{s.heading}</h2>
          {s.paragraphs?.map((p) => <p key={p}>{p}</p>)}
          {s.bullets && (
            <ul>
              {s.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {g.faq && g.faq.length > 0 && (
        <section>
          <h2>Questions fréquentes</h2>
          {g.faq.map((q) => (
            <div key={q.question}>
              <h3>{q.question}</h3>
              <p>{q.answer}</p>
            </div>
          ))}
        </section>
      )}
      {g.table && (
        <section className="mt-10 rounded-3xl bg-sky p-6 text-center sm:p-8">
          <p className="text-xl font-bold text-navy">Essayez avec votre métier et votre département</p>
          <p>L&apos;inscription est gratuite et prend quelques minutes.</p>
          <div className="flex flex-wrap justify-center gap-3 [&_a]:no-underline [&_a]:text-navy">
            <ButtonLink href="/inscription">Créer mon compte gratuit</ButtonLink>
            <ButtonLink href="/opportunites" variant="outline">
              Voir les offres ouvertes
            </ButtonLink>
          </div>
        </section>
      )}
      {g.related && (
        <section>
          <h2>À lire aussi</h2>
          <ul>
            {g.related.map((r) => (
              <li key={r.href}>
                <Link href={r.href}>{r.label}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {g.sources && (
        <section className="text-sm">
          <h2>Sources</h2>
          <ul>
            {g.sources.map((x) => (
              <li key={x.url}>
                <a href={x.url} target="_blank" rel="nofollow noopener noreferrer">
                  {x.label}
                </a>
              </li>
            ))}
          </ul>
          {g.note && (
            <p className="text-slate-600">
              {g.note} <Link href="/contact">Nous écrire</Link>
            </p>
          )}
        </section>
      )}
      <p className="mt-10 border-t border-slate-200 pt-4 text-sm text-slate-500">
        Rédigé par <strong className="text-navy">{ARTICLE_AUTHOR}</strong>
      </p>
      <p className="mt-6">
        <Link href="/ressources">← Toutes les ressources</Link>
      </p>
    </ContentPage>
  );
}
