import Link from "next/link";
import Image from "next/image";
import { familyPhoto, sectorFamilySlug } from "@/components/opportunities/sector-visual";
import { SECTOR_FAMILIES, mainSector as pickMainSector } from "@/lib/sector-families";
import { companyPhotoUrl } from "@/lib/storage-urls";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { BadgeCheck, Globe, Mail, MapPin, Phone, Award, Lock, Users, CalendarDays } from "lucide-react";
import { Directory } from "@/components/companies/directory";
import { CompanyLogo } from "@/components/companies/company-card";
import { OpportunityCard } from "@/components/opportunities/opportunity-card";
import { FavoriteButton } from "@/components/opportunities/favorite-button";
import { FollowButton } from "@/components/companies/follow-button";
import { MessageCompanyButton } from "@/components/companies/message-company-button";
import { GuestInterest } from "@/components/companies/guest-interest";
import { GuestContactCompany } from "@/components/companies/guest-contact-company";
import { cookies } from "next/headers";
import { OUTREACH_COOKIE, outreachVisitor } from "@/lib/outreach/tracking";
import { guestCanContact } from "@/lib/outreach/guest";
import { companyServiceOffers } from "@/lib/queries/service-offers";
import { availabilityLabel } from "@/lib/service-offers-core";
import { ReportButton } from "@/components/report-button";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { DemoBadge } from "@/components/demo";
import { getCompanyBySlug, searchCompanies } from "@/lib/queries/companies";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { parseCompanyFilters } from "@/lib/search-params";
import { listingIndexing, pageMetadata, siteUrl } from "@/lib/seo";
import { breadcrumbLd, JsonLd } from "@/components/json-ld";
import { logoUrl } from "@/lib/storage-urls";

const MIN_INDEXABLE_COMPANIES = 3;
import { track } from "@/lib/analytics";
import type { Database } from "@/lib/database.types";
import { getSectors, getSectorLabels, showDemoData } from "@/lib/queries/platform";
import { COMPANY_KIND_LABELS, COMPANY_SIZE_LABELS, DEMO_NOTICE, sectorLabel } from "@/lib/constants";

export async function generateMetadata(props: PageProps<"/entreprises/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const sector = (await getSectors()).find((s) => s.slug === slug);
  if (sector) {
    const { total } = await searchCompanies(parseCompanyFilters({ secteur: slug }), 1);
    const listing = listingIndexing(`/entreprises/${slug}`, await props.searchParams);
    return pageMetadata({
      title: `Entreprises — ${sector.label}`,
      description: `Annuaire des fournisseurs et prestataires en ${sector.label.toLowerCase()} référencés sur LinkProB2B.`,
      // Pagination seule : chaque page indexable avec sa propre adresse ; autres filtres : non indexés
      path: listing.path,
      // Même seuil que les pages d'opportunités : pas de page indexée avec une ou deux entreprises
      noindex: total < MIN_INDEXABLE_COMPANIES || listing.filtered,
    });
  }
  const c = await getCompanyBySlug(slug);
  if (!c) return { title: "Entreprise introuvable", robots: { index: false } };
  const profile = (Array.isArray(c.profile) ? c.profile[0] : c.profile) as Database["public"]["Tables"]["company_profiles"]["Row"] | null;
  const mainSector = pickMainSector(profile?.sectors) ? (await getSectorLabels())[pickMainSector(profile?.sectors)!] : null;
  return pageMetadata({
    // Titre descriptif : nom, activité principale et ville (déclarés par l'entreprise)
    title: [c.name, mainSector, c.city ? `à ${c.city}` : null].filter(Boolean).join(" – ").replace(" – à ", " à "),
    description: profile?.tagline ?? profile?.description ?? `${c.name} sur LinkProB2B`,
    path: `/entreprises/${c.slug}`,
    noindex: c.is_demo || !profile?.is_public,
  });
}

