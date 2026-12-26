import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { publishedGuides, type Guide } from "@/content/guides";
import { GUIDE_VISUALS } from "@/content/guide-visuals";
import { nextGuides } from "@/content/guide-cards";
import { ArticlePage } from "@/components/article/article-page";
import { ArticleFaq, ArticleSection, ArticleText, KeyPoints, PhotoCta, SmartList } from "@/components/article/blocks";
import { ComparisonTable } from "@/components/comparison-table";
import { anchor, readingMinutes, splitNumber, typo } from "@/lib/article-layout";
import { ARTICLE_AUTHOR, pageMetadata } from "@/lib/seo";
import { JsonLd, articleLd, breadcrumbLd, faqLd } from "@/components/json-ld";

// Régénérée chaque heure : un comparatif programmé apparaît seul, le jour prévu
export const revalidate = 3600;

export function generateStaticParams() {
  return publishedGuides().map((g) => ({ slug: g.slug }));
}

export async function generateMetadata(props: PageProps<"/ressources/[slug]">) {
  const { slug } = await props.params;
  const g = publishedGuides().find((x) => x.slug === slug);
  if (!g) return { title: "Guide introuvable" };
  return pageMetadata({ title: g.seoTitle ?? g.title, description: g.description, path: `/ressources/${g.slug}` });
}

/** Action proposée selon le lecteur : trouver des offres, ou publier un besoin. */
function guideCta(g: Guide) {
  if (g.audience === "Demandeurs")
    return {
      title: "Recevez des propositions pour votre besoin",
      text: "Décrivez votre besoin en quelques minutes : les entreprises du métier, dans votre zone, vous répondent sur LinkProB2B.",
      primary: { href: "/publier", label: "Publier mon besoin" },
      secondary: { href: "/entreprises", label: "Chercher une entreprise" },
    };
  return {
    title: g.table ? "Essayez avec votre métier et votre département" : "Voyez les offres ouvertes dans votre métier",
    text: "L'inscription est gratuite et prend quelques minutes. Vous choisissez votre métier et votre zone, et vous recevez les nouvelles offres le matin.",
    primary: { href: "/inscription", label: "Créer mon compte gratuit" },
    secondary: { href: "/opportunites", label: "Voir les offres ouvertes" },
  };
}

export default async function GuidePage(props: PageProps<"/ressources/[slug]">) {
  const { slug } = await props.params;
  const g = publishedGuides().find((x) => x.slug === slug);
  if (!g) notFound();
  const visual = GUIDE_VISUALS[g.slug];
  const buyer = g.audience === "Demandeurs";
  const photo = buyer ? "/images/illustrations/equipe.webp" : visual.image.includes("travaux-btp") ? "/images/metiers/transport-logistique.webp" : "/images/metiers/travaux-btp.webp";
  // La photo avec l'action coupe la lecture au milieu, seulement si l'article est assez long
  const photoAfter = g.sections.length >= 3 ? Math.ceil(g.sections.length / 2) - 1 : -1;
  const links = (g.related ?? []).filter((r) => !r.href.startsWith("/ressources/"));
  const toc = [
    ...(g.table ? [{ id: "comparatif", label: "Le comparatif" }] : []),
    ...g.sections.map((s) => ({ id: anchor(s.heading), label: typo(splitNumber(s.heading).title) })),
    ...(g.faq?.length ? [{ id: "questions-frequentes", label: "Questions fréquentes" }] : []),
  ];
  return (
    <ArticlePage
      parent={{ href: "/ressources", label: "Ressources" }}
      tag={visual.category}
      title={g.title}
      intro={g.description}
      image={visual.image}
      minutes={readingMinutes([
        g.description,
        ...g.sections.flatMap((s) => [...(s.paragraphs ?? []), ...(s.bullets ?? [])]),
        ...(g.faq ?? []).flatMap((f) => [f.question, f.answer]),
        ...(g.table?.rows.flat() ?? []),
      ])}
      date={g.updated ? `Vérifié le ${g.updated}` : undefined}
      toc={toc}
      cta={guideCta(g)}
      related={nextGuides(g)}
    >
      <JsonLd
        data={[
          articleLd({ title: g.title, description: g.description, path: `/ressources/${g.slug}`, image: visual.image, publishedAt: g.publishOn }),
          breadcrumbLd([
            { name: "Ressources", path: "/ressources" },
            { name: g.title, path: `/ressources/${g.slug}` },
          ]),
          ...(g.faq?.length ? [faqLd(g.faq)] : []),
        ]}
      />
      <KeyPoints points={visual.points} />
      {g.table && (
        <ArticleSection id="comparatif" heading="Le comparatif">
          <ComparisonTable {...g.table} />
        </ArticleSection>
      )}
      {g.sections.map((s, i) => (
        <Fragment key={s.heading}>
          <ArticleSection id={anchor(s.heading)} heading={s.heading}>
            {s.paragraphs?.map((p) => <ArticleText key={p}>{p}</ArticleText>)}
            {s.bullets && <SmartList heading={s.heading} items={s.bullets} />}
          </ArticleSection>
          {i === photoAfter && (
            <PhotoCta
              image={photo}
              title={buyer ? "Des entreprises peuvent répondre à votre besoin" : "Des marchés sont ouverts en ce moment près de chez vous"}
              href={buyer ? "/publier" : "/opportunites"}
              label={buyer ? "Publier mon besoin" : "Voir les offres"}
            />
          )}
        </Fragment>
      ))}
      {g.faq && g.faq.length > 0 && (
        <ArticleSection id="questions-frequentes" heading="Questions fréquentes">
          <ArticleFaq items={g.faq} />
        </ArticleSection>
      )}
      <footer className="space-y-3 border-t border-slate-200 pt-6 text-sm leading-6 text-slate-600 [&_a]:font-medium [&_a]:text-teal-700 [&_a]:underline [&_a]:underline-offset-2">
        <p>
          Rédigé par <strong className="text-navy">{ARTICLE_AUTHOR}</strong>
        </p>
        {links.length > 0 && (
          <p>
            Voir aussi :{" "}
            {links.map((r, i) => (
              <Fragment key={r.href}>
                {i > 0 && " · "}
                <Link href={r.href}>{r.label}</Link>
              </Fragment>
            ))}
          </p>
        )}
        {g.sources && (
          <p>
            Sources :{" "}
            {g.sources.map((x, i) => (
              <Fragment key={x.url}>
                {i > 0 && " · "}
                <a href={x.url} target="_blank" rel="nofollow noopener noreferrer">
                  {x.label}
                </a>
              </Fragment>
            ))}
          </p>
        )}
        {g.note && (
          <p>
            {g.note} <Link href="/contact">Nous écrire</Link>
          </p>
        )}
      </footer>
    </ArticlePage>
  );
}
