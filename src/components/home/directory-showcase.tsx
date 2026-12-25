import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BadgeCheck, MapPin, Search } from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { LogoMarquee } from "@/components/home/member-proof";
import { familyPhoto, sectorFamilySlug } from "@/components/opportunities/sector-visual";
import { directoryFamilyCounts, searchCompanies } from "@/lib/queries/companies";
import { getSectorLabels } from "@/lib/queries/platform";
import { sectorLabel } from "@/lib/constants";
import { SECTOR_FAMILIES, mainSector } from "@/lib/sector-families";

/**
 * Accueil : vitrine de l'annuaire. Grands domaines de métiers en photo (avec le nombre réel
 * d'entreprises quand il y en a) et une sélection d'entreprises de l'annuaire public, présentées
 * avec leur photo de domaine, leur logo et leur ville. Uniquement des entreprises ayant choisi
 * d'apparaître dans l'annuaire ; rien n'est affiché si la lecture échoue.
 */
export async function DirectoryShowcase() {
  const [{ rows }, counts, labels] = await Promise.all([
    searchCompanies({ skills: [], page: 1 }, 16).catch(() => ({ rows: [] as Awaited<ReturnType<typeof searchCompanies>>["rows"] })),
    directoryFamilyCounts().catch(() => new Map<string, number>()),
    getSectorLabels(),
  ]);
  // Entreprises ayant mis leur logo : bandeau défilant (leur choix d'apparaître dans l'annuaire)
  const withLogo = rows.filter((c) => c.logo_path).map((c) => ({ name: c.name, slug: c.slug, logo_path: c.logo_path, city: c.city, region: null }));
  return (
    <section aria-labelledby="annuaire" className="cv-auto py-16 sm:py-24">
      <div className="container-page">
        <div className="grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
          <div className="max-w-2xl">
            <h2 id="annuaire" className="text-3xl leading-tight font-extrabold tracking-[-0.03em] text-navy sm:text-5xl">
              Trouvez le bon prestataire, domaine par domaine
            </h2>
            <p className="mt-4 text-lg text-slate-700">
              Fournisseurs, sous-traitants et prestataires présentés avec leurs métiers, leurs compétences et leur zone d&apos;intervention.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/entreprises" className="inline-flex items-center gap-2 rounded-xl bg-pine px-5 py-3 font-semibold text-white transition-colors hover:bg-teal-800">
              <Search className="size-4" aria-hidden /> Parcourir l&apos;annuaire
            </Link>
            <Link href="/inscription" className="inline-flex items-center gap-2 rounded-xl px-5 py-3 font-semibold text-navy ring-1 ring-slate-300 transition-colors hover:bg-canvas">
              Référencer mon entreprise
            </Link>
          </div>
        </div>

        {withLogo.length >= 2 && (
          <div className="mt-10">
            <p className="mb-4 text-sm font-semibold text-slate-600">Elles sont dans l&apos;annuaire</p>
            <LogoMarquee companies={withLogo} tone="light" />
          </div>
        )}

        <ul className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {SECTOR_FAMILIES.map((f, i) => {
            const n = counts.get(f.slug) ?? 0;
            return (
              <li key={f.slug} className={i === 0 || i === SECTOR_FAMILIES.length - 1 ? "col-span-2" : ""}>
                <Link
                  href={`/entreprises?domaine=${f.slug}`}
                  className="group relative flex h-full min-h-36 overflow-hidden rounded-3xl ring-1 ring-white/10 transition duration-300 hover:-translate-y-1 hover:shadow-[0_30px_60px_-30px_rgb(20_194_173/0.7)] hover:ring-teal/50 sm:min-h-44"
                >
                  <Image src={familyPhoto(f.slug)} alt="" fill unoptimized sizes="(min-width: 1024px) 33vw, 50vw" className="object-cover transition duration-700 group-hover:scale-110" />
                  <span className="absolute inset-0 bg-gradient-to-t from-navy-900/95 via-navy-900/45 to-navy-900/0" />
                  {n > 0 && (
                    <span className="absolute top-3 right-3 rounded-full bg-navy-900/60 px-2.5 py-1 text-xs font-semibold text-white ring-1 ring-white/20 backdrop-blur">
                      {n} entreprise{n > 1 ? "s" : ""}
                    </span>
                  )}
                  <span className="relative mt-auto w-full p-4 sm:p-5">
                    <span className="block text-base leading-tight font-bold text-white sm:text-lg">{f.label}</span>
                    <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-teal-200 opacity-90 transition group-hover:opacity-100 sm:text-sm">
                      Voir les entreprises <ArrowRight className="size-3.5 transition group-hover:translate-x-1" aria-hidden />
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>

        {rows.length > 0 && (
          <div className="mt-14">
            <div className="flex items-end justify-between gap-4">
              <h3 className="text-xl font-bold text-navy sm:text-2xl">Entreprises à découvrir</h3>
              <Link href="/entreprises" className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-teal-700 hover:underline">
                Tout l&apos;annuaire <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
            <ul className="-mx-4 mt-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4 [&::-webkit-scrollbar]:hidden">
              {rows.slice(0, 8).map((c, i) => {
                const fam = sectorFamilySlug(mainSector(c.sectors));
                return (
                  <li key={c.id} className={`w-72 shrink-0 snap-start sm:w-auto ${i >= 4 ? "hidden lg:block" : ""}`}>
                    <Link
                      href={`/entreprises/${c.slug}`}
                      className="group flex h-full flex-col overflow-hidden rounded-3xl bg-white ring-1 ring-slate-200 transition-shadow hover:shadow-lg"
                    >
                      <span aria-hidden className="relative block h-24 overflow-hidden">
                        <Image src={familyPhoto(fam)} alt="" fill unoptimized sizes="(min-width: 1024px) 25vw, 300px" className="object-cover opacity-80 transition duration-700 group-hover:scale-110 group-hover:opacity-100" />
                        <span className="absolute inset-0 bg-navy-900/0" />
                      </span>
                      <span className="relative flex flex-1 flex-col px-5 pb-5">
                        <span className="-mt-8 mb-3 block w-fit rounded-2xl bg-white p-1 shadow-lg ring-1 ring-white/20">
                          <CompanyLogo name={c.name} path={c.logo_path} size={52} sector={mainSector(c.sectors)} />
                        </span>
                        <span className="flex items-center gap-1.5 font-bold text-navy group-hover:text-teal-700">
                          <span className="line-clamp-1">{c.name}</span>
                          {c.verified && <BadgeCheck className="size-4 shrink-0 text-teal-600" aria-label="Entreprise vérifiée" />}
                        </span>
                        {mainSector(c.sectors) && <span className="mt-1 line-clamp-1 text-sm font-medium text-teal-700">{sectorLabel(mainSector(c.sectors)!, labels)}</span>}
                        {c.tagline && <span className="mt-2 line-clamp-2 text-sm text-slate-600">{c.tagline}</span>}
                        {c.city && (
                          <span className="mt-auto flex items-center gap-1.5 pt-4 text-xs text-slate-600">
                            <MapPin className="size-3.5 text-teal-700" aria-hidden /> {c.city}
                            {c.department_code ? ` (${c.department_code})` : ""}
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <p className="mt-6 flex items-center gap-2 text-sm text-slate-600">
          <BadgeCheck className="size-4 text-teal-700" aria-hidden /> Seules les entreprises ayant choisi d&apos;apparaître dans l&apos;annuaire sont affichées.
        </p>
      </div>
    </section>
  );
}
