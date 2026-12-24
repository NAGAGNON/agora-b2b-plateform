import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { pageMetadata } from "@/lib/seo";
import { formatDate } from "@/lib/format";
import { ArrowRight } from "lucide-react";
import { ArticlePage } from "@/components/article/article-page";
import { ArticleFaq, ArticleSection, ArticleText, KeyNumbers } from "@/components/article/blocks";
import { anchor, dateTile, readingMinutes, tidyText } from "@/lib/article-layout";
import { JsonLd, articleLd, breadcrumbLd, faqLd } from "@/components/json-ld";
import type { ArticleBody } from "@/lib/articles";
import { articleFigures, type ArticleFacts } from "@/lib/article-figures";
import { BarChart } from "@/components/article-charts";
import { buttonClasses } from "@/components/ui/button";
import { REGIONS } from "@/lib/geo";
import { ARTICLE_AUTHOR } from "@/lib/seo";

export const revalidate = 3600;

type Facts = ArticleFacts;

const getArticle = cache(async (slug: string) => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("articles")
    .select(
      "slug, title, description, body, facts, status, published_at, updated_at",
    )
    .eq("slug", slug)
    .maybeSingle();
  return data;
});

export async function generateMetadata(props: PageProps<"/analyses/[slug]">) {
  const { slug } = await props.params;
  const a = await getArticle(slug);
  if (!a) return { title: "Analyse introuvable" };
  const meta = pageMetadata({
    title: a.title,
    description: a.description,
    path: `/analyses/${a.slug}`,
    noindex: a.status !== "PUBLISHED",
  });
  const image = {
    url: `/visuels/analyses/${a.slug}`,
    width: 1200,
    height: 630,
    alt: a.title,
  };
  return {
    ...meta,
    openGraph: { ...meta.openGraph, type: "article", images: [image] },
    twitter: { ...meta.twitter, card: "summary_large_image", images: [image.url] },
  };
}

/** Chemin interne pour un lien absolu du site (les liens restent sur le domaine courant). */
function internal(href: string) {
  try {
    const u = new URL(href);
    return u.pathname + u.search;
  } catch {
    return href;
  }
}

