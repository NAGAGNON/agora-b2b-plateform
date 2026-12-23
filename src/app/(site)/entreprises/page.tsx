import Link from "next/link";
import { MapPin, Search } from "lucide-react";
import { FeaturedStrip } from "@/components/featured-strip";
import { Directory } from "@/components/companies/directory";
import { breadcrumbLd, JsonLd } from "@/components/json-ld";
import { ButtonLink } from "@/components/ui/button";
import { track } from "@/lib/analytics";
import { getSession } from "@/lib/auth";
import { requireAccount } from "@/lib/members-only";
import { parseCompanyFilters } from "@/lib/search-params";
import { listingIndexing, pageMetadata } from "@/lib/seo";
import { hasListParams } from "@/lib/tracking-params";

export async function generateMetadata(props: PageProps<"/entreprises">) {
  const sp = await props.searchParams;
  const listing = listingIndexing("/entreprises", sp);
  return pageMetadata({
    title: "Annuaire des entreprises B2B : fournisseurs et prestataires",
    description: "Trouvez des fournisseurs et prestataires B2B partout en France : industrie, sous-traitance, informatique, cybersécurité, BTP, logistique.",
    path: listing.path,
    noindex: listing.filtered,
  });
}

export default async function DirectoryPage(props: PageProps<"/entreprises">) {
  const sp = await props.searchParams;
  // Première page ouverte à tous ; recherche, filtres et suite de la liste : inscription puis retour ici
  if (hasListParams(Object.keys(sp))) await requireAccount("/entreprises", sp);
  const session = await getSession();
  const cf = parseCompanyFilters(sp);
  if (cf.page === 1 && (cf.q || cf.sector || cf.family || cf.department || cf.city || cf.show || cf.kind || cf.size || cf.skills.length))
    void track("search_companies", { has_query: Boolean(cf.q), sector: cf.sector ?? cf.family ?? null, department: cf.department ?? null });
  const text = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  return (
    <div className="bg-slate-50">
      <JsonLd data={breadcrumbLd([{ name: "Annuaire", path: "/entreprises" }])} />
      <section className="relative isolate overflow-hidden bg-navy-900 text-white">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute inset-0 bg-[radial-gradient(60rem_26rem_at_80%_0,#0f4d63,transparent)]" />
          <div className="absolute -bottom-40 left-1/4 size-96 animate-aurora rounded-full bg-teal/15 blur-3xl" />
        </div>
        <div className="container-page pt-12 pb-32 text-center sm:pt-16">
          <h1 className="mx-auto max-w-3xl animate-rise text-3xl font-extrabold text-balance text-white sm:text-5xl">Trouvez l&apos;entreprise qu&apos;il vous faut</h1>
          <p className="mx-auto mt-4 max-w-2xl animate-rise text-base text-white/80 [animation-delay:80ms] sm:text-lg">Prestataires, fournisseurs et sous-traitants, partout en France</p>
          <form action="/entreprises" method="get" role="search" className="mx-auto mt-8 grid max-w-4xl animate-rise gap-2 rounded-3xl bg-white p-2.5 text-left shadow-2xl [animation-delay:160ms] sm:grid-cols-[1.4fr_1fr_auto] sm:items-center">
            <label className="flex items-center gap-3 px-3 py-1.5 sm:border-r sm:border-slate-200">
              <Search className="size-5 shrink-0 text-teal-700" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold text-navy">Métier ou besoin</span>
                <input name="q" defaultValue={text(sp.q)} placeholder="Nettoyage de fin de chantier" className="h-7 w-full bg-transparent text-navy placeholder:text-slate-500 focus:outline-none" />
              </span>
            </label>
            <label className="flex items-center gap-3 px-3 py-1.5">
              <MapPin className="size-5 shrink-0 text-teal-700" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold text-navy">Ville ou département</span>
                <input name="ou" defaultValue={text(sp.ou)} placeholder="Rennes, 35" className="h-7 w-full bg-transparent text-navy placeholder:text-slate-500 focus:outline-none" />
              </span>
            </label>
            <button type="submit" className="h-13 rounded-2xl bg-teal-700 px-7 font-bold text-white transition hover:bg-teal-800">
              Rechercher
            </button>
          </form>
        </div>
      </section>
      <div className="container-page pb-12">
        <Directory filters={cf} rawParams={sp} basePath="/entreprises" overlap preview={!session} />
        <div className="mt-10">
          <FeaturedStrip kind="COMPANY" />
        </div>
        <Link
          href="/disponibilites"
          className="group mt-4 flex items-center gap-3 rounded-3xl bg-gradient-to-r from-teal-50 to-white p-5 ring-1 ring-teal/30 transition hover:-translate-y-0.5 hover:shadow-md"
          data-testid="directory-available"
        >
          <span className="relative flex size-3 shrink-0" aria-hidden>
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-teal opacity-60" />
            <span className="relative inline-flex size-3 rounded-full bg-teal" />
          </span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="font-semibold text-navy">Besoin d&apos;un prestataire rapidement ?</span>{" "}
            <span className="text-slate-600">Voyez les entreprises qui se disent disponibles en ce moment, près de chez vous.</span>
          </span>
          <span className="shrink-0 text-sm font-semibold text-teal-700 group-hover:underline">Disponibilités →</span>
        </Link>
        <section aria-label="Référencer votre entreprise" className="relative mt-6 overflow-hidden rounded-[2rem] bg-navy p-6 text-white shadow-xl sm:p-10">
          <div aria-hidden className="pointer-events-none absolute -top-20 -right-10 size-64 animate-aurora rounded-full bg-teal/30 blur-3xl" />
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xl font-bold">Vous êtes fournisseur ou prestataire ?</p>
              <p className="mt-1 max-w-2xl text-sm text-white/80">Référencez gratuitement votre entreprise : les acheteurs vous trouvent ici, et vous recevez les opportunités de votre secteur.</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {session ? <ButtonLink href="/dashboard/entreprise">Compléter ma fiche</ButtonLink> : <ButtonLink href="/inscription">Créer mon profil</ButtonLink>}
              <ButtonLink href="/publier" variant="outline" className="border-white/30 bg-white/5 text-white hover:bg-white/10">
                Publier un besoin
              </ButtonLink>
            </div>
          </div>
        </section>
        <p className="mt-6 text-center text-xs text-slate-600">
          Seules les entreprises ayant choisi d&apos;apparaître dans l&apos;annuaire sont affichées, avec les informations qu&apos;elles déclarent elles-mêmes. « Vérifiée » : contrôle effectué par LinkProB2B.
        </p>
      </div>
    </div>
  );
}
