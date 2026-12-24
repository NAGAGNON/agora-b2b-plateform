import Link from "next/link";
import { Building, Factory, Search, Wrench, X } from "lucide-react";
import { CompanyCard } from "@/components/companies/company-card";
import { MobileFilters } from "@/components/opportunities/mobile-filters";
import { SearchActions } from "@/components/opportunities/save-search";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { ButtonLink } from "@/components/ui/button";
import { SafeImage } from "@/components/ui/safe-image";
import { ActiveFilters, Chip, ChipGroup, FilterInput, FilterSection, FilterSelect, SubLabel, withoutParam } from "@/components/ui/filters";
import { directoryFamilyCounts, searchCompanies } from "@/lib/queries/companies";
import { familyPhoto } from "@/components/opportunities/sector-visual";
import { groupSectors, SECTOR_FAMILIES } from "@/lib/sector-families";
import { getDepartments, getSectors } from "@/lib/queries/platform";
import { getSession } from "@/lib/auth";
import { COMPANY_KIND_LABELS, COMPANY_SIZE_LABELS, PAGE_SIZE, sectorLabel, type SectorOption, type CompanyKind, type CompanySize } from "@/lib/constants";
import type { CompanyFilters, CompanyShow, RawSearchParams } from "@/lib/search-params";

/** « PME (10 à 249 salariés) » devient « PME » dans les pastilles. */
const short = (l: string) => l.replace(/\s*\(.*\)$/, "");