export default async function AnalysePage(
  props: PageProps<"/analyses/[slug]">,
) {
  const { slug } = await props.params;
  const a = await getArticle(slug);
  if (!a) notFound();
  const body = a.body as unknown as ArticleBody;
  const facts = a.facts as unknown as Facts;
  const path = `/analyses/${a.slug}`;
  const fig = articleFigures(facts);
  const { data: others } = await (await createClient())
    .from("articles")
    .select("slug, title, published_at")
    .eq("status", "PUBLISHED")
    .neq("slug", a.slug)
    .order("published_at", { ascending: false })
    .limit(3);
  const buyersChart = <BarChart key="acheteurs" title="Principaux acheteurs publics" data={fig.buyers} unit="consultations" />;
  const breakdownChart = <BarChart key="repartition" title={fig.breakdownTitle} data={fig.breakdown} />;
  // Chaque graphique est placé dans la partie qui en parle ; à défaut, dans la première
  const find = (re: RegExp) => Math.max(0, body.sections.findIndex((s) => re.test(s.heading)));
  const breakdownAt = find(/région|département|secteur|où |répart|zone|territoire|géograph/i);
  const buyersAt = find(/acheteur/i);
  const faq = (body.faq ?? []).map((f) => ({ question: f.question, answer: tidyText(f.answer) }));
  const offers = facts.prochaines_dates_limites ?? [];
  const platform = facts.page_de_la_plateforme ? internal(facts.page_de_la_plateforme) : "/opportunites";
  const toc = [
    ...body.sections.map((s) => ({ id: anchor(s.heading), label: s.heading })),
    ...(offers.length ? [{ id: "offres-ouvertes", label: "Offres ouvertes, par date limite" }] : []),
    ...(faq.length ? [{ id: "questions-frequentes", label: "Questions fréquentes" }] : []),
  ];
  return (
    <ArticlePage
      parent={{ href: "/analyses", label: "Analyses des marchés" }}
      tag={fig.label || "Analyse"}
      title={a.title}
      intro={body.intro}
      {...(a.status === "PUBLISHED" ? { image: `/visuels/analyses/${a.slug}`, imageAlt: `${a.title} — ${fig.total} opportunités ouvertes`, cover: true } : {})}
      minutes={readingMinutes([body.intro, ...body.sections.flatMap((s) => s.paragraphs), ...faq.flatMap((f) => [f.question, f.answer])])}
      date={a.published_at ? `Publié le ${formatDate(a.published_at)}` : undefined}
      toc={toc}
      cta={{
        title: "Recevez les nouvelles offres de votre métier",
        text: "Les offres sont actualisées chaque jour. Choisissez votre métier et votre zone : vous êtes prévenu dès qu'une annonce vous correspond.",
        primary: { href: "/inscription", label: "Créer une alerte gratuite" },
        secondary: { href: platform, label: "Voir les offres" },
      }}
      related={(others ?? []).map((o) => ({ href: `/analyses/${o.slug}`, title: o.title, image: `/visuels/analyses/${o.slug}`, cover: true, tag: o.published_at ? formatDate(o.published_at) : undefined }))}
      notice={
        a.status !== "PUBLISHED" ? (
          <p className="rounded-2xl bg-sky p-4 text-sm font-semibold text-navy">Brouillon : visible uniquement par l&apos;équipe.</p>
        ) : undefined
      }
    >
      <JsonLd
        data={[
          articleLd({
            title: a.title,
            description: a.description,
            path,
            publishedAt: a.published_at,
            updatedAt: a.updated_at,
            image: `/visuels/analyses/${a.slug}`,
          }),
          breadcrumbLd([
            { name: "Analyses des marchés", path: "/analyses" },
            { name: a.title, path },
          ]),
          ...(faq.length ? [faqLd(faq)] : []),
        ]}
      />
      <KeyNumbers
        items={[
          { label: "offres ouvertes", value: fig.total },
          { label: "publiées ces 7 derniers jours", value: facts.publiees_ces_7_derniers_jours ?? 0 },
          { label: "à rendre sous 30 jours", value: fig.within30 },
        ].filter((k) => k.value > 0)}
      />
      {body.sections.map((s, i) => (
        <ArticleSection key={s.heading} id={anchor(s.heading)} heading={s.heading}>
          {s.paragraphs.map((p) => (
            <ArticleText key={p}>{tidyText(p)}</ArticleText>
          ))}
          {i === breakdownAt && breakdownChart}
          {i === buyersAt && buyersChart}
        </ArticleSection>
      ))}

      {offers.length > 0 && (
        <ArticleSection id="offres-ouvertes" heading="Offres ouvertes, par date limite">
          <ul className="space-y-2.5">
            {offers.map((o) => {
              const tile = dateTile(o.date_limite);
              const place = [o.acheteur, o.ville].filter(Boolean).join(", ");
              return (
                <li key={o.lien}>
                  <Link href={internal(o.lien)} className="group flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition hover:border-teal">
                    <span className="flex w-14 shrink-0 flex-col items-center rounded-xl bg-sky py-2 text-navy">
                      <span className="sr-only">Date limite : {o.date_limite}</span>
                      <span aria-hidden className="font-heading text-xl leading-none font-extrabold">{tile?.day ?? "–"}</span>
                      <span aria-hidden className="mt-1 text-xs font-semibold">{tile?.month}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 leading-6 font-semibold text-navy group-hover:text-teal-700">{o.intitule}</span>
                      {place && <span className="mt-0.5 block truncate text-sm text-slate-600">{place}</span>}
                    </span>
                    <ArrowRight className="size-5 shrink-0 text-teal-700 transition group-hover:translate-x-1" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
          <Link href={platform} className={buttonClasses({ variant: "secondary" })}>
            Voir toutes les offres correspondantes
          </Link>
        </ArticleSection>
      )}

      {faq.length > 0 && (
        <ArticleSection id="questions-frequentes" heading="Questions fréquentes">
          <ArticleFaq items={faq} />
        </ArticleSection>
      )}

      <footer className="space-y-3 border-t border-slate-200 pt-6 text-sm leading-6 text-slate-600">
        <p>
          Rédigé par <strong className="text-navy">{ARTICLE_AUTHOR}</strong>
          {facts.date_des_donnees ? `, d'après les données publiées sur LinkProB2B au ${facts.date_des_donnees}` : ""}. Sources :{" "}
          {(facts.sources ?? "BOAMP et TED").replace(/\.\s*$/, "")}. Vérifiez toujours les conditions sur l&apos;avis officiel avant de répondre.
        </p>
        <p>
          Par région :{" "}
          {REGIONS.slice(0, 13).map((r, i) => (
            <span key={r.slug}>
              {i > 0 && " · "}
              <Link href={`/opportunites/${r.slug}`} className="font-medium text-teal-700 underline underline-offset-2">
                {r.name}
              </Link>
            </span>
          ))}
        </p>
      </footer>
    </ArticlePage>
  );
}
