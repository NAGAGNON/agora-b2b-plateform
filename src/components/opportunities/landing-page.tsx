import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { JsonLd, breadcrumbLd, offerListLd } from "@/components/json-ld";
import { OpportunityResults } from "@/components/opportunities/opportunity-results";
import { FeaturedNeeds } from "@/components/opportunities/featured-needs";
import { ButtonLink } from "@/components/ui/button";
import { searchOpportunities } from "@/lib/queries/opportunities";
import { parseOpportunityFilters, type RawSearchParams } from "@/lib/search-params";
import { listingIndexing, pageMetadata } from "@/lib/seo";
import { MIN_INDEXABLE, landingDescription, landingSubject, landingTitle, type Landing } from "@/lib/landing";
import { getSession } from "@/lib/auth";
import { getPlatformStats } from "@/lib/queries/platform";
import { FreshnessBar } from "@/components/opportunities/freshness";
import { AlertLeadForm } from "@/components/alert-lead-form";
import { regionBySlug } from "@/lib/geo";
import { PageHero } from "@/components/layout/page-hero";
import { familyPhoto, sectorFamilySlug } from "@/components/opportunities/sector-visual";
import { LandingInsights } from "@/components/opportunities/landing-insights";
import { LandingProCard } from "@/components/billing/landing-pro-card";
import { CampaignCompanies } from "@/components/campaign-companies";

export async function landingMetadata(landing: Landing, path: string, sp: RawSearchParams): Promise<Metadata> {
  const { total } = await searchOpportunities(parseOpportunityFilters(landing.fixed), 1);
  // « France » reprend toute la liste : adresse canonique /opportunites (pas de doublon)
  const canonical = landing.kind === "france" ? "/opportunites" : (landing.crumbs.at(-1)?.path ?? path);
  const listing = listingIndexing(canonical, sp);
  return pageMetadata({
    title: landingTitle(landing.title, total),
    description: landingDescription(landing.description, total),
    // Adresse canonique (ex. /opportunites/finistere → /opportunites/bretagne/finistere)
    path: listing.path,
    // Pas d'indexation des pages sans contenu suffisant ni des combinaisons de filtres (pagination seule : indexée).
    noindex: total < MIN_INDEXABLE || listing.filtered,
  });
}

/** Page d'atterrissage (France, région, département, secteur) : liste filtrée + liens utiles. */
export async function LandingPage({ landing, path, sp }: { landing: Landing; path: string; sp: RawSearchParams }) {
  // Le visiteur a changé un filtre propre à cette page (autre région, autre secteur, « France entière ») :
  // la recherche continue sur la liste générale avec ses choix, au lieu d'être ignorée.
  const overridden = Object.entries(landing.fixed).some(([k, v]) => k in sp && sp[k] !== v);
  if (overridden) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...landing.fixed, ...sp })) {
      for (const x of Array.isArray(v) ? v : [v]) if (x) qs.append(k, x);
    }
    redirect(`/opportunites${qs.size ? `?${qs}` : ""}`);
  }
  const filters = parseOpportunityFilters({ ...sp, ...landing.fixed });
  const session = await getSession();
  const crumbs = [{ name: "Opportunités", path: "/opportunites" }, ...landing.crumbs];
  const sector = landing.sector ?? (typeof landing.fixed.secteur === "string" ? landing.fixed.secteur : null);
  const family = sectorFamilySlug(sector);
  // Offres de la première page, en données structurées (liste lisible par Google et les assistants IA)
  const { rows: listed, total: listedTotal } = await searchOpportunities(parseOpportunityFilters(landing.fixed), 10);
  const landingLabel = landingSubject(landing.heading);
  return (
    <>
      {/* Pour Google : l'accueil en premier (la liste générale est réservée aux membres et redirige vers l'inscription) */}
      <JsonLd data={breadcrumbLd([{ name: "Accueil", path: "/" }, ...landing.crumbs])} />
      {listed.length > 0 && <JsonLd data={offerListLd(landing.heading, landing.crumbs.at(-1)?.path ?? path, listed.map((o) => ({ id: o.id, title: o.title })))} />}
      <PageHero
        compact={!family}
        eyebrow={landing.kind === "france" ? "France entière" : undefined}
        image={family ? familyPhoto(family) : undefined}
        title={landing.heading}
        intro={landing.intro}
        before={
          <nav aria-label="Fil d'Ariane" className="mb-3 text-sm text-slate-600">
            {crumbs.map((c, i) => (
              <span key={c.path}>
                {i > 0 && " / "}
                {i < crumbs.length - 1 ? (
                  <Link href={c.path} className="hover:underline">
                    {c.name}
                  </Link>
                ) : (
                  <span className="text-navy">{c.name}</span>
                )}
              </span>
            ))}
          </nav>
        }
      >
        <FreshnessBar stats={await getPlatformStats()} />
      </PageHero>
      <div className="container-page py-8 sm:py-10">
      {!session && landing.kind !== "france" && (
        <div className="mb-6 max-w-3xl">
          <AlertLeadForm
            title="Recevoir ces marchés par e-mail"
            label={landingSubject(landing.heading)}
            sector={sector}
            department={typeof landing.fixed.departement === "string" ? landing.fixed.departement : null}
            region={typeof landing.fixed.region === "string" ? (regionBySlug(landing.fixed.region)?.name ?? null) : null}
            path={path}
          />
        </div>
      )}
      {landing.children && landing.children.length > 0 && (
        <details className="mb-6 rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <summary className="cursor-pointer font-semibold text-navy">{landing.childrenLabel ?? (landing.kind === "region" ? "Par département" : "Par région")}</summary>
          <ul className="mt-3 flex flex-wrap gap-2">
            {landing.children.map((c) => (
              <li key={c.path}>
                <Link href={c.path} className="inline-block rounded-full bg-sky px-3 py-1 text-navy hover:bg-sky-200">
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
      {filters.page === 1 && <FeaturedNeeds sector={filters.sector} department={filters.department} region={filters.region ? (regionBySlug(filters.region)?.name ?? null) : null} />}
      <OpportunityResults filters={filters} rawParams={sp} basePath={path} searchLabel={landing.kind === "specialty" ? landingLabel : undefined} />
      {filters.page === 1 && sector && landing.kind !== "france" && (
        <div className="mt-8">
          {/* Entreprises de ce métier en campagne de visibilité (deuxième source de revenus) */}
          <CampaignCompanies sector={sector} title={`Entreprises « ${landingLabel} » mises en avant`} limit={2} />
        </div>
      )}
      {filters.page === 1 && sector && landing.kind !== "france" && listedTotal >= 3 && <LandingProCard label={landingLabel} total={listedTotal} />}
      {filters.page === 1 && <LandingInsights landing={landing} />}
      {landing.related && landing.related.links.length > 0 && (
        <section className="mt-8" aria-labelledby="related-landings">
          <h2 id="related-landings" className="text-lg font-bold">
            {landing.related.label}
          </h2>
          <ul className="mt-3 flex flex-wrap gap-2 text-sm">
            {landing.related.links.map((c) => (
              <li key={c.path}>
                <Link href={c.path} className="inline-block rounded-full bg-sky px-3 py-1 text-navy hover:bg-sky-200">
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!session && (
        <div className="mt-10 flex flex-col items-start gap-3 rounded-2xl bg-sky p-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-semibold text-navy">Vous recherchez des opportunités similaires ? Créez votre compte LinkProB2B et recevez-les par alerte.</p>
          <ButtonLink href="/inscription">Créer mon compte gratuitement</ButtonLink>
        </div>
      )}
      </div>
    </>
  );
}
