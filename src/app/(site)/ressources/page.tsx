import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ArticleCard } from "@/components/article/blocks";
import { GUIDE_CATEGORIES, GUIDE_VISUALS } from "@/content/guide-visuals";
import { guideCard } from "@/content/guide-cards";
import { publishedGuides } from "@/content/guides";
import { PageHero } from "@/components/layout/page-hero";
import { anchor, typo } from "@/lib/article-layout";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Ressources et guides",
  description: "Guides simples pour trouver des appels d'offres, y répondre, travailler à plusieurs, comparer les outils et rédiger un cahier des charges.",
  path: "/ressources",
});

// Régénérée chaque heure : les comparatifs programmés apparaissent seuls, le jour prévu
export const revalidate = 3600;

/** Jamais une carte seule sur la dernière ligne */
const columns = (n: number) => (n === 2 ? "lg:grid-cols-2" : n % 3 === 1 ? "lg:grid-cols-4" : "lg:grid-cols-3");

const FEATURED = "appels-d-offres-micro-entreprise";

export default function ResourcesPage() {
  // Les comparatifs les plus récents d'abord ; les autres guides gardent leur ordre
  const all = [...publishedGuides()].sort((a, b) => (b.publishOn ?? "").localeCompare(a.publishOn ?? ""));
  const featured = all.find((g) => g.slug === FEATURED) ?? all[0];
  const groups = GUIDE_CATEGORIES.map((name) => ({ name, id: anchor(name), guides: all.filter((g) => g !== featured && GUIDE_VISUALS[g.slug].category === name) })).filter((g) => g.guides.length);
  return (
    <>
      <PageHero compact eyebrow="Guides pratiques" title="Ressources" intro="Des guides courts, en mots simples, pour trouver des marchés, y répondre et travailler avec d'autres entreprises.">
        <nav aria-label="Rubriques" className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <a key={g.id} href={`#${g.id}`} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-navy transition hover:border-teal-700 hover:text-teal-700">
              {g.name}
            </a>
          ))}
        </nav>
      </PageHero>
      <div className="container-page space-y-14 py-10 sm:py-14">
        <Link href={`/ressources/${featured.slug}`} className="group relative isolate flex min-h-72 items-end overflow-hidden rounded-3xl p-6 sm:min-h-96 sm:p-10">
          <Image src="/images/metiers/travaux-btp.webp" alt="" fill unoptimized priority sizes="100vw" className="-z-20 object-cover transition duration-700 group-hover:scale-105" />
          <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-navy via-navy/75 to-navy/25" />
          <span className="max-w-2xl text-white">
            <span className="inline-block rounded-full bg-teal px-3 py-1 text-xs font-bold text-navy">Pour commencer</span>
            <span className="mt-2 block font-heading text-2xl leading-tight font-extrabold text-balance sm:text-4xl">{typo(featured.title)}</span>
            <span className="mt-3 block leading-7 text-slate-100">{typo(featured.description)}</span>
            <span className="mt-4 inline-flex items-center gap-1.5 font-semibold text-teal">
              Lire le guide <ArrowRight className="size-4 transition group-hover:translate-x-1" aria-hidden />
            </span>
          </span>
        </Link>
        {groups.map((g) => (
          <section key={g.id} id={g.id} className="scroll-mt-28">
            <h2 className="text-2xl font-extrabold sm:text-3xl">{g.name}</h2>
            <ul className={`mt-5 grid gap-3 sm:grid-cols-2 sm:gap-5 ${columns(g.guides.length)}`}>
              {g.guides.map((x) => (
                <li key={x.slug}>
                  <ArticleCard compact a={{ ...guideCard(x, true), tag: undefined }} />
                </li>
              ))}
            </ul>
          </section>
        ))}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { href: "/analyses", t: "Analyses des marchés", d: "Marchés publics et besoins par secteur et par département, chaque mois." },
            { href: "/comment-ca-marche", t: "Comment ça marche", d: "Le fonctionnement de la plateforme en détail." },
            { href: "/faq", t: "Questions fréquentes", d: "Provenance, modération, tarifs, données." },
            { href: "/contact", t: "Une question ?", d: "Écrivez-nous, nous enrichirons ces ressources." },
          ].map((x) => (
            <Link key={x.href} href={x.href} className="rounded-2xl bg-sky p-5 transition hover:bg-sky/70">
              <p className="font-semibold text-navy">{x.t}</p>
              <p className="mt-1 text-sm text-slate-600">{x.d}</p>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