export default async function CompanyPage(props: PageProps<"/entreprises/[slug]">) {
  const { slug } = await props.params;
  const sp = await props.searchParams;
  const sector = (await getSectors()).find((s) => s.slug === slug);
  if (sector) {
    return (
      <div className="container-page py-8 sm:py-10">
        <nav aria-label="Fil d'Ariane" className="mb-3 text-sm text-slate-500">
          <Link href="/entreprises" className="hover:underline">
            Annuaire
          </Link>{" "}
          / <span className="text-navy">{sector.label}</span>
        </nav>
        <h1 className="text-2xl font-bold sm:text-3xl">Entreprises — {sector.label}</h1>
        <p className="mt-1 mb-6 text-slate-600">Fournisseurs et prestataires référencés dans ce secteur.</p>
        <Directory filters={parseCompanyFilters({ ...sp, secteur: slug })} rawParams={sp} basePath={`/entreprises/${slug}`} />
      </div>
    );
  }

  const c = await getCompanyBySlug(slug);
  const sectorLabels = await getSectorLabels();
  if (!c || (c.is_demo && !(await showDemoData()))) notFound();
  const profile = (Array.isArray(c.profile) ? c.profile[0] : c.profile) as Database["public"]["Tables"]["company_profiles"]["Row"] | null;
  const session = await getSession();
  const isMember = Boolean(session?.memberships.some((m) => m.company.id === c.id));
  if (!profile?.is_public && !isMember && !session?.isStaff) notFound();
  void track("view_company", { company_id: c.id });

  const supabase = await createClient();
  const myCompany = session?.activeCompany?.company.id;
  // Disponibilités en ligne de l'entreprise (ce qu'elle peut faire en ce moment)
  const available = await companyServiceOffers(c.id).catch(() => []);
  const canMessage = !isMember && Boolean(profile?.is_public) && !c.is_internal && c.status === "ACTIVE";
  // Entreprise arrivée depuis l'e-mail de présentation de CETTE entreprise : fiche complète et message sans compte
  const guest = !session && canMessage && (await guestCanContact(await outreachVisitor((await cookies()).get(OUTREACH_COOKIE)?.value), c.id).catch(() => false));
  const [{ data: opps }, fav, { data: photos }, followRow, { data: followers }, directConv] = await Promise.all([
    supabase
      .from("opportunities")
      .select("id, title, summary, type, origin, status, sector_slug, city, department_code, budget_min, budget_max, budget_visible, response_deadline, published_at, is_demo")
      .eq("company_id", c.id)
      .eq("status", "PUBLISHED")
      .order("published_at", { ascending: false })
      .limit(6),
    session ? supabase.from("favorites").select("id").eq("user_id", session.userId).eq("company_id", c.id).maybeSingle() : null,
    supabase.from("company_photos").select("id, storage_path, caption").eq("company_id", c.id).order("position").order("created_at").limit(8),
    myCompany && myCompany !== c.id
      ? supabase.from("company_follows").select("followed_company_id").eq("follower_company_id", myCompany).eq("followed_company_id", c.id).maybeSingle()
      : null,
    supabase.rpc("company_followers_count", { p_company_id: c.id }),
    // Conversation directe déjà ouverte avec cette entreprise (dans un sens ou dans l'autre)
    canMessage && myCompany
      ? supabase
          .from("conversations")
          .select("id")
          .eq("direct", true)
          .or(`and(buyer_company_id.eq.${myCompany},supplier_company_id.eq.${c.id}),and(buyer_company_id.eq.${c.id},supplier_company_id.eq.${myCompany})`)
          .maybeSingle()
      : null,
  ]);

  return (
    <div className="bg-slate-50/60">
      {profile?.is_public && !c.is_demo && (
        <JsonLd
          data={[
            breadcrumbLd([
              { name: "Annuaire", path: "/entreprises" },
              { name: c.name, path: `/entreprises/${c.slug}` },
            ]),
            {
              // Uniquement les informations publiées par l'entreprise elle-même
              "@context": "https://schema.org",
              "@type": "Organization",
              name: c.name,
              url: `${siteUrl()}/entreprises/${c.slug}`,
              ...(c.logo_path && logoUrl(c.logo_path) ? { logo: new URL(logoUrl(c.logo_path)!, siteUrl()).toString() } : {}),
              ...(profile.tagline || profile.description ? { description: profile.tagline ?? profile.description } : {}),
              ...(c.city || c.postal_code ? { address: { "@type": "PostalAddress", ...(c.city ? { addressLocality: c.city } : {}), ...(c.postal_code ? { postalCode: c.postal_code } : {}), addressCountry: "FR" } } : {}),
              ...(c.website ? { sameAs: [c.website] } : {}),
            },
          ]}
        />
      )}
      <div className="container-page py-6 sm:py-10">
        <nav aria-label="Fil d'Ariane" className="mb-4 text-sm text-slate-500">
          <Link href="/entreprises" className="hover:underline">
            Annuaire
          </Link>{" "}
          / <span className="text-navy">{c.name}</span>
        </nav>
        {c.is_demo && (
          <Notice tone="warning" className="mb-6">
            {DEMO_NOTICE}
          </Notice>
        )}
        {c.status === "SUSPENDED" && (
          <Notice tone="error" className="mb-6">
            Cette entreprise est suspendue.
          </Notice>
        )}
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <article className="min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div aria-hidden className="relative h-40 bg-navy sm:h-52">
              <Image src={familyPhoto(sectorFamilySlug(pickMainSector(profile?.sectors)))} alt="" fill unoptimized priority sizes="(min-width: 1024px) 60vw, 100vw" className="object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-navy/80 via-navy/25 to-transparent" />
              {pickMainSector(profile?.sectors) && (
                <span className="absolute top-4 left-4 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold tracking-wide text-white uppercase ring-1 ring-white/25 backdrop-blur">
                  {SECTOR_FAMILIES.find((f) => f.slug === sectorFamilySlug(pickMainSector(profile?.sectors)!))?.label ?? sectorLabel(pickMainSector(profile?.sectors)!, sectorLabels)}
                </span>
              )}
            </div>
            <div className="p-5 pt-0 sm:p-8 sm:pt-0">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end">
              <div className="-mt-12 w-fit shrink-0 rounded-3xl bg-white p-2 shadow-xl ring-1 ring-slate-200 sm:-mt-14">
                <CompanyLogo name={c.name} path={c.logo_path} size={96} sector={pickMainSector(profile?.sectors)} />
              </div>
              <div className="min-w-0 sm:pt-4">
                <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold sm:text-3xl">
                  {c.name}
                  {c.verified_at && <BadgeCheck className="size-6 text-teal-600" aria-label="Entreprise vérifiée" />}
                </h1>
                <p className="mt-1 text-slate-600">{profile?.tagline}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Badge tone="navy">{COMPANY_KIND_LABELS[c.kind]}</Badge>
                  {c.size && <Badge tone="slate">{COMPANY_SIZE_LABELS[c.size]}</Badge>}
                  {c.verified_at ? <Badge tone="teal">Entreprise vérifiée</Badge> : <Badge tone="outline">Non vérifiée</Badge>}
                  {c.is_demo && <DemoBadge />}
                </div>
                {!isMember && profile?.is_public && (
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    {guest && <GuestInterest companyId={c.id} companyName={c.name} />}
                    {guest && <GuestContactCompany companyId={c.id} companyName={c.name} autoOpen={sp.message === "1"} />}
                    {canMessage && !guest && (
                      <MessageCompanyButton
                        companyId={c.id}
                        companyName={c.name}
                        slug={c.slug}
                        signedIn={Boolean(session)}
                        hasCompany={Boolean(myCompany)}
                        conversationId={directConv?.data?.id ?? null}
                        autoOpen={sp.message === "1"}
                      />
                    )}
                    {/* Appel direct : réservé aux membres ayant une entreprise, si l'entreprise a laissé un numéro */}
                    {session && myCompany && !guest && profile?.contact_phone && (
                      <a
                        href={`tel:${profile.contact_phone.replace(/[^\d+]/g, "")}`}
                        className="inline-flex size-11 items-center justify-center rounded-xl border border-teal-200 bg-white text-teal-700 shadow-sm transition hover:-translate-y-px hover:bg-teal-50"
                        title={`Appeler ${c.name} (${profile.contact_phone})`}
                        aria-label={`Appeler ${c.name}`}
                        data-testid="call-company"
                      >
                        <Phone className="size-5" aria-hidden />
                      </a>
                    )}
                    <FollowButton companyId={c.id} initial={Boolean(followRow?.data)} signedIn={Boolean(session)} followers={Number(followers ?? 0)} />
                  </div>
                )}
                {isMember && Number(followers ?? 0) > 0 && (
                  <p className="mt-3 text-sm text-slate-500">
                    <strong className="text-navy">{Number(followers)}</strong> entreprise{Number(followers) > 1 ? "s suivent" : " suit"} votre entreprise.
                  </p>
                )}
              </div>
            </header>

            {available.length > 0 && (
              <section className="mt-8 rounded-2xl bg-gradient-to-br from-teal-50 to-white p-5 ring-1 ring-teal/30" aria-labelledby="disponible" data-testid="company-available">
                <h2 id="disponible" className="flex items-center gap-2 text-lg font-bold text-navy">
                  <span className="size-2 animate-pulse rounded-full bg-teal" aria-hidden /> Disponible en ce moment
                </h2>
                <ul className="mt-3 space-y-2">
                  {available.map((a) => (
                    <li key={a.id}>
                      <Link href={`/disponibilites/${a.id}`} className="group flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:ring-teal">
                        <span className="font-semibold text-navy group-hover:underline">{a.title}</span>
                        <span className="text-xs text-slate-500">{availabilityLabel(a.available_from, a.available_until)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {profile?.description && (
              <section className="mt-8">
                <h2 className="mb-2 text-lg font-bold">Présentation</h2>
                <p className="leading-7 whitespace-pre-line text-slate-700">{profile.description}</p>
              </section>
            )}
            {photos && photos.length > 0 && (
              <section className="mt-8" aria-labelledby="realisations">
                <h2 id="realisations" className="mb-3 text-lg font-bold">
                  Réalisations et prestations en images
                </h2>
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {photos.map((p, i) => (
                    <li key={p.id} className={`overflow-hidden rounded-xl border border-slate-200 bg-white ${i === 0 && photos.length > 2 ? "col-span-2 row-span-2" : ""}`}>
                      <a href={companyPhotoUrl(p.storage_path)!} target="_blank" rel="noopener" className="group block h-full">
                        {/* eslint-disable-next-line @next/next/no-img-element -- photo servie par /api/photos */}
                        <img
                          src={companyPhotoUrl(p.storage_path)!}
                          alt={p.caption ?? `Réalisation de ${c.name}`}
                          loading="lazy"
                          className="aspect-[4/3] h-full w-full object-cover transition duration-300 group-hover:scale-105"
                        />
                      </a>
                      {p.caption && <p className="px-3 py-2 text-xs text-slate-600">{p.caption}</p>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {profile && profile.sectors.length > 0 && (
              <section className="mt-8">
                <h2 className="mb-2 text-lg font-bold">Secteurs</h2>
                <ul className="flex flex-wrap gap-2">
                  {profile.sectors.map((s) => (
                    <li key={s}>
                      <Link href={`/entreprises/${s}`}>
                        <Badge tone="sky">{sectorLabel(s, sectorLabels)}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {profile && profile.skills.length > 0 && (
              <section className="mt-8">
                <h2 className="mb-2 text-lg font-bold">Compétences et prestations</h2>
                <ul className="flex flex-wrap gap-2">
                  {profile.skills.map((s) => (
                    <li key={s}>
                      <Badge tone="slate">{s}</Badge>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {profile && profile.certifications.length > 0 && (
              <section className="mt-8">
                <h2 className="mb-2 flex items-center gap-2 text-lg font-bold">
                  <Award className="size-5 text-teal-600" aria-hidden /> Certifications déclarées
                </h2>
                <ul className="list-disc space-y-1 pl-6 text-slate-700">
                  {profile.certifications.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-slate-500">Informations déclarées par l&apos;entreprise.</p>
              </section>
            )}
            {profile?.references_text && (
              <section className="mt-8">
                <h2 className="mb-2 text-lg font-bold">Références</h2>
                <p className="leading-7 whitespace-pre-line text-slate-700">{profile.references_text}</p>
                <p className="mt-2 text-xs text-slate-500">Informations déclarées par l&apos;entreprise.</p>
              </section>
            )}

            <section className="mt-10">
              <h2 className="mb-4 text-lg font-bold">Besoins publiés en cours</h2>
              {opps && opps.length > 0 ? (
                <div className="grid gap-4 md:grid-cols-2">
                  {opps.map((o) => (
                    <OpportunityCard key={o.id} o={{ ...o, company_name: c.name, company_verified: Boolean(c.verified_at), company_logo_path: c.logo_path, budget_min: o.budget_visible ? o.budget_min : null, budget_max: o.budget_visible ? o.budget_max : null }} />
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500">Aucun besoin publié actuellement.</p>
              )}
            </section>
            <div className="mt-8 border-t border-slate-100 pt-4 text-right">
              <ReportButton targetType="COMPANY" targetId={c.id} signedIn={Boolean(session)} label="Signaler cette entreprise" />
            </div>
            </div>
          </article>

          <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 text-base font-bold">Coordonnées</h2>
              <ul className="space-y-3 text-sm">
                {(c.city || c.department_code) && (
                  <li className="flex gap-2">
                    <MapPin className="size-4 shrink-0 text-teal-700" aria-hidden />
                    {c.city} {c.postal_code} {c.department_code && `(${c.department_code})`}
                  </li>
                )}
                {profile?.intervention_zone && (
                  <li className="flex gap-2">
                    <Users className="size-4 shrink-0 text-teal-700" aria-hidden />
                    Intervient : {profile.intervention_zone}
                    {profile.intervention_radius_km ? ` (${profile.intervention_radius_km} km)` : ""}
                  </li>
                )}
                {profile?.founded_year && (
                  <li className="flex gap-2">
                    <CalendarDays className="size-4 shrink-0 text-teal-700" aria-hidden /> Créée en {profile.founded_year}
                  </li>
                )}
                {c.website && (
                  <li className="flex gap-2">
                    <Globe className="size-4 shrink-0 text-teal-700" aria-hidden />
                    <a href={c.website} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-teal-700 underline">
                      {c.website.replace(/^https?:\/\//, "")}
                    </a>
                  </li>
                )}
                {session || guest ? (
                  <>
                    {profile?.contact_email && (
                      <li className="flex gap-2">
                        <Mail className="size-4 shrink-0 text-teal-700" aria-hidden />
                        <a href={`mailto:${profile.contact_email}`} className="break-all text-teal-700 underline">
                          {profile.contact_email}
                        </a>
                      </li>
                    )}
                    {profile?.contact_phone && (
                      <li className="flex gap-2">
                        <Phone className="size-4 shrink-0 text-teal-700" aria-hidden /> {profile.contact_phone}
                      </li>
                    )}
                  </>
                ) : (
                  <li className="flex gap-2 text-slate-500">
                    <Lock className="size-4 shrink-0" aria-hidden />
                    <span>
                      Coordonnées réservées aux membres.{" "}
                      <Link href={`/inscription?suite=/entreprises/${c.slug}`} className="font-semibold text-teal-700 underline">
                        Créer un compte gratuit
                      </Link>{" "}
                      ou{" "}
                      <Link href={`/connexion?suite=/entreprises/${c.slug}`} className="font-semibold text-teal-700 underline">
                        se connecter
                      </Link>
                    </span>
                  </li>
                )}
              </ul>
            </div>
            {!session && !guest && (
              <div className="rounded-2xl border border-teal/40 bg-teal-50 p-4" data-testid="company-signup-cta">
                <p className="text-sm font-bold text-slate-900">Votre entreprise aussi peut être trouvée ici</p>
                <p className="mt-1 text-sm text-slate-600">
                  Inscription gratuite : fiche entreprise visible, coordonnées des membres et appels d&apos;offres de votre métier.
                </p>
                <Link href={`/inscription?suite=/entreprises/${c.slug}`} className="mt-3 block rounded-xl bg-teal-700 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-teal-800">
                  Créer mon compte gratuit
                </Link>
              </div>
            )}
            {!isMember && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <FavoriteButton target="company" id={c.id} initial={Boolean(fav?.data)} signedIn={Boolean(session)} />
                {canMessage && (
                  <p className="mt-3 text-xs text-slate-500">
                    Écrivez-lui directement avec « Envoyer un message » : l&apos;échange se poursuit dans votre messagerie.
                  </p>
                )}
              </div>
            )}
            {isMember && (
              <Link href="/dashboard/entreprise" className="block rounded-2xl border border-teal bg-teal-50 p-4 text-sm font-semibold text-teal-700">
                C&apos;est votre entreprise — modifier le profil →
              </Link>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
