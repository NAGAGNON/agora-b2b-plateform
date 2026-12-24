import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Award, CalendarDays, Camera, Check, Clock, Globe, Lock, Mail, MapPin, Phone, ShieldCheck, Users } from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { PhotoGallery, type GalleryPhoto } from "@/components/companies/photo-gallery";
import { SafeImage } from "@/components/ui/safe-image";
import { SectionTabs } from "@/components/companies/section-tabs";
import { DemoBadge } from "@/components/demo";
import { openingText } from "@/components/opportunities/offer-facts";
import { sectorPhoto } from "@/components/opportunities/sector-visual";
import { COMPANY_KIND_LABELS, COMPANY_SIZE_LABELS, sectorLabel, type CompanyKind, type CompanySize } from "@/lib/constants";
import { cleanItems, cleanTagline, cleanText, companyFacts, peopleLabel, placeLabel, withoutContacts, type CompanyFact } from "@/lib/company-display";
import { mainSector } from "@/lib/sector-families";
import { availabilityLabel } from "@/lib/service-offers-core";

export type ProfileCompany = {
  id: string;
  slug: string;
  name: string;
  kind: CompanyKind;
  size: CompanySize | null;
  siren: string | null;
  city: string | null;
  postalCode: string | null;
  department: { code: string; name: string } | null;
  region: string | null;
  website: string | null;
  logoPath: string | null;
  verified: boolean;
  isDemo: boolean;
  tagline: string | null;
  description: string | null;
  sectors: string[];
  skills: string[];
  certifications: string[];
  references: string | null;
  zone: string | null;
  zoneKm: number | null;
  foundedYear: number | null;
  employees: string | null;
  email: string | null;
  phone: string | null;
};

const FACT_ICONS: Record<CompanyFact["kind"], typeof Clock> = { years: Clock, people: Users, photos: Camera, certifications: Award };
/** Prestations montrées d'emblée ; la suite s'ouvre d'un clic. */
const SKILLS_SHOWN = 8;

const Section = ({ id, title, children, note }: { id: string; title: string; children: ReactNode; note?: string }) => (
  <section id={id} aria-labelledby={`${id}-titre`} className="reveal scroll-mt-36 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
    <h2 id={`${id}-titre`} className="text-xl font-bold text-navy">
      {title}
    </h2>
    <div className="mt-4">{children}</div>
    {note && <p className="mt-4 text-xs text-slate-500">{note}</p>}
  </section>
);

function Skill({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-center gap-3 rounded-2xl p-3.5 ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-md hover:ring-teal/40">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700">
        <Check className="size-4" aria-hidden />
      </span>
      <span className="text-sm leading-snug font-semibold text-navy">{children}</span>
    </li>
  );
}

/**
 * Fiche d'une entreprise : bandeau photo, chiffres clés, présentation, prestations, réalisations, informations.
 * Uniquement ce que l'entreprise a déclaré ; une partie vide n'est pas affichée. Aucune lecture en base ici.
 */
