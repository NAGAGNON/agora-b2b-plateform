import { FeaturedStrip } from "@/components/featured-strip";
import Link from "next/link";
import { requireAccount } from "@/lib/members-only";
import { notFound } from "next/navigation";
import { hasListParams } from "@/lib/tracking-params";
import { PublicHub } from "@/components/opportunities/public-hub";
import { headers } from "next/headers";
import { OpportunityResults } from "@/components/opportunities/opportunity-results";
import { FeaturedNeeds } from "@/components/opportunities/featured-needs";
import { regionBySlug } from "@/lib/geo";
import { searchOpportunities } from "@/lib/queries/opportunities";
import { PAGE_SIZE } from "@/lib/constants";
import { parseOpportunityFilters } from "@/lib/search-params";
import { listingIndexing, pageMetadata } from "@/lib/seo";
import { getPlatformStats } from "@/lib/queries/platform";
import { FreshnessBar } from "@/components/opportunities/freshness";
import { PageHero } from "@/components/layout/page-hero";
import { OpportunitySearch } from "@/components/opportunities/opportunity-search";
import { Suspense } from "react";
import { UpgradeGate } from "@/components/billing/upsell";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/auth";
import { CompanySetupBanner } from "@/components/dashboard/company-setup-banner";

export async function generateMetadata(props: PageProps<"/opportunites">) {
  const sp = await props.searchParams;
  const listing = listingIndexing("/opportunites", sp);
  return pageMetadata({
    title: "Opportunités B2B et appels d'offres",
    description: "Besoins d'entreprises, demandes de devis, consultations et marchés publics partout en France, par région, département, ville et secteur.",
    path: listing.path,
    // Les combinaisons de filtres ne sont pas indexées (évite les pages dupliquées) ; la pagination seule l'est.
    noindex: listing.filtered,
  });
}

export default async function OpportunitiesPage(props: PageProps<"/opportunites">) {
  const sp = await props.searchParams;
  // Sans compte : première page ouverte à tous ; recherche, filtres et pages suivantes après inscription
  if (!hasListParams(Object.keys(sp)) && !(await getSession())) return <PublicHub />;
  await requireAccount("/opportunites", sp);
  const filters = parseOpportunityFilters(sp);
  // Page au-delà des résultats (ou au-delà de la limite de 500) : page introuvable, jamais une page vide indexée
  const requested = typeof sp.page === "string" ? Number(sp.page) : 1;
  if (requested > 500) notFound();
  if (filters.page > 1) {
    const { total } = await searchOpportunities(filters);
    if ((filters.page - 1) * PAGE_SIZE >= total) notFound();
  }
  const searching = Boolean(filters.q) || Object.keys(sp).some((k) => k !== "page");
  // Offre Gratuite (après la phase de lancement) : nombre de recherches par semaine limité ; au-delà,
  // l'essai Pro ou l'offre de lancement est proposé à la place des résultats
  const h = await headers();
  const prefetch = Boolean(h.get("next-router-prefetch")) || h.get("purpose") === "prefetch";
  const allowed = searching && filters.page === 1 && !prefetch ? await (await createClient()).rpc("count_search").then((r) => r.data !== false) : true;
  return (
    <>
      <PageHero
        compact
        eyebrow="Marchés publics et besoins d'entreprises"
        title="Explorer les opportunités"
        intro={
          <>
            Appels d&apos;offres publics, consultations et besoins publiés par des entreprises, partout en France.
            <span className="hidden sm:inline"> La source de chaque opportunité est toujours indiquée, avec un lien vers l&apos;annonce officielle.</span>{" "}
            Freelance ?{" "}
            <Link href="/independants" className="font-semibold text-teal-700 underline">
              Voir les missions de votre métier
            </Link>
            .
          </>
        }
      >
        <Suspense fallback={null}>
          <OpportunitySearch initial={filters.q ?? ""} />
        </Suspense>
        <FreshnessBar stats={await getPlatformStats()} className="mt-5" />
      </PageHero>
      <div className="container-page py-8 sm:py-10">
      {await getSession().then((s) => (s && s.memberships.length === 0 ? <CompanySetupBanner openCount={0} suite="/opportunites" /> : null))}
      {allowed ? (
        <OpportunityResults filters={filters} rawParams={sp} basePath="/opportunites" trackSearch={searching} />
      ) : (
        <UpgradeGate
          session={await getSession()}
          testId="search-limit"
          title="Vos 5 recherches gratuites du jour sont utilisées"
          reason="Avec Pro, vos recherches sont illimitées."
          suite={`/opportunites?${new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])))}`}
        />
      )}
      {/* Les besoins d'entreprises mis en avant viennent après les résultats : la recherche d'abord */}
      {filters.page === 1 && filters.origin !== "EXTERNAL" && (
        <div className="mt-12 space-y-8">
          <FeaturedStrip kind="NEED" />
          {!filters.q && <FeaturedNeeds sector={filters.sector} department={filters.department} region={filters.region ? (regionBySlug(filters.region)?.name ?? null) : null} />}
        </div>
      )}
      </div>
    </>
  );
}