function Fields({ f, departments, sectors, p }: { f: CompanyFilters; departments: { code: string; name: string }[]; sectors: SectorOption[]; p: string }) {
  return (
    <div>
      {f.family && !f.sector && <input type="hidden" name="domaine" value={f.family} />}
      <FilterSection title="Recherche" icon={<Search className="size-4" />} active={Boolean(f.q)}>
        <label htmlFor={`${p}-q`} className="sr-only">
          Nom ou activité
        </label>
        <FilterInput id={`${p}-q`} name="q" defaultValue={f.q} placeholder="ex. usinage, Brest…" icon={<Search />} />
      </FilterSection>
      <FilterSection title="Secteur et lieu" icon={<Factory className="size-4" />} active={Boolean(f.sector || f.department)}>
        <div>
          <SubLabel htmlFor={`${p}-secteur`}>Secteur</SubLabel>
          <FilterSelect id={`${p}-secteur`} name="secteur" defaultValue={f.sector ?? ""}>
            <option value="">Tous les secteurs</option>
            {groupSectors(sectors).map(({ family, sectors }) => (
              <optgroup key={family.slug} label={family.label}>
                {sectors.map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </FilterSelect>
        </div>
        <div>
          <SubLabel htmlFor={`${p}-dep`}>Département</SubLabel>
          <FilterSelect id={`${p}-dep`} name="departement" defaultValue={f.department ?? ""}>
            <option value="">Toute la France</option>
            {departments.map((d) => (
              <option key={d.code} value={d.code}>
                {d.name} ({d.code})
              </option>
            ))}
          </FilterSelect>
        </div>
      </FilterSection>
      <FilterSection title="Profil de l'entreprise" icon={<Building className="size-4" />} active={Boolean(f.kind || f.size)}>
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-500">Type d&apos;entreprise</p>
          <ChipGroup label="Type d'entreprise">
            <Chip name="type" value="" checked={!f.kind}>
              Tous
            </Chip>
            {(Object.keys(COMPANY_KIND_LABELS) as CompanyKind[]).map((k) => (
              <Chip key={k} name="type" value={k} checked={f.kind === k}>
                {COMPANY_KIND_LABELS[k]}
              </Chip>
            ))}
          </ChipGroup>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-500">Taille</p>
          <ChipGroup label="Taille">
            <Chip name="taille" value="" checked={!f.size}>
              Toutes
            </Chip>
            {(Object.keys(COMPANY_SIZE_LABELS) as CompanySize[]).map((k) => (
              <Chip key={k} name="taille" value={k} checked={f.size === k}>
                {short(COMPANY_SIZE_LABELS[k])}
              </Chip>
            ))}
          </ChipGroup>
        </div>
      </FilterSection>
      <FilterSection title="Compétences" icon={<Wrench className="size-4" />} active={f.skills.length > 0}>
        <label htmlFor={`${p}-comp`} className="sr-only">
          Compétences
        </label>
        <FilterInput id={`${p}-comp`} name="competences" defaultValue={f.skills.join(", ")} placeholder="ex. soudure, hydraulique" icon={<Wrench />} />
      </FilterSection>
    </div>
  );
}

type Href = (changes: Record<string, string | undefined>) => string;

/** Tuiles « Explorer par domaine » : photo du métier et nombre réel d'entreprises inscrites. */
function FamilyTiles({ active, counts, href }: { active?: string; counts: Map<string, number>; href: Href }) {
  return (
    <nav aria-label="Explorer par domaine">
      <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-6">
        {SECTOR_FAMILIES.map((f) => {
          const n = counts.get(f.slug) ?? 0;
          const on = active === f.slug;
          return (
            <li key={f.slug} className="w-40 shrink-0 snap-start sm:w-auto">
              <Link
                href={href({ domaine: on ? undefined : f.slug, secteur: undefined })}
                aria-current={on ? "true" : undefined}
                className={`group relative flex h-32 overflow-hidden rounded-3xl bg-navy shadow-lg ring-2 transition duration-300 hover:-translate-y-1 hover:shadow-xl ${on ? "ring-teal" : "ring-transparent"}`}
              >
                <SafeImage src={familyPhoto(f.slug)} alt="" decoding="async" className="absolute inset-0 size-full object-cover transition duration-700 group-hover:scale-110" />
                <span className={`absolute inset-0 bg-gradient-to-t transition ${on ? "from-teal-900/95 via-navy/60 to-navy/10" : "from-navy-900/95 via-navy-900/45 to-navy/5"}`} />
                <span className="relative mt-auto p-3.5 text-white">
                  <span className="block text-sm leading-tight font-bold">{f.label}</span>
                  {n > 0 && (
                    <span className="mt-0.5 block text-xs text-white/85">
                      {n} entreprise{n > 1 ? "s" : ""}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {active && (
        <Link href={href({ domaine: undefined, secteur: undefined })} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-teal-700 hover:underline">
          <X className="size-4" aria-hidden /> Tous les domaines
        </Link>
      )}
    </nav>
  );
}

const SHOW: { value: CompanyShow | undefined; label: string }[] = [
  { value: undefined, label: "Toutes" },
  { value: "realisations", label: "Avec réalisations" },
  { value: "certifiees", label: "Certifiées" },
  { value: "disponibles", label: "Disponibles maintenant" },
];

/**
 * Annuaire : domaines en photo, filtres rapides, tous les filtres dans un tiroir, puis les fiches en grandes cartes.
 * `overlap` : les photos des domaines débordent sur le bandeau de la page. `preview` : première page montrée sans compte.
 */
export async function Directory({ filters, rawParams, basePath, overlap = false, preview = false }: { filters: CompanyFilters; rawParams: RawSearchParams; basePath: string; overlap?: boolean; preview?: boolean }) {
  const [{ rows, total, error }, departments, sectors, session, counts] = await Promise.all([
    searchCompanies(filters),
    getDepartments(),
    getSectors(),
    getSession(),
    directoryFamilyCounts(),
  ]);
  const activeFamily = !filters.sector ? SECTOR_FAMILIES.find((f) => f.slug === filters.family) : undefined;
  const pageCount = Math.ceil(total / PAGE_SIZE);
  const count = [filters.sector ?? activeFamily?.slug, typeof rawParams.departement === "string" ? filters.department : undefined, filters.kind, filters.size].filter(Boolean).length + (filters.skills.length ? 1 : 0);
  const query = new URLSearchParams(Object.entries(rawParams).flatMap(([k, v]) => (typeof v === "string" && k !== "page" ? [[k, v]] : [])));
  const has = (k: string) => typeof rawParams[k] === "string" && rawParams[k] !== "";
  const off = (k: string) => withoutParam(basePath, rawParams, k);
  const labels = Object.fromEntries(sectors.map((s) => [s.slug, s.label]));
  const href: Href = (changes) => {
    const q = new URLSearchParams(query);
    for (const [k, v] of Object.entries(changes)) if (v) q.set(k, v); else q.delete(k);
    return q.size ? `${basePath}?${q}` : basePath;
  };
  const narrowed = count > 0 || Boolean(filters.q || filters.city || filters.show);
  const active = [
    ...(has("q") && filters.q ? [{ key: "q", label: `« ${filters.q} »`, href: off("q") }] : []),
    ...(activeFamily ? [{ key: "domaine", label: activeFamily.label, href: off("domaine") }] : []),
    ...(has("secteur") && filters.sector ? [{ key: "secteur", label: sectorLabel(filters.sector, labels), href: off("secteur") }] : []),
    ...(has("ou") ? [{ key: "ou", label: String(rawParams.ou), href: off("ou") }] : []),
    ...(filters.department && has("departement") ? [{ key: "departement", label: `${departments.find((d) => d.code === filters.department)?.name ?? "Département"} (${filters.department})`, href: off("departement") }] : []),
    ...(filters.kind ? [{ key: "type", label: COMPANY_KIND_LABELS[filters.kind], href: off("type") }] : []),
    ...(filters.size ? [{ key: "taille", label: short(COMPANY_SIZE_LABELS[filters.size]), href: off("taille") }] : []),
    ...(filters.skills.length ? [{ key: "competences", label: filters.skills.join(", "), href: off("competences") }] : []),
  ];
  return (
    <>
      <div className={overlap ? "relative -mt-24 sm:-mt-24" : ""}>
        <FamilyTiles active={activeFamily?.slug} counts={counts} href={href} />
      </div>
      <div className="mt-10 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-navy">{activeFamily ? activeFamily.label : narrowed ? "Résultats" : "Entreprises à découvrir"}</h2>
          <p className="mt-1 text-sm text-slate-600" aria-live="polite">
            <strong className="text-navy">{total}</strong> entreprise{total > 1 ? "s" : ""}
            {narrowed ? "" : " dans l'annuaire"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <nav aria-label="Filtres rapides" className="flex flex-wrap gap-2">
            {SHOW.map((o) => {
              const on = filters.show === o.value;
              return (
                <Link
                  key={o.label}
                  href={href({ voir: o.value })}
                  aria-current={on ? "true" : undefined}
                  className={`inline-flex h-10 items-center rounded-full px-4 text-sm font-semibold transition ${on ? "bg-navy text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:ring-teal/50"}`}
                >
                  {o.label}
                </Link>
              );
            })}
          </nav>
          <MobileFilters count={count} action={basePath} title="Filtrer les entreprises" always>
            {has("ou") && <input type="hidden" name="ou" value={String(rawParams.ou)} />}
            {filters.show && <input type="hidden" name="voir" value={filters.show} />}
            <Fields f={filters} departments={departments} sectors={sectors} p="m" />
          </MobileFilters>
        </div>
      </div>
      {(active.length > 0 || session) && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          {active.length > 0 ? <ActiveFilters items={active} resetHref={basePath} /> : <span />}
          {session && <SearchActions query={query.toString()} signedIn alertHref="/dashboard/alertes" scope="COMPANIES" />}
        </div>
      )}
      <div className="mt-6">
        {error ? (
          <ErrorState description="La recherche n'a pas pu aboutir." />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Building className="size-6" aria-hidden />}
            title="Aucune entreprise ne correspond"
            description="L'annuaire s'enrichit au fil des inscriptions. Vous ne trouvez pas de prestataire ? Publiez votre besoin : les fournisseurs concernés seront alertés."
            action={<ButtonLink href="/publier">Publier un besoin</ButtonLink>}
          />
        ) : (
          <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3" data-testid="directory-companies">
            {rows.map((c, i) => (
              <li key={c.id}>
                <CompanyCard c={c} eager={i < 3} />
              </li>
            ))}
          </ul>
        )}
        {preview && total > rows.length ? (
          <div className="mt-8 rounded-[2rem] bg-white p-6 text-center shadow-sm ring-1 ring-slate-200 sm:p-10" data-testid="directory-signup">
            <h2 className="text-xl font-bold text-navy">Voir les {total} entreprises de l&apos;annuaire</h2>
            <p className="mx-auto mt-2 max-w-xl text-slate-600">Recherche par métier et par ville, coordonnées et messagerie : tout s&apos;ouvre avec un compte gratuit.</p>
            <ButtonLink href="/inscription?suite=%2Fentreprises" className="mt-5">
              Créer mon compte gratuit
            </ButtonLink>
            <p className="mt-3 text-sm text-slate-600">
              Déjà inscrit ?{" "}
              <Link href="/connexion?suite=%2Fentreprises" className="font-semibold text-teal-700 underline">
                Se connecter
              </Link>
            </p>
          </div>
        ) : (
          <Pagination page={filters.page} pageCount={pageCount} basePath={basePath} params={rawParams} />
        )}
      </div>
    </>
  );
}