export function CompanyProfile({
  c,
  photos,
  available,
  labels,
  showContact,
  actions,
  afterHero,
  interest,
  owner,
  needs,
  similar,
  footer,
}: {
  c: ProfileCompany;
  photos: GalleryPhoto[];
  available: { id: string; title: string; available_from: string | null; available_until: string | null }[];
  labels: Record<string, string>;
  /** Coordonnées visibles : membres et visiteurs venus de l'e-mail de présentation. */
  showContact: boolean;
  actions?: ReactNode;
  afterHero?: ReactNode;
  interest?: ReactNode;
  owner?: ReactNode;
  needs?: ReactNode;
  similar?: ReactNode;
  footer?: ReactNode;
}) {
  const main = mainSector(c.sectors);
  const skills = cleanItems(c.skills);
  const certifications = cleanItems(c.certifications);
  const description = showContact ? cleanText(c.description) : withoutContacts(cleanText(c.description));
  const text = description ? openingText(description, 420) : null;
  const facts = companyFacts({ foundedYear: c.foundedYear, employees: c.employees, photos: photos.length, certifications: certifications.length });
  const place = placeLabel(c.city, c.department?.code);
  const people = peopleLabel(c.employees);
  const tagline = (showContact ? cleanTagline(c.tagline) : withoutContacts(cleanTagline(c.tagline))) || (skills.length ? skills.slice(0, 2).join(", ") : main ? sectorLabel(main, labels) : "");
  const hero = [
    place ? { icon: MapPin, text: place } : null,
    c.foundedYear ? { icon: CalendarDays, text: `Depuis ${c.foundedYear}` } : null,
    people ? { icon: Users, text: people === "1" ? "1 personne" : `${people} personnes` } : c.size ? { icon: Users, text: COMPANY_SIZE_LABELS[c.size].replace(/\s*\(.*\)$/, "") } : null,
    certifications[0] && certifications[0].length <= 32 ? { icon: Award, text: certifications[0] } : null,
  ].filter((x) => x !== null);
  const hasServices = skills.length > 0 || c.sectors.length > 0;
  const tabs = [
    ...(text ? [{ id: "presentation", label: "Présentation" }] : []),
    ...(hasServices ? [{ id: "prestations", label: "Prestations" }] : []),
    ...(photos.length ? [{ id: "realisations", label: `Réalisations (${photos.length})` }] : []),
    { id: "informations", label: "Informations" },
  ];
  const signup = `/inscription?suite=${encodeURIComponent(`/entreprises/${c.slug}`)}`;

  return (
    <>
      <header className="relative isolate overflow-hidden rounded-[2rem] bg-navy text-white shadow-xl">
        {photos[0] ? (
          <SafeImage src={photos[0].url} fallbackSrc={photos[0].small} alt="" fetchPriority="high" className="absolute inset-0 -z-10 size-full object-cover" />
        ) : (
          <Image src={sectorPhoto(main)} alt="" fill unoptimized priority sizes="(min-width: 1280px) 1200px, 100vw" className="-z-10 object-cover" />
        )}
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-navy-900/95 via-navy-900/75 to-navy-900/45 sm:bg-gradient-to-r sm:from-navy-900/95 sm:from-25% sm:via-navy-900/85 sm:via-55% sm:to-navy-900/15" />
        <div className="p-5 pt-16 sm:p-10 sm:pt-20">
          <div className="w-fit animate-rise rounded-3xl bg-white p-2 shadow-xl">
            <CompanyLogo name={c.name} path={c.logoPath} size={88} sector={main} />
          </div>
          <h1 className="mt-5 flex animate-rise flex-wrap items-center gap-x-3 gap-y-2 text-3xl font-extrabold text-white [animation-delay:80ms] sm:text-5xl">
            {c.name}
            {c.verified && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-teal px-3 py-1 text-xs font-bold tracking-normal text-navy">
                <ShieldCheck className="size-4" aria-hidden /> Vérifiée
              </span>
            )}
            {c.isDemo && <DemoBadge />}
          </h1>
          {tagline && <p className="mt-3 line-clamp-3 max-w-2xl animate-rise text-base text-white/85 [animation-delay:140ms] sm:text-xl">{tagline}</p>}
          {hero.length > 0 && (
            <ul className="mt-5 flex animate-rise flex-wrap gap-x-6 gap-y-2 text-sm font-semibold [animation-delay:200ms]">
              {hero.map((h) => (
                <li key={h.text} className="flex items-center gap-2">
                  <h.icon className="size-4 shrink-0 text-teal-200" aria-hidden /> {h.text}
                </li>
              ))}
            </ul>
          )}
          {actions && <div className="mt-7 flex animate-rise flex-col gap-3 [animation-delay:260ms] sm:flex-row sm:flex-wrap sm:items-center">{actions}</div>}
        </div>
      </header>

      {afterHero && <div className="mt-6">{afterHero}</div>}
      <SectionTabs items={tabs} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_21rem]">
        <div className="min-w-0 space-y-6">
          {owner}
          {facts.length > 1 && (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] sm:gap-4" aria-label="L'entreprise en chiffres">
              {facts.map((f) => {
                const Icon = FACT_ICONS[f.kind];
                return (
                  <li key={f.kind} className="reveal rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                    <Icon className="size-5 text-teal-700" aria-hidden />
                    <p className="mt-3 text-2xl font-extrabold text-navy">{f.value}</p>
                    <p className="text-sm text-slate-600">{f.label}</p>
                  </li>
                );
              })}
            </ul>
          )}
          {available.length > 0 && (
            <section className="reveal rounded-3xl bg-gradient-to-br from-teal-50 to-white p-6 ring-1 ring-teal/30 sm:p-8" aria-labelledby="disponible" data-testid="company-available">
              <h2 id="disponible" className="flex items-center gap-2.5 text-xl font-bold text-navy">
                <span className="size-2.5 animate-pulse rounded-full bg-teal" aria-hidden /> Disponible en ce moment
              </h2>
              <ul className="mt-4 space-y-2">
                {available.map((a) => (
                  <li key={a.id}>
                    <Link href={`/disponibilites/${a.id}`} className="group flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-2xl bg-white px-4 py-3 ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:ring-teal">
                      <span className="font-semibold text-navy group-hover:underline">{a.title}</span>
                      <span className="text-xs text-slate-600">{availabilityLabel(a.available_from, a.available_until)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {text && (
            <Section id="presentation" title="L'entreprise en quelques mots">
              {text.cut ? (
                <details className="group/desc">
                  <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                    <span className="block text-base leading-7 whitespace-pre-line text-slate-700 group-open/desc:hidden">{text.shown}</span>
                    <span className="mt-3 inline-block text-sm font-bold text-teal-700 group-open/desc:hidden">Lire toute la présentation</span>
                    <span className="hidden text-sm font-bold text-teal-700 group-open/desc:inline-block">Réduire</span>
                  </summary>
                  <p className="mt-3 text-base leading-7 whitespace-pre-line text-slate-700">{description}</p>
                </details>
              ) : (
                <p className="text-base leading-7 whitespace-pre-line text-slate-700">{description}</p>
              )}
            </Section>
          )}
          {hasServices && (
            <Section id="prestations" title="Ce qu'elle peut faire pour vous">
              {skills.length > 0 && (
                <>
                  <ul className="grid gap-3 sm:grid-cols-2" aria-label="Prestations">
                    {skills.slice(0, SKILLS_SHOWN).map((s) => (
                      <Skill key={s}>{s}</Skill>
                    ))}
                  </ul>
                  {skills.length > SKILLS_SHOWN && (
                    <details className="group/more mt-3">
                      <summary className="cursor-pointer list-none text-sm font-bold text-teal-700 group-open/more:mb-3 [&::-webkit-details-marker]:hidden">
                        <span className="group-open/more:hidden">Voir {skills.length - SKILLS_SHOWN === 1 ? "la prestation suivante" : `les ${skills.length - SKILLS_SHOWN} autres prestations`}</span>
                        <span className="hidden group-open/more:inline">Réduire</span>
                      </summary>
                      <ul className="grid gap-3 sm:grid-cols-2">
                        {skills.slice(SKILLS_SHOWN).map((s) => (
                          <Skill key={s}>{s}</Skill>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              )}
              {c.sectors.length > 0 && (
                <ul className={`flex flex-wrap gap-2 ${skills.length ? "mt-5" : ""}`} aria-label="Secteurs">
                  {c.sectors.map((s) => (
                    <li key={s}>
                      <Link href={`/entreprises/${s}`} className="inline-block rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-teal-50 hover:text-teal-800">
                        {sectorLabel(s, labels)}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}
          {photos.length > 0 && (
            <Section id="realisations" title="Réalisations">
              <PhotoGallery photos={photos} name={c.name} />
            </Section>
          )}
          {certifications.length > 0 && (
            <Section id="certifications" title="Certifications" note="Informations déclarées par l'entreprise.">
              <ul className="flex flex-wrap gap-2.5">
                {certifications.map((s) => (
                  <li key={s} className="flex items-center gap-2 rounded-2xl bg-teal-50 px-4 py-2.5 text-sm font-semibold text-teal-900 ring-1 ring-teal/25">
                    <Award className="size-4 shrink-0 text-teal-700" aria-hidden /> {s}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {c.references?.trim() && (
            <Section id="references" title="Références" note="Informations déclarées par l'entreprise.">
              <p className="text-base leading-7 whitespace-pre-line text-slate-700">{showContact ? cleanText(c.references) : withoutContacts(cleanText(c.references))}</p>
            </Section>
          )}
          {needs}
        </div>

        <aside className="space-y-6 lg:sticky lg:top-36 lg:self-start">
          {interest}
          <section id="informations" aria-labelledby="informations-titre" className="scroll-mt-36 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
            <h2 id="informations-titre" className="text-lg font-bold text-navy">
              Informations
            </h2>
            <ul className="mt-3 divide-y divide-slate-100 text-sm [&>li]:flex [&>li]:gap-3 [&>li]:py-3.5 [&_b]:block [&_b]:text-navy [&_small]:block [&_small]:text-xs [&_small]:text-slate-600 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-teal-700">
              <li>
                <ShieldCheck aria-hidden />
                <span>
                  <b>{c.verified ? "Entreprise vérifiée" : "Entreprise non vérifiée"}</b>
                  <small>{c.siren ? `SIREN ${c.siren.replace(/(\d{3})(?=\d)/g, "$1 ")}` : COMPANY_KIND_LABELS[c.kind]}</small>
                </span>
              </li>
              {(place || c.region) && (
                <li>
                  <MapPin aria-hidden />
                  <span>
                    <b>{[placeLabel(c.city), c.postalCode].filter(Boolean).join(", ") || c.department?.name || c.region}</b>
                    <small>{[c.department?.name, c.region].filter((x, i, l) => x && l.indexOf(x) === i).join(", ")}</small>
                  </span>
                </li>
              )}
              {c.zone && (
                <li>
                  <Users aria-hidden />
                  <span>
                    <b>Zone d&apos;intervention</b>
                    <small>
                      {c.zone}
                      {c.zoneKm ? ` (${c.zoneKm} km)` : ""}
                    </small>
                  </span>
                </li>
              )}
              {c.website && (
                <li>
                  <Globe aria-hidden />
                  <a href={c.website} target="_blank" rel="noopener noreferrer nofollow" className="font-bold break-all text-teal-700 hover:underline">
                    {c.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                  </a>
                </li>
              )}
              {showContact ? (
                <>
                  {c.email && (
                    <li>
                      <Mail aria-hidden />
                      <a href={`mailto:${c.email}`} className="font-bold break-all text-teal-700 hover:underline">
                        {c.email}
                      </a>
                    </li>
                  )}
                  {c.phone && (
                    <li>
                      <Phone aria-hidden />
                      <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="font-bold text-teal-700 hover:underline">
                        {c.phone}
                      </a>
                    </li>
                  )}
                </>
              ) : (
                <li>
                  <Lock aria-hidden />
                  <span>
                    <b>E-mail et téléphone</b>
                    <small>
                      Coordonnées réservées aux membres.{" "}
                      <Link href={signup} className="font-semibold text-teal-700 underline">
                        Créer un compte gratuit
                      </Link>{" "}
                      ou{" "}
                      <Link href={`/connexion?suite=/entreprises/${c.slug}`} className="font-semibold text-teal-700 underline">
                        se connecter
                      </Link>
                    </small>
                  </span>
                </li>
              )}
            </ul>
          </section>
          {footer}
        </aside>
      </div>
      {similar}
    </>
  );
}

/** Bas de fiche : deux ou trois entreprises du même métier, et l'invitation à créer la sienne pour un visiteur. */
export function SimilarCompanies({ rows, labels, invite }: { rows: { id: string; slug: string; name: string; city: string | null; department_code: string | null; logo_path: string | null; sectors: string[]; skills: string[] }[]; labels: Record<string, string>; invite: boolean }) {
  if (!rows.length && !invite) return null;
  return (
    <section aria-labelledby="similaires" className="mt-12">
      <h2 id="similaires" className="text-xl font-bold text-navy">
        {rows.length ? "Entreprises du même métier" : "Rejoignez l'annuaire"}
      </h2>
      <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rows.slice(0, invite ? 2 : 3).map((r) => {
          const what = cleanItems(r.skills)[0] ?? (mainSector(r.sectors) ? sectorLabel(mainSector(r.sectors)!, labels) : "");
          return (
            <li key={r.id}>
              <Link href={`/entreprises/${r.slug}`} className="group flex h-full items-center gap-4 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-lg hover:ring-teal/40">
                <CompanyLogo name={r.name} path={r.logo_path} size={56} sector={mainSector(r.sectors)} />
                <span className="min-w-0">
                  <span className="block truncate font-bold text-navy group-hover:text-teal-800">{r.name}</span>
                  <span className="line-clamp-2 text-sm text-slate-600">{[what, placeLabel(r.city, r.department_code)].filter(Boolean).join(" · ")}</span>
                </span>
              </Link>
            </li>
          );
        })}
        {invite && (
          <li>
            <Link href="/inscription" className="group flex h-full flex-col justify-center rounded-3xl bg-teal-50 p-5 ring-1 ring-teal/30 transition hover:-translate-y-0.5 hover:shadow-lg" data-testid="company-signup-cta">
              <span className="font-bold text-navy">Votre entreprise ici ?</span>
              <span className="mt-1 text-sm text-slate-600">Fiche visible par les acheteurs et appels d&apos;offres de votre métier.</span>
              <span className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-teal-700">
                Créer ma fiche gratuite <ArrowRight className="size-4 transition group-hover:translate-x-0.5" aria-hidden />
              </span>
            </Link>
          </li>
        )}
      </ul>
    </section>
  );
}

/** Visible par l'entreprise seulement : où en est sa fiche et ce qu'il est le plus utile d'ajouter. */
export function OwnerProgress({ percent, missing, followers }: { percent: number; missing: string[]; followers: number }) {
  return (
    <section aria-label="Votre fiche" className="rounded-3xl bg-teal-50 p-6 ring-1 ring-teal/40" data-testid="owner-progress">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
        <div className="min-w-0 flex-1">
          <h2 className="font-bold text-navy">{percent < 100 ? `Votre fiche est remplie à ${percent} %` : "Votre fiche est complète"}</h2>
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-teal/20" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Remplissage de la fiche">
            <div className="h-full rounded-full bg-teal-700" style={{ width: `${percent}%` }} />
          </div>
          {missing.length > 0 && <p className="mt-2.5 text-sm text-slate-700">À ajouter en premier : {missing.slice(0, 2).join(" et ")}.</p>}
        </div>
        <Link href="/dashboard/entreprise" className="inline-flex h-11 shrink-0 items-center justify-center rounded-xl bg-teal-700 px-5 text-sm font-bold text-white transition hover:bg-teal-800">
          {percent < 100 ? "Compléter ma fiche" : "Modifier ma fiche"}
        </Link>
      </div>
      <p className="mt-3 text-xs text-slate-600">
        Encadré visible par votre entreprise seulement.
        {followers > 0 && ` ${followers} entreprise${followers > 1 ? "s suivent" : " suit"} votre entreprise.`}
      </p>
    </section>
  );
}
