import { fitTitle } from "@/lib/awards-pages";
import { prettyCity } from "@/lib/outreach/names";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Phone } from "lucide-react";
import { CompanyProfile, OwnerProgress, SimilarCompanies } from "@/components/companies/company-profile";
import { Directory } from "@/components/companies/directory";
import { FollowButton } from "@/components/companies/follow-button";
import { GuestContactCompany } from "@/components/companies/guest-contact-company";
import { GuestInterest } from "@/components/companies/guest-interest";
import { InterestCard, IntroductionButton } from "@/components/companies/interest-card";
import { MessageCompanyButton } from "@/components/companies/message-company-button";
import { breadcrumbLd, JsonLd } from "@/components/json-ld";
import { OpportunityCard } from "@/components/opportunities/opportunity-card";
import { ReportButton } from "@/components/report-button";
import { Notice } from "@/components/ui/notice";
import { track } from "@/lib/analytics";
import { getSession } from "@/lib/auth";
import { cleanTagline, cleanText, profileProgress, withoutContacts } from "@/lib/company-display";
import { DEMO_NOTICE, sectorLabel } from "@/lib/constants";
import type { Database } from "@/lib/database.types";
import { guestCanContact } from "@/lib/outreach/guest";
import { OUTREACH_COOKIE, outreachVisitor } from "@/lib/outreach/tracking";
import { getCompanyBySlug, searchCompanies } from "@/lib/queries/companies";
import { getDepartments, getSectorLabels, getSectors, showDemoData } from "@/lib/queries/platform";
import { companyServiceOffers } from "@/lib/queries/service-offers";
import { parseCompanyFilters, parsePlace } from "@/lib/search-params";
import { mainSector as pickMainSector } from "@/lib/sector-families";
import { listingIndexing, pageMetadata, siteUrl } from "@/lib/seo";
import { companyPhotoUrl, logoUrl } from "@/lib/storage-urls";
import { createClient } from "@/lib/supabase/server";

const MIN_INDEXABLE_COMPANIES = 3;
/** Département d'un code postal, quand l'entreprise ne l'a pas renseigné. */
const departmentOf = (postal: string | null) => parsePlace(postal ?? "").department ?? null;

