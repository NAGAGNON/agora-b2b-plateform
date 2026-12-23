import Link from "next/link";
import { ArrowRight, BellRing, Lock, MapPin, Search, Tag } from "lucide-react";
import { JsonLd, breadcrumbLd, offerListLd } from "@/components/json-ld";
import { PageHero } from "@/components/layout/page-hero";
import { FreshnessBar } from "@/components/opportunities/freshness";
import { OpportunityCard } from "@/components/opportunities/opportunity-card";
import { ButtonLink } from "@/components/ui/button";
import { searchOpportunities } from "@/lib/queries/opportunities";
import { parseOpportunityFilters } from "@/lib/search-params";
import { getOpenCounts, getPlatformStats } from "@/lib/queries/platform";
import { MIN_INDEXABLE } from "@/lib/landing";
import { SECTORS } from "@/lib/constants";
import { REGIONS } from "@/lib/geo";

const nf = new Intl.NumberFormat("fr-FR");
/** Offres montrées sans compte ; la recherche, les filtres et la suite de la liste demandent un compte gratuit. */
const SHOWN = 12;

/**
 * Page Opportunités vue sans compte : les dernières offres et les liens vers chaque métier et chaque
 * région. C'est la porte d'entrée de Google et des assistants vers toutes les pages d'offres.
 */
export async function PublicHub() {
  const [{ rows, total }, count, stats] = await Promise.all([searchOpportunities(parseOpportunityFilters({}), SHOWN), getOpenCounts(), getPlatformStats()]);
  const sectors = SECTORS.map((s) => ({ ...s, n: count("sector", s.slug) }))
    .filter((s) => s.n >= MIN_INDEXABLE)
    .sort((a, b) => b.n - a.n);
  const regions = REGIONS.map((r) => ({ ...r, n: count("region", r.name) }))
    .filter((r) => r.n >= MIN_INDEXABLE)
    .sort((a, b) => b.n - a.n);
  const rest = Math.max(0, total - rows.length);
  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: "Opportunités", path: "/opportunites" }])} />
      {rows.length > 0 && (
        <JsonLd
          data={offerListLd(
            "Appels d'offres et besoins d'entreprises en France",
            "/opportunites",
            rows.map((o) => ({ id: o.id, title: o.title })),
          )}
        />
      )}
      <PageHero
        compact
        eyebrow="Marchés publics et besoins d'entreprises"
        title="Explorer les opportunités"
        intro="Appels d'offres publics, consultations et besoins publiés par des entreprises, partout en France, mis à jour chaque jour."
      >
        <form action="/opportunites" method="get" role="search" className="mt-2 flex max-w-2xl flex-col gap-2 rounded-2xl bg-white p-2 shadow-lg ring-1 ring-slate-200 sm:flex-row">
          <label htmlFor="hub-q" className="sr-only">
            Métier, mot-clé ou ville
          </label>
          <div className="flex flex-1 items-center gap-2 px-3">
            <Search className="size-5 shrink-0 text-slate-500" aria-hidden />
            <input id="hub-q" name="q" placeholder="Nettoyage, électricité, Rennes…" className="h-12 w-full bg-transparent text-navy placeholder:text-slate-500 focus:outline-none" />
          </div>
          <button type="submit" className="h-12 rounded-xl bg-navy px-6 font-bold text-white transition hover:bg-navy-900">
            Rechercher
          </button>
        </form>
        <FreshnessBar stats={stats} className="mt-5" />
      </PageHero>

      <div className="container-page py-8 sm:py-10">
        <h2 className="text-xl font-bold text-navy">Les dernières offres publiées</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="hub-offers">
          {rows.map((o) => (
            <OpportunityCard key={o.id} o={o} />
          ))}
        </div>

        <section aria-labelledby="hub-more" className="mt-8 overflow-hidden rounded-3xl bg-navy p-6 text-white sm:p-10" data-testid="hub-signup">
          <h2 id="hub-more" className="text-2xl font-extrabold text-white sm:text-3xl">
            {rest > 0 ? `${nf.format(rest)} autres offres ouvertes vous attendent` : "Toutes les offres de votre métier, au même endroit"}
          </h2>
          <ul className="mt-4 grid gap-3 text-white/85 sm:grid-cols-3">
            <li className="flex gap-2">
              <Search className="mt-0.5 size-5 shrink-0 text-teal-300" aria-hidden /> Recherche et filtres par métier, ville et date limite
            </li>
            <li className="flex gap-2">
              <BellRing className="mt-0.5 size-5 shrink-0 text-teal-300" aria-hidden /> Les nouvelles offres de votre métier chaque matin
            </li>
            <li className="flex gap-2">
              <Lock className="mt-0.5 size-5 shrink-0 text-teal-300" aria-hidden /> Le lien officiel, le dossier et l&apos;aide pour répondre
            </li>
          </ul>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <ButtonLink href="/inscription?suite=%2Fopportunites" size="lg">
              Créer mon compte gratuit
            </ButtonLink>
            <Link href="/connexion?suite=%2Fopportunites" className="font-semibold text-teal-200 underline-offset-4 hover:underline">
              J&apos;ai déjà un compte
            </Link>
          </div>
        </section>

        {sectors.length > 0 && (
          <section aria-labelledby="hub-metiers" className="mt-12">
            <h2 id="hub-metiers" className="flex items-center gap-2 text-xl font-bold text-navy">
              <Tag className="size-5 text-teal-700" aria-hidden /> Par métier
            </h2>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {sectors.map((s) => (
                <li key={s.slug}>
                  <Link
                    href={`/opportunites/${s.slug}`}
                    className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 transition hover:-translate-y-0.5 hover:border-teal hover:shadow-md"
                  >
                    <span className="font-semibold text-navy">{s.label}</span>
                    <span className="flex items-center gap-1 text-sm text-slate-600 tabular-nums">
                      {nf.format(s.n)} <ArrowRight className="size-4 text-teal-700 transition group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {regions.length > 0 && (
          <section aria-labelledby="hub-regions" className="mt-12">
            <h2 id="hub-regions" className="flex items-center gap-2 text-xl font-bold text-navy">
              <MapPin className="size-5 text-teal-700" aria-hidden /> Par région
            </h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {regions.map((r) => (
                <li key={r.slug}>
                  <Link href={`/opportunites/${r.slug}`} className="inline-flex items-center gap-2 rounded-full bg-sky px-4 py-2 text-navy transition hover:bg-sky-200">
                    {r.name} <span className="text-sm text-slate-600 tabular-nums">{nf.format(r.n)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="mt-10 text-slate-700">
          Vous cherchez un acheteur précis ?{" "}
          <Link href="/acheteurs" className="font-semibold text-teal-700 underline">
            Voir les acheteurs publics et leurs marchés
          </Link>
          .
        </p>
      </div>
    </>
  );
}