export async function generateMetadata(props: PageProps<"/entreprises/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const sector = (await getSectors()).find((s) => s.slug === slug);
  if (sector) {
    const { total } = await searchCompanies(parseCompanyFilters({ secteur: slug }), 1);
    const listing = listingIndexing(`/entreprises/${slug}`, await props.searchParams);
    return pageMetadata({
      title: fitTitle(`Entreprises ${sector.label.toLowerCase()} : trouvez un prestataire`, `Entreprises ${sector.label.toLowerCase()}`),
      description: `${total > 1 ? `${total} entreprises` : "Entreprises"} en ${sector.label.toLowerCase()} : présentation, services, zone d'intervention et contact direct par la messagerie LinkProB2B.`,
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
  const city = prettyCity(c.city);
  const what = [mainSector, city ? `à ${city}` : null].filter(Boolean).join(" ");
  const own = [withoutContacts(cleanTagline(profile?.tagline)), withoutContacts(cleanText(profile?.description)).replace(/\s+/g, " ")].filter(Boolean).join(". ").slice(0, 300);
  return pageMetadata({
    // Titre descriptif : nom, activité principale et ville (déclarés par l'entreprise)
    title: [c.name, mainSector, city ? `à ${city}` : null].filter(Boolean).join(" – ").replace(" – à ", " à "),
    // Présentation très courte (« Nettoyage de bureaux ») : complétée par le métier et la ville, pour ne pas laisser Google inventer
    description: own.length >= 70 ? own : `${own ? `${own.replace(/[.\s]+$/, "")}. ` : ""}${c.name}${what ? `, ${what.replace(/^à /, "")}` : ""} : présentation, services et contact direct sur LinkProB2B.`,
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
  // Texte lu par Google et les assistants : jamais d'e-mail ni de téléphone (réservés aux membres)
  const publicText = withoutContacts(cleanTagline(profile?.tagline)) || withoutContacts(cleanText(profile?.description));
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

  const main = pickMainSector(profile?.sectors);
  const [departments, similar] = await Promise.all([
    getDepartments(),
    main ? searchCompanies({ sector: main, skills: [], page: 1 }, 4).then((r) => r.rows.filter((x) => x.id !== c.id)) : Promise.resolve([]),
  ]);
  const depCode = c.department_code ?? departmentOf(c.postal_code);
  const list = (photos ?? []).flatMap((p) => (p.storage_path ? [{ id: p.id, url: companyPhotoUrl(p.storage_path, 1280)!, small: companyPhotoUrl(p.storage_path, 640)!, caption: p.caption }] : []));
  const contact = { companyId: c.id, companyName: c.name, slug: c.slug, signedIn: Boolean(session), hasCompany: Boolean(myCompany), conversationId: directConv?.data?.id ?? null };
  const progress = isMember
    ? profileProgress({
        logo: Boolean(c.logo_path),
        photos: list.length,
        tagline: Boolean(profile?.tagline),
        description: Boolean(profile?.description),
        skills: profile?.skills.length ?? 0,
        certifications: profile?.certifications.length ?? 0,
        foundedYear: Boolean(profile?.founded_year),
        zone: Boolean(profile?.intervention_zone),
        phone: Boolean(profile?.contact_phone),
        website: Boolean(c.website),
      })
    : null;

  return (
    <div className="bg-slate-50">
      {profile?.is_public && !c.is_demo && (
        <JsonLd
          data={[
            breadcrumbLd([
              { name: "Annuaire", path: "/entreprises" },
              ...(main ? [{ name: sectorLabel(main, sectorLabels), path: `/entreprises/${main}` }] : []),
              { name: c.name, path: `/entreprises/${c.slug}` },
            ]),
            {
              // Uniquement les informations publiées par l'entreprise elle-même
              "@context": "https://schema.org",
              "@type": "Organization",
              name: c.name,
              url: `${siteUrl()}/entreprises/${c.slug}`,
              ...(c.logo_path && logoUrl(c.logo_path) ? { logo: new URL(logoUrl(c.logo_path)!, siteUrl()).toString() } : {}),
              ...(publicText ? { description: publicText } : {}),
              ...(c.city || c.postal_code ? { address: { "@type": "PostalAddress", ...(c.city ? { addressLocality: c.city } : {}), ...(c.postal_code ? { postalCode: c.postal_code } : {}), addressCountry: "FR" } } : {}),
              ...(c.website ? { sameAs: [c.website] } : {}),
            },
          ]}
        />
      )}
      <div className="container-page py-6 sm:py-8">
        <nav aria-label="Fil d'Ariane" className="mb-5 text-sm text-slate-600">
          <Link href="/entreprises" className="hover:underline">
            Annuaire
          </Link>
          {main && (
            <>
              {" › "}
              <Link href={`/entreprises/${main}`} className="hover:underline">
                {sectorLabel(main, sectorLabels)}
              </Link>
            </>
          )}
          {" › "}
          <span className="font-semibold text-navy">{c.name}</span>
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
        <CompanyProfile
          c={{
            id: c.id,
            slug: c.slug,
            name: c.name,
            kind: c.kind,
            size: c.size,
            siren: c.siren,
            city: c.city,
            postalCode: c.postal_code,
            department: departments.find((d) => d.code === depCode) ?? null,
            region: c.region,
            website: c.website,
            logoPath: c.logo_path,
            verified: Boolean(c.verified_at),
            isDemo: c.is_demo,
            tagline: profile?.tagline ?? null,
            description: profile?.description ?? null,
            sectors: profile?.sectors ?? [],
            skills: profile?.skills ?? [],
            certifications: profile?.certifications ?? [],
            references: profile?.references_text ?? null,
            zone: profile?.intervention_zone ?? null,
            zoneKm: profile?.intervention_radius_km ?? null,
            foundedYear: profile?.founded_year ?? null,
            employees: profile?.employees_range ?? null,
            // Les coordonnées ne sont jamais envoyées au navigateur d'un visiteur sans compte
            email: session || guest ? (profile?.contact_email ?? null) : null,
            phone: session || guest ? (profile?.contact_phone ?? null) : null,
          }}
          photos={list}
          available={available}
          labels={sectorLabels}
          showContact={Boolean(session) || guest}
          actions={
            !isMember && profile?.is_public ? (
              <>
                {guest && <GuestContactCompany companyId={c.id} companyName={c.name} autoOpen={sp.message === "1"} />}
                {canMessage && !guest && !contact.conversationId && <IntroductionButton {...contact} onDark />}
                {canMessage && !guest && <MessageCompanyButton {...contact} autoOpen={sp.message === "1"} onDark />}
                {/* Appel direct : réservé aux membres ayant une entreprise, si l'entreprise a laissé un numéro */}
                {session && myCompany && !guest && profile?.contact_phone && (
                  <a
                    href={`tel:${profile.contact_phone.replace(/[^\d+]/g, "")}`}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-bold text-white ring-1 ring-white/30 backdrop-blur transition hover:bg-white/20"
                    title={`Appeler ${c.name} (${profile.contact_phone})`}
                    aria-label={`Appeler ${c.name}`}
                    data-testid="call-company"
                  >
                    <Phone className="size-4" aria-hidden /> Appeler
                  </a>
                )}
                <FollowButton companyId={c.id} initial={Boolean(followRow?.data)} signedIn={Boolean(session)} followers={Number(followers ?? 0)} onDark />
              </>
            ) : null
          }
          afterHero={guest ? <GuestInterest companyId={c.id} companyName={c.name} /> : null}
          owner={progress ? <OwnerProgress {...progress} followers={Number(followers ?? 0)} /> : null}
          interest={canMessage && !guest ? <InterestCard {...contact} favorite={Boolean(fav?.data)} /> : null}
          needs={
            opps && opps.length > 0 ? (
              <section aria-labelledby="besoins" className="pt-2">
                <h2 id="besoins" className="mb-4 text-xl font-bold text-navy">
                  Besoins publiés en cours
                </h2>
                <div className="grid gap-4 md:grid-cols-2">
                  {opps.map((o) => (
                    <OpportunityCard key={o.id} o={{ ...o, company_name: c.name, company_verified: Boolean(c.verified_at), company_logo_path: c.logo_path, budget_min: o.budget_visible ? o.budget_min : null, budget_max: o.budget_visible ? o.budget_max : null }} />
                  ))}
                </div>
              </section>
            ) : null
          }
          footer={
            <div className="text-center">
              <ReportButton targetType="COMPANY" targetId={c.id} signedIn={Boolean(session)} label="Signaler cette entreprise" />
            </div>
          }
          similar={<SimilarCompanies rows={similar} labels={sectorLabels} invite={!session} />}
        />
      </div>
    </div>
  );
}
