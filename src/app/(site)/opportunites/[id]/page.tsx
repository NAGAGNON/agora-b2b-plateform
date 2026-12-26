import { buyerLabel, offerTitle } from "@/lib/readable-offer";
import { primaryOf } from "@/lib/duplicates";
import Link from "next/link";
import { ContactTeamButton } from "@/components/contact-team-button";
import { SectorVisual } from "@/components/opportunities/sector-visual";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Metadata } from "next";
import {
  BadgeCheck,
  CalendarClock,
  CalendarDays,
  ExternalLink,
  FileText,
  Info,
  Lock,
  MapPin,
  Tag,
  Users,
  Wallet,
  Eye,
  ShieldAlert,
  Building2,
  Landmark,
  Sparkles,
  ChevronDown,
} from "lucide-react";
import { InterestPanel } from "@/components/opportunities/interest-panel";
import { FavoriteButton } from "@/components/opportunities/favorite-button";
import { OpportunityCard } from "@/components/opportunities/opportunity-card";
import { CompanyCard } from "@/components/companies/company-card";
import { searchCompanies } from "@/lib/queries/companies";
import { parseCompanyFilters } from "@/lib/search-params";
import { LandingPage, landingMetadata } from "@/components/opportunities/landing-page";
import { resolveLanding } from "@/lib/landing";
import { ReportButton } from "@/components/report-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { DemoBadge } from "@/components/demo";
import { CompanyLogo } from "@/components/companies/company-card";
import { buttonClasses } from "@/components/ui/button";
import { getOpportunityDetail } from "@/lib/queries/opportunities";
import { visitorRpc } from "@/lib/queries/public-cache";
import { buyerSlug } from "@/lib/buyer-slug";
import { fitReasons, getCompatCompany, getFitProfile } from "@/lib/fit";
import { discoveryOf, welcomePrice, type Discovery } from "@/lib/billing/discovery";
import { proLockedForMe } from "@/lib/billing/credits-switch";
import { DiscoveryCounter, OfferQuotaWall, type QuotaReason } from "@/components/billing/offer-quota-wall";
import { CompatibilityCard, CompatibilityTeaser } from "@/components/opportunities/compatibility-card";
import { buyerRegistryUrl } from "@/components/buyers/buyer-official";
import { CampaignCompanies } from "@/components/campaign-companies";
import { ShareLinks } from "@/components/share-links";
import { cookies, headers } from "next/headers";
import { OfferAccessGate } from "@/components/opportunities/offer-access-gate";
import { OfferChoices } from "@/components/opportunities/offer-choices";
import { OfficialLink } from "@/components/opportunities/official-link";
import { PartnerNudge } from "@/components/applications/partner-nudge";
import { CERESIO } from "@/lib/partners";
import { logoUrl } from "@/lib/storage-urls";
import { boampId, ensureBrief, isCurrentBrief, storedBrief, tedId } from "@/lib/tender-brief";
import { freeLaunch } from "@/lib/billing/entitlements";
import { offerWhat } from "@/lib/offer-what";
import type { NoticeFacts } from "@/lib/notice-facts";
import { PREVIEW_COOKIE, previewUsed } from "@/lib/preview-offer";
import { cache } from "react";
import { after } from "next/server";
import { NeedContactForm } from "@/components/opportunities/need-contact-form";
import { OUTREACH_COOKIE, outreachVisitor, track as trackOutreach } from "@/lib/outreach/tracking";
import { getSectorLabels, showDemoData, getLocationLabel, getDepartments, getOpenCounts } from "@/lib/queries/platform";
import { regionByName } from "@/lib/geo";
import { AlertLeadForm } from "@/components/alert-lead-form";
import { MIN_INDEXABLE } from "@/lib/landing";
import { getSession } from "@/lib/auth";
import { CompanySetupBanner } from "@/components/dashboard/company-setup-banner";
import { createClient } from "@/lib/supabase/server";
import { track } from "@/lib/analytics";
import { pageMetadata, siteUrl } from "@/lib/seo";
import { DEMO_NOTICE, OPPORTUNITY_TYPE_HELP, OPPORTUNITY_TYPE_LABELS, sectorLabel, COMPANY_SIZE_LABELS } from "@/lib/constants";
import { clip, deadlineLabel, formatBudget, formatBytes, formatDate, formatDateTime, isUuid } from "@/lib/format";

export async function generateMetadata(props: PageProps<"/opportunites/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  if (!isUuid(id)) {
    const landing = await resolveLanding(id);
    if (!landing) return { title: "Page introuvable" };
    return landingMetadata(landing, `/opportunites/${id}`, await props.searchParams);
  }
  const o = await getOpportunityDetail(id);
  if (!o) return { title: "Opportunité introuvable", robots: { index: false } };
  // Date limite dépassée : plus indexée, même avant le passage de la tâche quotidienne d'expiration
  const deadlinePassed = Boolean(o.response_deadline && new Date(o.response_deadline) < new Date());
  // Une opportunité externe doit citer sa source : sans source connue, elle n'est pas indexée
  const hasSource = o.origin !== "EXTERNAL" || (Array.isArray(o.source) ? o.source.length > 0 : Boolean(o.source));
  // Offre close depuis peu : la page reste dans Google 45 jours (elle peut déjà y être bien classée), avec
  // l'avis « expirée » et des liens vers les marchés ouverts du même acheteur — le trafic n'est pas perdu
  const recentlyClosed =
    deadlinePassed && ["PUBLISHED", "EXPIRED"].includes(o.status) && Date.now() - new Date(o.response_deadline!).getTime() < 45 * 86_400_000;
  const indexable = ((o.status === "PUBLISHED" && !deadlinePassed) || recentlyClosed) && o.visibility === "PUBLIC" && !o.is_demo && hasSource;
  const location = (await getLocationLabel())(o.city, o.department_code);
  const details = [
    o.origin === "EXTERNAL" && o.external_buyer_name ? `Acheteur : ${o.external_buyer_name}` : null,
    location ? `Lieu : ${location}` : null,
    o.response_deadline ? `${deadlinePassed ? "Offre clôturée le" : "Échéance :"} ${formatDate(o.response_deadline)}` : null,
  ].filter(Boolean);
  // Détail réservé aux membres : sans compte, la description ne figure pas non plus dans l'en-tête
  // Sans compte : seul l'aperçu public de l'avis (le même que sur la page d'accès) figure dans l'en-tête
  // Projet à venir (avis de pré-information) : pas encore d'appel d'offres à déposer, l'annonce doit le dire
  const upcoming = ((o.keywords as string[] | null) ?? []).includes("projet à venir");
  const noticeText = o.origin === "EXTERNAL" && !upcoming ? ((await offerFacts(id))?.description ?? null) : null;
  const intro = upcoming
    ? "Projet d'achat annoncé, appel d'offres pas encore publié. Suivez-le pour être prévenu dès sa publication. Gratuit"
    : (await getSession())
    ? clip((o.summary ?? o.description ?? "").replace(/\s+/g, " ").trim(), 90)
    : o.origin === "EXTERNAL" && noticeText
      ? clip(noticeText.replace(/\s+/g, " "), 110)
    : o.origin === "EXTERNAL" && gateExcerpt(o.description)
      ? clip(gateExcerpt(o.description)!, 90)
      : o.origin === "EXTERNAL"
        ? "Ce que demande l'acheteur, les pièces à fournir et le dépôt pas à pas, en français simple. Gratuit"
        : "Détail réservé aux membres, inscription gratuite";
  // Titre distinctif : beaucoup d'annonces ont des intitulés génériques (« Travaux de voirie »)
  const qualifier = location ?? (o.origin === "EXTERNAL" ? o.external_buyer_name : null);
  // Même appel d'offres publié plusieurs fois : une seule page indexable, les autres y renvoient
  let canonicalId = o.id;
  if (indexable && o.origin === "EXTERNAL" && o.external_buyer_name) {
    const { data: siblings } = await createAdminClient()
      .from("opportunities")
      .select("id, title, external_buyer_name, published_at")
      .eq("external_buyer_name", o.external_buyer_name)
      .eq("status", "PUBLISHED")
      .eq("visibility", "PUBLIC")
      .eq("is_demo", false)
      .or(`response_deadline.is.null,response_deadline.gt.${new Date().toISOString()}`)
      .neq("id", o.id)
      .limit(300);
    canonicalId = primaryOf(o, siblings ?? []);
  }
  // Mot-clé recherché (« appel d'offres ») dans le titre quand il tient en entier (65 signes au plus)
  // Intitulés tout en majuscules (fréquents au BOAMP) : écrits normalement dans Google, plus lisibles
  const t = offerTitle(o.title, o.external_buyer_name, o.city);
  const keyworded = upcoming
    ? (location && `${t} – Projet à venir ${location}`.length <= 65 ? `${t} – Projet à venir ${location}` : `${clip(t, 46)} – Projet à venir`)
    : o.origin === "EXTERNAL" && location && `${t} – Appel d'offres ${location}`.length <= 65 && !/appel d.offres/i.test(t) ? `${t} – Appel d'offres ${location}` : null;
  return pageMetadata({
    title: keyworded ?? (qualifier && !t.toLowerCase().includes(qualifier.toLowerCase()) ? `${clip(t, 62 - Math.min(qualifier.length, 28) - 3)} – ${clip(qualifier, 28)}` : clip(t, 62)),
    description: clip([intro, ...details].filter(Boolean).join(" · "), 160),
    path: `/opportunites/${canonicalId}`,
    noindex: !indexable,
  });
}

/**
 * Besoin « réservé aux membres » ouvert à un visiteur sans compte : jamais de détail. Arrivé par un
 * e-mail de prospection qui lui proposait ce besoin, il voit la page d'accès « Créez votre compte » ;
 * sinon, il est invité à s'inscrire et revient ensuite sur la fiche.
 */
/**
 * Aperçu d'un avis pour un visiteur sans compte : au plus un tiers du descriptif (160 caractères au
 * maximum), rien si le descriptif est trop court — le détail complet reste réservé aux membres.
 */
function gateExcerpt(description: string | null): string | null {
  const text = (description ?? "").replace(/\s+/g, " ").trim();
  const max = Math.min(160, Math.floor(text.length / 3));
  return max >= 60 ? clip(text, max) : null;
}

async function membersOnlyGate(id: string) {
  if (await getSession()) return null;
  const db = createAdminClient();
  const { data: o } = await db
    .from("opportunities")
    .select("id, title, city, department_code, sector_slug, response_deadline, budget_visible, budget_min, budget_max")
    .eq("id", id)
    .eq("status", "PUBLISHED")
    .eq("visibility", "MEMBERS_ONLY")
    .eq("is_demo", false)
    .maybeSingle();
  if (!o) return null;
  const visitor = await outreachVisitor((await cookies()).get(OUTREACH_COOKIE)?.value);
  const offered = visitor ? (await db.from("outreach_recipient_opportunities").select("opportunity_id").eq("recipient_id", visitor.id).eq("opportunity_id", id).maybeSingle()).data : null;
  if (!visitor || !offered) redirect(`/inscription?suite=${encodeURIComponent(`/opportunites/${id}`)}`);
  const h = await headers();
  if (!h.get("next-router-prefetch") && h.get("purpose") !== "prefetch") await trackOutreach(visitor, "GATE_VIEW", { opportunityId: o.id });
  const location = (await getLocationLabel())(o.city, o.department_code);
  return (
    <OfferAccessGate
      token={visitor.token}
      offer={{
        id: o.id,
        title: o.title,
        buyer: null,
        location,
        sector: o.sector_slug ? sectorLabel(o.sector_slug, await getSectorLabels()) : null,
        deadline: o.response_deadline,
        budget: o.budget_visible ? formatBudget(o.budget_min, o.budget_max) : null,
      }}
    />
  );
}

/** Éléments lus dans l'avis officiel (src/lib/notice-facts.ts), une seule lecture par affichage. */
const offerFacts = cache(async (id: string): Promise<NoticeFacts | null> => {
  const { data } = await createAdminClient().from("opportunity_facts").select("facts").eq("opportunity_id", id).maybeSingle();
  return (data?.facts as NoticeFacts | null) ?? null;
});

/** Accessibilité pour une petite entreprise, d'après la fiche synthèse de l'avis. */
const ACCESS = {
  direct: { label: "Accessible à une petite entreprise", tone: "bg-teal-50 ring-teal/30" },
  groupement: { label: "Possible pour une petite entreprise, en s'associant à d'autres", tone: "bg-slate-50 ring-slate-200" },
  sous_traitance: { label: "Plutôt en sous-traitance pour une petite entreprise", tone: "bg-slate-50 ring-slate-200" },
} as const;

/** Ce que veut l'acheteur, en une phrase simple, tiré de la fiche synthèse de l'avis (null si elle n'est pas encore prête). */
async function briefSummary(id: string) {
  const b = await storedBrief(id, createAdminClient()).catch(() => null);
  return {
    summary: b?.summary || null,
    current: isCurrentBrief(b),
    details: (b?.details ?? []) as string[],
    certifications: (b?.certifications ?? []) as string[],
    capacity: (b?.capacity ?? []) as string[],
    key_dates: (b?.key_dates ?? []) as { label: string; date: string }[],
    access: b?.access ?? null,
    means: (b?.means ?? []) as string[],
  };
}

/**
 * Informations publiques de l'avis pour un visiteur sans compte (et les moteurs de recherche) :
 * numéro officiel (BOAMP, TED) et résumé en une phrase de ce que veut l'acheteur, s'il est déjà prêt.
 */
async function publicNotice(id: string) {
  const db = createAdminClient();
  const [{ data: sources }, brief, facts] = await Promise.all([db.from("opportunity_sources").select("original_url").eq("opportunity_id", id), storedBrief(id, db).catch(() => null), offerFacts(id)]);
  const idweb = (sources ?? []).map((x) => boampId(x.original_url)).find(Boolean);
  const ted = idweb ? null : (sources ?? []).map((x) => tedId(x.original_url)).find(Boolean);
  return { reference: idweb ? `BOAMP n° ${idweb}` : ted ? `TED n° ${ted}` : null, summary: brief?.summary ?? null, facts, audience: brief?.access ? ACCESS[brief.access.verdict].label : null };
}

/** Fil d'Ariane géographique et métier : région › département › métier dans le département (pages d'atterrissage). */
async function offerCrumbs(o: { sector_slug: string | null; department_code: string | null; region: string | null }) {
  const crumbSector = o.sector_slug ? sectorLabel(o.sector_slug, await getSectorLabels()) : null;
  // Fil d'Ariane géographique et métier : région › département › métier dans le département (pages d'atterrissage)
  const [departments, count] = await Promise.all([getDepartments(), getOpenCounts()]);
  const dep = departments.find((d) => d.code === o.department_code) ?? null;
  const depRegion = dep ? regionByName(dep.region) : null;
  const depPath = dep && depRegion ? `/opportunites/${depRegion.slug}/${dep.slug}` : null;
  const crumbs = [
    { name: "Opportunités", path: "/opportunites" },
    ...(depRegion ? [{ name: depRegion.name, path: `/opportunites/${depRegion.slug}` }] : []),
    ...(dep && depPath ? [{ name: dep.name, path: depPath }] : []),
    ...(o.sector_slug && crumbSector
      ? [
          dep && depPath && count("department_sector", `${dep.code}|${o.sector_slug}`) >= MIN_INDEXABLE
            ? { name: crumbSector, path: `${depPath}/${o.sector_slug}` }
            : { name: crumbSector, path: `/opportunites/${o.sector_slug}` },
        ]
      : []),
  ];
  const leadLabel: string = [crumbSector, dep ? `${dep.name} (${dep.code})` : o.region].filter(Boolean).join(" — ") || "similaires";
  return { crumbs, leadLabel };
}

export default async function OpportunityPage(props: PageProps<"/opportunites/[id]">) {
  const { id } = await props.params;
  const sp = await props.searchParams;

  if (!isUuid(id)) {
    const landing = await resolveLanding(id);
    if (!landing) notFound();
    return <LandingPage landing={landing} path={`/opportunites/${id}`} sp={sp} />;
  }

  const o = await getOpportunityDetail(id);
  if (!o) {
    // Ancienne version d'une annonce republiée : renvoi définitif vers la version à jour (visiteurs et Google)
    const { data: dup } = await createAdminClient().from("opportunities").select("duplicate_of").eq("id", id).maybeSingle();
    if (dup?.duplicate_of) permanentRedirect(`/opportunites/${dup.duplicate_of}`);
    const gate = await membersOnlyGate(id);
    if (gate) return gate;
    notFound();
  }
  if (o.is_demo && !(await showDemoData())) notFound();
  if (o.duplicate_of && o.status === "ARCHIVED") permanentRedirect(`/opportunites/${o.duplicate_of}`);
  const session = await getSession();
  // Détail réservé aux membres : sans compte, page d'accès (aperçu + « Créer mon compte »), quelle
  // que soit l'arrivée (e-mail de prospection, liste, moteur de recherche). Retour sur la fiche ensuite.
  const visitor = await outreachVisitor((await cookies()).get(OUTREACH_COOKIE)?.value);
  const h = await headers();
  const prefetch = Boolean(h.get("next-router-prefetch")) || h.get("purpose") === "prefetch";
  // Gratuit : 5 fiches ou 3 jours, au premier des deux ; Pro 100 par mois ; Business illimité : actif seulement une fois l'offre payante lancée
  let discovery: Discovery | null = null;
  if (session && !prefetch && o.origin === "EXTERNAL") {
    const supabase = await createClient();
    const { data: q } = await (supabase as unknown as { rpc: (f: string, a: object) => Promise<{ data: { allowed?: boolean; used?: number; limit?: number; plan?: string; reason?: QuotaReason; former?: boolean } | null }> }).rpc("consume_offer_view", { p_opportunity_id: o.id });
    if (q && q.allowed === false) {
      const [{ data: missed }, welcome] = await Promise.all([
        (supabase as unknown as { rpc: (f: string) => Promise<{ data: number | null }> }).rpc("missed_offers_this_month"),
        q.plan !== "PRO" && welcomePrice(session.userId, session.activeCompany?.company.id ?? null),
      ]);
      return <OfferQuotaWall id={o.id} location={(await getLocationLabel())(o.city, o.department_code)} sector={o.sector_slug ? sectorLabel(o.sector_slug, await getSectorLabels()) : null} title={offerTitle(o.title, o.external_buyer_name, o.city)} buyer={o.external_buyer_name ? buyerLabel(o.external_buyer_name) : null} deadline={o.response_deadline} used={q.used ?? 0} limit={q.limit ?? 0} plan={q.plan ?? "FREE"} reason={q.reason ?? null} welcome={welcome} missed={missed} />;
    }
    // Compteur de la découverte gratuite (nouveaux inscrits, offre payante ouverte)
    if (q?.reason !== undefined && q.former === false) discovery = await discoveryOf(session.userId);
  }
  if (!session) {
    // Besoin publié par une entreprise inscrite, encore ouvert : réponse possible sans compte
    const needOpen = o.origin === "INTERNAL" && o.status === "PUBLISHED" && !(o.response_deadline && new Date(o.response_deadline) < new Date());
    if (visitor && !prefetch) await trackOutreach(visitor, "GATE_VIEW", { opportunityId: o.id });
    const isClosed = o.status !== "PUBLISHED" || Boolean(o.response_deadline && new Date(o.response_deadline) < new Date());
    // Une seule offre en aperçu sans compte : pour les suivantes, ni résumé ni descriptif ne sont lus ni envoyés
    const locked = o.origin === "EXTERNAL" && !isClosed && !visitor && previewUsed((await cookies()).get(PREVIEW_COOKIE)?.value, o.id);
    const location = (await getLocationLabel())(o.city, o.department_code);
    // Même page pour tous les visiteurs sans compte (moteurs de recherche compris) : informations
    // publiques de l'avis, fil d'Ariane et offres similaires (liens internes) ; le détail reste réservé.
    const { crumbs, leadLabel } = await offerCrumbs(o);
    const buyerName = o.origin === "EXTERNAL" ? o.external_buyer_name : null;
    const buyerPath = buyerName ? buyerSlug(buyerName) : null;
    // Ce que l'inscription apporte : offres ouvertes réelles du même métier, près de l'offre puis en France
    const sector = o.sector_slug ? sectorLabel(o.sector_slug, await getSectorLabels()) : null;
    const [count, departments, notice] = await Promise.all([getOpenCounts(), getDepartments(), o.origin === "EXTERNAL" && !locked ? publicNotice(o.id) : null]);
    const dep = departments.find((d) => d.code === o.department_code) ?? null;
    const gains = o.sector_slug
      ? {
          sector,
          nearby: dep ? count("department_sector", `${dep.code}|${o.sector_slug}`) : 0,
          nearbyLabel: dep ? `dans le département ${dep.name} (${dep.code})` : null,
          sectorTotal: count("sector", o.sector_slug),
          alertLabel: [sector, dep?.name].filter(Boolean).join(" — ") || null,
          // Pages publiques « métier + département » et « métier » : celles qui transforment le mieux les visiteurs de Google
          nearbyPath: crumbs.at(-1)?.path?.endsWith(`/${o.sector_slug}`) && crumbs.length > 2 ? crumbs.at(-1)!.path : null,
          sectorPath: `/opportunites/${o.sector_slug}`,
        }
      : null;
    return (
      <>
        <JsonLd data={breadcrumbLd([...crumbs, { name: o.title, path: `/opportunites/${o.id}` }])} />
        <OfferAccessGate
          token={visitor?.token ?? null}
          crumbs={crumbs}
          gains={gains}
          locked={locked}
          offer={{
            id: o.id,
            title: o.title,
            buyer: buyerName,
            buyerPath: buyerPath ? `/acheteurs/${buyerPath}` : null,
            location,
            sector,
            deadline: o.response_deadline,
            publishedAt: o.published_at,
            budget: o.budget_visible ? formatBudget(o.budget_min, o.budget_max) : null,
            // Avis public collecté (BOAMP, TED…) : début du descriptif en aperçu ; besoin d'entreprise : son résumé
            excerpt: locked ? null : o.origin === "EXTERNAL" ? gateExcerpt(o.description) : needOpen ? o.summary : null,
            // Phrase construite avec l'intitulé : inutile quand la description de l'acheteur est affichée
            summary: locked ? null : (notice?.summary ?? (o.origin === "EXTERNAL" && !notice?.facts?.description ? offerWhat(o) : null)),
            facts: notice?.facts ?? null,
            audience: notice?.audience ?? null,
            reference: notice?.reference ?? null,
            cpv: o.origin === "EXTERNAL" ? (o.cpv_codes ?? []).slice(0, 4) : [],
          }}
          contact={needOpen ? <NeedContactForm opportunityId={o.id} /> : undefined}
          closed={isClosed}
        >
          {/* Pas prêt à créer un compte : les offres du même métier et du même lieu, juste avec son e-mail (comme sur les pages acheteurs) */}
          {!needOpen && !o.is_demo && o.visibility === "PUBLIC" && (
            <div className="mx-auto mt-6 max-w-xl">
              <AlertLeadForm
                compact
                title="Pas encore prêt ? Recevez les offres similaires, juste avec votre e-mail"
                label={leadLabel}
                sector={o.sector_slug}
                department={o.department_code}
                region={o.region}
                opportunityId={o.id}
                path={`/opportunites/${o.id}`}
              />
            </div>
          )}
          <div className="mt-6 flex justify-center">
            <ContactTeamButton context={o.title} />
          </div>
          <SimilarOpportunities
            id={o.id}
            sector={o.sector_slug}
            department={o.department_code}
            region={o.region}
            signedIn={false}
            compact
            morePath={crumbs.at(-1)?.path ?? "/opportunites"}
            moreLabel={leadLabel}
          />
        </OfferAccessGate>
      </>
    );
  }
  if (visitor && !prefetch) await trackOutreach(visitor, "OFFER_ACCESS", { opportunityId: o.id, userId: session.userId });
  const supabase = await createClient();
  void track("view_opportunity", { opportunity_id: o.id, origin: o.origin, type: o.type });

  const myCompanyId = session?.activeCompany?.company.id ?? null;
  const isOwner = Boolean(o.company_id && session?.memberships.some((m) => m.company.id === o.company_id));
  const [fav, interest, proposal, pipeline, prompt] = await Promise.all([
    session ? supabase.from("favorites").select("id").eq("user_id", session.userId).eq("opportunity_id", o.id).maybeSingle() : null,
    myCompanyId ? supabase.from("interests").select("id, status").eq("opportunity_id", o.id).eq("company_id", myCompanyId).maybeSingle() : null,
    myCompanyId ? supabase.from("proposals").select("id, status").eq("opportunity_id", o.id).eq("company_id", myCompanyId).maybeSingle() : null,
    myCompanyId ? supabase.from("pipeline_items").select("id, stage").eq("opportunity_id", o.id).eq("company_id", myCompanyId).maybeSingle() : null,
    session ? supabase.from("application_prompts").select("answer").eq("user_id", session.userId).eq("opportunity_id", o.id).maybeSingle() : null,
  ]);

  const external = o.origin === "EXTERNAL";
  // Ce que veut l'acheteur, en mots simples (fiche synthèse de l'avis officiel) ; le détail est sur la fiche de candidature
  const brief = external ? await briefSummary(o.id) : null;
  const sources = (Array.isArray(o.source) ? o.source : o.source ? [o.source] : []).sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
  const source = sources[0];
  const otherSources = sources.slice(1);
  const company = Array.isArray(o.company) ? o.company[0] : o.company;
  const deadlinePassed = Boolean(o.response_deadline && new Date(o.response_deadline) < new Date());
  const effectiveStatus = o.status === "PUBLISHED" && deadlinePassed ? "EXPIRED" : o.status;
  const isOpen = effectiveStatus === "PUBLISHED";
  const closedReason =
    effectiveStatus === "EXPIRED"
      ? "La date limite de réponse est dépassée."
      : effectiveStatus === "CLOSED"
        ? "Cette consultation a été clôturée par le demandeur."
        : effectiveStatus !== "PUBLISHED"
          ? "Cette opportunité n'est pas publiée."
          : null;
  const budget = o.budget_visible ? formatBudget(o.budget_min, o.budget_max) : null;
  const deadline = deadlineLabel(o.response_deadline);
  // « Jusqu'au 25 janvier » répéterait la date déjà écrite juste avant : on ne garde que le compte à rebours
  const countdown = deadline && !deadline.startsWith("Jusqu'au") ? deadline.toLowerCase() : null;
  const { crumbs, leadLabel } = await offerCrumbs(o);
  const fitProfile = isOpen ? await getFitProfile() : null;
  const fit = fitProfile ? fitReasons({ ...o, summary: o.summary ?? o.description }, fitProfile) : [];
  const showLeadForm = !session && !o.is_demo && o.visibility === "PUBLIC";

  // Offre externe (appel d'offres BOAMP, TED…) : l'essentiel en un coup d'œil et un seul bouton,
  // « En savoir plus », qui ouvre la fiche de candidature (conditions, pièces, dépôt et annonce officielle).
  if (external) {
    // Projet à venir (avis de pré-information) : pas encore d'appel d'offres, donc rien à déposer.
    const upcoming = ((o.keywords as string[] | null) ?? []).includes("projet à venir");
    const guided = isOpen && !o.is_demo && !upcoming;
    // Fiche synthèse rédigée : sa phrase « ce que veut l'acheteur ». Sinon, phrase claire tirée de l'avis
    // (le résumé de collecte « Acheteur — Marché de services » ne disait rien du besoin), et la fiche est
    // préparée en arrière-plan pour les membres connectés, pour les visites suivantes.
    const what = brief?.summary ?? offerWhat(o) ?? (o.description ? clip(o.description.replace(/\s+/g, " ").trim(), 260) : null);
    // Le membre ouvre l'offre : la fiche complète de « En savoir plus » se prépare aussitôt, en arrière-plan,
    // pour être prête quand il clique (y compris une fiche d'un ancien style, réécrite)
    if (brief && !brief.current && guided && session) after(() => ensureBrief(o.id).catch(() => null));
    // Le détail, avant de postuler : le travail point par point, ce qu'on demandera, les dates utiles (tirés de la fiche synthèse, rien d'inventé)
    const detailPts = (brief?.details ?? []).slice(0, 4);
    const asked = [...(brief?.certifications ?? []), ...(brief?.capacity ?? [])].slice(0, 4);
    const dates = (brief?.key_dates ?? []).slice(0, 3);
    const means = brief?.means ?? [];
    const access = brief?.access ? ACCESS[brief.access.verdict] : null;
    const offerDetail =
      detailPts.length || asked.length || dates.length || access || means.length ? (
        <div className="mt-4 grid gap-4 border-t border-slate-200 pt-4 text-[15px] text-slate-700 sm:grid-cols-2" data-testid="offer-detail">
          {access && (
            <div className={`rounded-xl p-3 ring-1 sm:col-span-2 ${access.tone}`} data-testid="offer-access">
              <p className="font-semibold text-navy">{access.label}</p>
              <p className="mt-0.5 text-sm text-slate-700">{brief!.access!.reason}</p>
              {brief!.access!.verdict !== "direct" && (
                <Link
                  href={`/dashboard/sous-traitance?${new URLSearchParams({ ...(o.department_code ? { dep: o.department_code } : {}), ...(o.sector_slug ? { secteur: o.sector_slug } : {}) }).toString()}`}
                  className="mt-2 inline-block text-sm font-semibold text-teal-700 underline"
                  data-testid="offer-subcontract-link"
                >
                  Voir les entreprises qui gagnent ce type de marché près de chez vous, et leur proposer vos services →
                </Link>
              )}
            </div>
          )}
          {detailPts.length > 0 && (
            <div className="sm:col-span-2">
              <p className="text-xs font-bold tracking-wide text-navy uppercase">Le travail en détail</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">{detailPts.map((d) => <li key={d}>{d}</li>)}</ul>
            </div>
          )}
          {asked.length > 0 && (
            <div>
              <p className="text-xs font-bold tracking-wide text-navy uppercase">Ce qu&apos;on vous demandera</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">{asked.map((d) => <li key={d}>{d}</li>)}</ul>
            </div>
          )}
          {means.length > 0 && (
            <div className="sm:col-span-2" data-testid="offer-means">
              <p className="text-xs font-bold tracking-wide text-navy uppercase">Moyens nécessaires (estimation)</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">{means.map((d) => <li key={d}>{d}</li>)}</ul>
            </div>
          )}
          {dates.length > 0 && (
            <div>
              <p className="text-xs font-bold tracking-wide text-navy uppercase">Dates utiles</p>
              <ul className="mt-1.5 space-y-1">{dates.map((d) => <li key={d.label}><span className="text-slate-500">{d.label} :</span> {d.date}</li>)}</ul>
            </div>
          )}
        </div>
      ) : null;
    const days = o.response_deadline ? Math.ceil((new Date(o.response_deadline).getTime() - new Date().getTime()) / 86_400_000) : null;
    const where = [(await getLocationLabel())(o.city, o.department_code), o.region].filter(Boolean).join(" · ") || null;
    const trade = o.sector_slug ? sectorLabel(o.sector_slug, await getSectorLabels()) : null;
    // Compatibilité avec l'entreprise du membre (offre ouverte) : calcul simple, d'après sa fiche et la fiche « En bref »
    const compatCompany = guided ? await getCompatCompany() : null;
    const compatInput = compatCompany
      ? {
          offer: { title: o.title, summary: brief?.summary ?? o.summary ?? o.description, sector_slug: o.sector_slug, department_code: o.department_code, region: o.region, lat: o.lat, lng: o.lng },
          company: compatCompany,
          requirements: await storedBrief(o.id)
            .then((full) => (full ? { certifications: full.certifications ?? [], capacity: full.capacity ?? [] } : null))
            .catch(() => null),
          tradeName: o.sector_slug ? sectorLabel(o.sector_slug, await getSectorLabels()) : null,
        }
      : null;
    const allFree = await freeLaunch();
    const compatLocked = compatInput ? await proLockedForMe() : false;
    // Partenaire Céresio (Régine Moullet) : proposé sur la fiche, avant « Je postule » (une fois, puis petit bouton)
    const partnerCo =
      guided && session?.activeCompany && session.activeCompany.id !== CERESIO.companyId
        ? (await createAdminClient().from("companies").select("logo_path, status").eq("id", CERESIO.companyId).maybeSingle()).data
        : null;
    const official = [
      o.description && { title: "Résumé", text: o.description },
      o.services && { title: "Prestations attendues", text: o.services },
      o.constraints && { title: "Contraintes", text: o.constraints },
      o.criteria && { title: "Critères de sélection", text: o.criteria },
    ].filter(Boolean) as { title: string; text: string }[];
    return (
      <div className="bg-slate-50/60">
        <div className="container-page py-6 sm:py-10">
          {partnerCo?.status === "ACTIVE" && !pipeline?.data && (
            <PartnerNudge partner={CERESIO} logo={logoUrl(partnerCo.logo_path)} opportunityId={o.id} offerTitle={o.title} stage="OFFER" paused={false} />
          )}
          <JsonLd data={breadcrumbLd([...crumbs, { name: o.title, path: `/opportunites/${o.id}` }])} />
          <nav aria-label="Fil d'Ariane" className="mb-4 text-sm text-slate-500">
            {crumbs.map((c, i) => (
              <span key={c.path}>
                {i > 0 && " / "}
                <Link href={c.path} className="hover:underline">
                  {c.name}
                </Link>
              </span>
            ))}
          </nav>
          <div className="mx-auto max-w-3xl">
            {discovery && <DiscoveryCounter d={discovery} />}
            {effectiveStatus === "EXPIRED" && (
              <Notice tone="warning" title="EXPIRÉE" className="mb-6">
                La date limite de cette opportunité est dépassée : elle n&apos;est plus active. Elle reste consultable pour information.{" "}
                {o.origin === "EXTERNAL" && o.external_buyer_name && (
                  <>
                    <Link href={`/acheteurs/${buyerSlug(o.external_buyer_name)}`} className="font-semibold underline">
                      Les appels d&apos;offres en cours de {buyerLabel(o.external_buyer_name)}
                    </Link>
                    {" · "}
                  </>
                )}
                <Link href={`/opportunites${o.sector_slug ? `/${o.sector_slug}` : ""}`} className="font-semibold underline">
                  Voir les opportunités ouvertes
                </Link>
              </Notice>
            )}
            {effectiveStatus === "EXPIRED" && (
              <div className="mb-6" data-testid="expired-similar">
                <SimilarOpportunities id={o.id} sector={o.sector_slug} department={o.department_code} region={o.region} signedIn={Boolean(session)} morePath={crumbs.at(-1)?.path ?? "/opportunites"} moreLabel={leadLabel} compact />
              </div>
            )}
            {o.is_demo && (
              <Notice tone="warning" className="mb-6">
                {DEMO_NOTICE}
              </Notice>
            )}

            <article className="relative isolate overflow-hidden rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-slate-200 [overflow-wrap:anywhere] sm:p-9">
              <div aria-hidden className="pointer-events-none absolute -top-28 -right-24 -z-10 size-72 animate-aurora rounded-full bg-teal/15 blur-3xl" />
              <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-20 -z-10 size-72 animate-aurora rounded-full bg-violet/10 blur-3xl [animation-delay:-6s]" />
              <div className="flex items-center gap-3">
                <SectorVisual sector={o.sector_slug} priority className="size-11 shrink-0 rounded-xl sm:size-12" />
                <div className="min-w-0">
                  <p data-testid="origin" className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                    {o.type === "PUBLIC_TENDER" ? <Landmark className="size-3.5" aria-hidden /> : <ExternalLink className="size-3.5" aria-hidden />}
                    <span>Opportunité externe</span>
                    {o.type !== "EXTERNAL_OPPORTUNITY" && (
                      <>
                        <span aria-hidden>·</span>
                        <span>{OPPORTUNITY_TYPE_LABELS[o.type]}</span>
                      </>
                    )}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <StatusBadge kind="opportunity" status={effectiveStatus} />
                    {o.visibility === "MEMBERS_ONLY" && (
                      <Badge tone="slate" icon={<Lock className="size-3" aria-hidden />}>
                        Réservée aux membres
                      </Badge>
                    )}
                    {o.is_demo && <DemoBadge />}
                  </div>
                </div>
              </div>

              <h1 className="mt-4 font-heading text-[1.4rem] leading-tight font-extrabold text-balance text-navy sm:mt-5 sm:text-3xl">{offerTitle(o.title)}</h1>
              <p className="mt-2 text-slate-600">
                {o.external_buyer_name ? (
                  buyerSlug(o.external_buyer_name) ? (
                    <Link href={`/acheteurs/${buyerSlug(o.external_buyer_name)}`} className="font-semibold text-navy underline-offset-2 hover:underline">
                      {buyerLabel(o.external_buyer_name)}
                    </Link>
                  ) : (
                    <strong className="text-navy">{buyerLabel(o.external_buyer_name)}</strong>
                  )
                ) : (
                  "Acheteur indiqué dans l'annonce officielle"
                )}
              </p>
              {fit.length > 0 && (
                <p className="mt-3 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-teal-800" data-testid="fit-reasons">
                  <Sparkles className="size-4 text-teal-600" aria-hidden /> Pour vous :
                  {fit.map((r) => (
                    <span key={r} className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs ring-1 ring-teal/30">
                      {r}
                    </span>
                  ))}
                </p>
              )}

              {compatInput ? (
                <CompatibilityCard
                  {...compatInput}
                  opportunityId={o.id}
                  locked={compatLocked}
                  canEdit={session?.activeCompany?.role === "COMPANY_ADMIN"}
                  actions={
                    <>
                {guided ? (
                  <>
                    {o.type === "PUBLIC_TENDER" && (
                      <p className="mb-3 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700 ring-1 ring-slate-200" data-testid="how-to-apply">
                        <strong className="text-navy">Comment répondre :</strong> ce marché public se dépose sur le site de l&apos;acheteur, pas sur LinkPro.
                        Cliquez sur « Je postule à cette offre » : on vous guide pas à pas, puis on vous donne le lien pour déposer votre offre.
                      </p>
                    )}
                    <OfferChoices
                      free={allFree}
                      opportunityId={o.id}
                      signedIn={Boolean(session)}
                      hasCompany={Boolean(session?.activeCompany)}
                      started={Boolean(pipeline?.data)}
                      saved={Boolean(fav?.data)}
                      declined={prompt?.data?.answer === "NOT_FOR_ME"}
                      part="main"
                    />
                    {source?.original_url && (
                      <OfficialLink
                        opportunityId={o.id}
                        started={Boolean(pipeline?.data)}
                        saved={Boolean(fav?.data)}
                        signedIn={Boolean(session)}
                        applyHref={!session ? `/inscription?suite=${encodeURIComponent(`/opportunites/${o.id}`)}` : !session.activeCompany ? "/onboarding/entreprise" : `/dashboard/candidatures/${o.id}`}
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-base font-semibold text-navy ring-2 ring-slate-300 transition hover:ring-navy"
                      />
                    )}
                  </>
                ) : source?.original_url ? (
                  <>
                    {upcoming && (
                      <p className="mb-3 rounded-xl bg-teal-50 px-4 py-3 text-sm text-slate-800 ring-1 ring-teal-200" data-testid="upcoming-project">
                        <strong>Projet à venir :</strong> l&apos;appel d&apos;offres n&apos;est pas encore publié, il n&apos;y a donc rien à déposer pour l&apos;instant.
                        Ajoutez-le à vos favoris ou créez une alerte : vous serez prévenu dès sa publication.
                      </p>
                    )}
                    <a href={`/go/${o.id}`} target="_blank" rel="noopener noreferrer nofollow" className={buttonClasses({ full: true, size: "lg" })}>
                      Consulter l&apos;opportunité originale <ExternalLink className="size-4" aria-hidden />
                    </a>
                    <p className="mt-2 text-center text-xs text-slate-500">Ouvre le site source dans un nouvel onglet.</p>
                  </>
                ) : null}
                                  </>
                  }
                  footer={guided ? <OfferChoices
                      opportunityId={o.id}
                      signedIn={Boolean(session)}
                      hasCompany={Boolean(session?.activeCompany)}
                      started={Boolean(pipeline?.data)}
                      saved={Boolean(fav?.data)}
                      declined={prompt?.data?.answer === "NOT_FOR_ME"}
                      part="secondary"
                    /> : null}
                  middle={
                    <>
              {what && (
                <div className="mt-5 rounded-2xl bg-gradient-to-br from-sky to-white p-4 ring-1 ring-slate-200 sm:mt-6 sm:p-5" data-testid="offer-what">
                  <p className="text-xs font-bold tracking-wide text-teal-700 uppercase">Ce que cherche l&apos;acheteur</p>
                  <p className="mt-1.5 leading-relaxed text-navy sm:text-[17px]">{what}</p>
                  {offerDetail}
                </div>
              )}

              <ul className="mt-4 flex flex-wrap gap-2 text-sm">
                <li className={`inline-flex max-w-full items-start gap-1.5 rounded-2xl px-3 py-1.5 ring-1 ${days !== null && days >= 0 && days <= 5 ? "bg-rose-50 text-rose-800 ring-rose-200" : "bg-white text-slate-700 ring-slate-200"}`}>
                  <CalendarClock className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span className="min-w-0">
                    <span className="opacity-70">Date limite : </span>
                    <strong className="font-semibold">{o.response_deadline ? formatDate(o.response_deadline) : "voir l'annonce"}</strong>
                    {countdown && <span className="font-semibold opacity-80"> · {countdown}</span>}
                  </span>
                </li>
                {where && (
                  <li className="inline-flex max-w-full items-center gap-1.5 rounded-2xl bg-white px-3 py-1.5 text-slate-700 ring-1 ring-slate-200">
                    <MapPin className="size-4 shrink-0" aria-hidden />
                    <span className="font-semibold">{where}</span>
                  </li>
                )}
                {trade && (
                  <li className="inline-flex max-w-full items-center gap-1.5 rounded-2xl bg-white px-3 py-1.5 text-slate-700 ring-1 ring-slate-200">
                    <Tag className="size-4 shrink-0" aria-hidden />
                    <span className="font-semibold">{trade}</span>
                  </li>
                )}
              </ul>

                    </>
                  }
                />
              ) : (
                <>
              {what && (
                <div className="mt-5 rounded-2xl bg-gradient-to-br from-sky to-white p-4 ring-1 ring-slate-200 sm:mt-6 sm:p-5" data-testid="offer-what">
                  <p className="text-xs font-bold tracking-wide text-teal-700 uppercase">Ce que cherche l&apos;acheteur</p>
                  <p className="mt-1.5 leading-relaxed text-navy sm:text-[17px]">{what}</p>
                  {offerDetail}
                </div>
              )}

              <ul className="mt-4 flex flex-wrap gap-2 text-sm">
                <li className={`inline-flex max-w-full items-start gap-1.5 rounded-2xl px-3 py-1.5 ring-1 ${days !== null && days >= 0 && days <= 5 ? "bg-rose-50 text-rose-800 ring-rose-200" : "bg-white text-slate-700 ring-slate-200"}`}>
                  <CalendarClock className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span className="min-w-0">
                    <span className="opacity-70">Date limite : </span>
                    <strong className="font-semibold">{o.response_deadline ? formatDate(o.response_deadline) : "voir l'annonce"}</strong>
                    {countdown && <span className="font-semibold opacity-80"> · {countdown}</span>}
                  </span>
                </li>
                {where && (
                  <li className="inline-flex max-w-full items-center gap-1.5 rounded-2xl bg-white px-3 py-1.5 text-slate-700 ring-1 ring-slate-200">
                    <MapPin className="size-4 shrink-0" aria-hidden />
                    <span className="font-semibold">{where}</span>
                  </li>
                )}
                {trade && (
                  <li className="inline-flex max-w-full items-center gap-1.5 rounded-2xl bg-white px-3 py-1.5 text-slate-700 ring-1 ring-slate-200">
                    <Tag className="size-4 shrink-0" aria-hidden />
                    <span className="font-semibold">{trade}</span>
                  </li>
                )}
              </ul>

                  {guided && <CompatibilityTeaser signedIn={Boolean(session)} />}
                  <div className="mt-6">
                {guided ? (
                  <>
                    {o.type === "PUBLIC_TENDER" && (
                      <p className="mb-3 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700 ring-1 ring-slate-200" data-testid="how-to-apply">
                        <strong className="text-navy">Comment répondre :</strong> ce marché public se dépose sur le site de l&apos;acheteur, pas sur LinkPro.
                        Cliquez sur « Je postule à cette offre » : on vous guide pas à pas, puis on vous donne le lien pour déposer votre offre.
                      </p>
                    )}
                    <OfferChoices
                      free={allFree}
                      opportunityId={o.id}
                      signedIn={Boolean(session)}
                      hasCompany={Boolean(session?.activeCompany)}
                      started={Boolean(pipeline?.data)}
                      saved={Boolean(fav?.data)}
                      declined={prompt?.data?.answer === "NOT_FOR_ME"}
                    />
                    {source?.original_url && (
                      <OfficialLink
                        opportunityId={o.id}
                        started={Boolean(pipeline?.data)}
                        saved={Boolean(fav?.data)}
                        signedIn={Boolean(session)}
                        applyHref={!session ? `/inscription?suite=${encodeURIComponent(`/opportunites/${o.id}`)}` : !session.activeCompany ? "/onboarding/entreprise" : `/dashboard/candidatures/${o.id}`}
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-base font-semibold text-navy ring-2 ring-slate-300 transition hover:ring-navy"
                      />
                    )}
                  </>
                ) : source?.original_url ? (
                  <>
                    {upcoming && (
                      <p className="mb-3 rounded-xl bg-teal-50 px-4 py-3 text-sm text-slate-800 ring-1 ring-teal-200" data-testid="upcoming-project">
                        <strong>Projet à venir :</strong> l&apos;appel d&apos;offres n&apos;est pas encore publié, il n&apos;y a donc rien à déposer pour l&apos;instant.
                        Ajoutez-le à vos favoris ou créez une alerte : vous serez prévenu dès sa publication.
                      </p>
                    )}
                    <a href={`/go/${o.id}`} target="_blank" rel="noopener noreferrer nofollow" className={buttonClasses({ full: true, size: "lg" })}>
                      Consulter l&apos;opportunité originale <ExternalLink className="size-4" aria-hidden />
                    </a>
                    <p className="mt-2 text-center text-xs text-slate-500">Ouvre le site source dans un nouvel onglet.</p>
                  </>
                ) : null}
                                </div>
                </>
              )}
            </article>

            {official.length > 0 && (
              <details className="group mt-4 rounded-2xl bg-white shadow-sm ring-1 ring-slate-200" data-testid="official-text">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 font-semibold text-navy [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-2">
                    <FileText className="size-4 text-teal-700" aria-hidden /> Lire le texte de l&apos;annonce
                  </span>
                  <ChevronDown className="size-4 text-slate-400 transition group-open:rotate-180" aria-hidden />
                </summary>
                <div className="space-y-5 border-t border-slate-100 px-5 py-5 text-[15px] leading-7 text-slate-700">
                  {official.map((x) => (
                    <div key={x.title}>
                      <p className="mb-1 text-sm font-bold text-navy">{x.title}</p>
                      <p className="whitespace-pre-line">{x.text}</p>
                    </div>
                  ))}
                </div>
              </details>
            )}

            <div className="mt-4 rounded-2xl bg-white p-5 text-sm shadow-sm ring-1 ring-slate-200">
              <p className="text-slate-600">
                Cette opportunité est issue d&apos;une source externe : l&apos;annonce officielle fait foi. LinkProB2B n&apos;est pas l&apos;organisme qui publie ce marché.
              </p>
              <p className="mt-2 text-xs text-slate-500">
                {[
                  `Source : ${source?.external_source?.name ?? "source externe"}`,
                  source?.external_id ? `réf. ${source.external_id}` : null,
                  source?.source_published_at ? `publiée le ${formatDate(source.source_published_at)}` : null,
                  source?.last_verified_at ? `vérifiée le ${formatDate(source.last_verified_at)}` : null,
                  source?.external_source?.license ?? null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {source?.external_source?.attribution && <p className="mt-1 text-xs text-slate-500">{source.external_source.attribution}</p>}
              {otherSources.length > 0 && (
                <p className="mt-1 text-xs text-slate-500">
                  Également publiée sur : {otherSources.map((s) => `${s.external_source?.name ?? "source"}${s.external_id ? ` (réf. ${s.external_id})` : ""}`).join(", ")}
                </p>
              )}
              {source?.verification_status === "UNVERIFIABLE" && (
                <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-rose-700">
                  <ShieldAlert className="size-4" aria-hidden /> Cette annonce n&apos;a pas pu être vérifiée récemment sur la source.
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-4">
                {!guided && <FavoriteButton target="opportunity" id={o.id} initial={Boolean(fav?.data)} signedIn={Boolean(session)} subtle />}
                {isOpen && o.response_deadline && (
                  <a href={`/api/opportunites/${o.id}/agenda`} download className="inline-flex items-center gap-1.5 font-semibold text-slate-500 transition hover:text-teal-700" data-testid="deadline-calendar">
                    <CalendarClock className="size-4" aria-hidden /> Ajouter la date limite à mon agenda
                  </a>
                )}
                {o.external_buyer_name && (
                  <a href={buyerRegistryUrl(o.external_buyer_name)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-slate-500 transition hover:text-teal-700">
                    <Landmark className="size-4" aria-hidden /> Fiche officielle de l&apos;acheteur
                  </a>
                )}
                <ReportButton targetType="OPPORTUNITY" targetId={o.id} signedIn={Boolean(session)} label="Signaler cette opportunité" />
              </div>
              {isOpen && o.visibility === "PUBLIC" && !o.is_demo && (
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <ShareLinks url={`${siteUrl()}/opportunites/${o.id}`} title={o.title} label="Partager à un collègue ou un partenaire" />
                </div>
              )}
            </div>
          </div>
          <div className="mt-6 flex justify-center">
            <ContactTeamButton context={o.title} />
          </div>
          <SimilarOpportunities
            id={o.id}
            sector={o.sector_slug}
            department={o.department_code}
            region={o.region}
            signedIn={Boolean(session)}
            morePath={crumbs.at(-1)?.path ?? "/opportunites"}
            moreLabel={leadLabel}
          />
          <PartnersBlock sector={o.sector_slug} department={o.department_code} external />
        </div>
      </div>
    );
  }

  return (
    <div className="bg-slate-50/60">
      <div className="container-page py-6 sm:py-10">
        {/* Inscrit sans fiche entreprise (plus de la moitié des nouveaux inscrits) : métier et ville en 30 s, retour ici ensuite */}
        {session && session.memberships.length === 0 && <CompanySetupBanner openCount={0} suite={`/opportunites/${o.id}`} />}
        <JsonLd
          data={breadcrumbLd([...crumbs, { name: o.title, path: `/opportunites/${o.id}` }])}
        />
        <nav aria-label="Fil d'Ariane" className="mb-4 text-sm text-slate-500">
          {crumbs.map((c, i) => (
            <span key={c.path}>
              {i > 0 && " / "}
              <Link href={c.path} className="hover:underline">
                {c.name}
              </Link>
            </span>
          ))}
        </nav>

        {effectiveStatus === "EXPIRED" && (
          <Notice tone="warning" title="EXPIRÉE" className="mb-6">
            La date limite de cette opportunité est dépassée : elle n&apos;est plus active. Elle reste consultable pour information.{" "}
            <Link href={`/opportunites${o.sector_slug ? `/${o.sector_slug}` : ""}`} className="font-semibold underline">
              Voir les opportunités ouvertes
            </Link>
          </Notice>
        )}
        {typeof sp.erreur === "string" && (
          <Notice tone="error" className="mb-6" title="Pièces jointes">
            {sp.erreur}
          </Notice>
        )}
        {sp.reponse === "envoyee" && (
          <Notice tone="success" title="Réponse envoyée" className="mb-6">
            Le demandeur a été notifié. Suivez l&apos;avancement dans{" "}
            <Link href="/dashboard/opportunites?onglet=reponses" className="font-semibold underline">
              vos réponses
            </Link>
            .
          </Notice>
        )}
        {o.is_demo && (
          <Notice tone="warning" className="mb-6">
            {DEMO_NOTICE}
          </Notice>
        )}
        {!isOpen && (isOwner || session?.isStaff) && ["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "REJECTED", "SUSPENDED", "PAUSED"].includes(o.status) && (
          <Notice tone="info" className="mb-6" title="Aperçu non public">
            Cette opportunité n&apos;est visible que par votre entreprise et la modération (statut : <StatusBadge kind="opportunity" status={o.status} />).
          </Notice>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_22rem]">
          <article className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm [overflow-wrap:anywhere] sm:p-8">
            <div className="flex items-start gap-4">
              <SectorVisual sector={o.sector_slug} priority className="size-12 shrink-0 rounded-xl sm:size-14" />
              <div className="min-w-0 flex-1">
                {/* Provenance toujours indiquée : externe (avec la source) ou besoin publié par un membre */}
                <p data-testid="origin" className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  <Building2 className="size-3.5 text-teal-700" aria-hidden />
                  <span className="text-teal-700">Besoin publié sur LinkProB2B</span>
                  {o.type !== "EXTERNAL_OPPORTUNITY" && (
                    <>
                      <span aria-hidden>·</span>
                      <span>{OPPORTUNITY_TYPE_LABELS[o.type]}</span>
                    </>
                  )}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <StatusBadge kind="opportunity" status={effectiveStatus} />
                  {o.visibility === "MEMBERS_ONLY" && (
                    <Badge tone="slate" icon={<Lock className="size-3" aria-hidden />}>
                      Réservée aux membres
                    </Badge>
                  )}
                  {o.is_demo && <DemoBadge />}
                </div>
              </div>
            </div>
            <h1 className="mt-5 text-xl leading-snug font-semibold tracking-tight text-navy [overflow-wrap:anywhere] sm:text-2xl lg:text-[1.75rem]">{offerTitle(o.title)}</h1>
            {fit.length > 0 && (
              <p className="mt-3 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-teal-800" data-testid="fit-reasons">
                <Sparkles className="size-4 text-teal-600" aria-hidden /> Pourquoi cette offre vous concerne :
                {fit.map((r) => (
                  <span key={r} className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs ring-1 ring-teal/30">
                    {r}
                  </span>
                ))}
              </p>
            )}

            {company ? (
              <Link href={`/entreprises/${company.slug}`} className="mt-3 inline-flex items-center gap-3 rounded-xl hover:bg-sky sm:pr-3">
                <CompanyLogo name={company.name} path={company.logo_path} size={40} />
                <span>
                  <span className="flex items-center gap-1 font-semibold text-navy">
                    {company.name}
                    {company.verified_at && <BadgeCheck className="size-4 text-teal-600" aria-label="Entreprise vérifiée" />}
                  </span>
                  <span className="block text-xs text-slate-500">{company.verified_at ? "Entreprise vérifiée par LinkProB2B" : "Entreprise non vérifiée"}</span>
                </span>
              </Link>
            ) : null}

            <dl className="mt-6 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 text-sm sm:grid-cols-2">
              <Fact icon={MapPin} label="Localisation" value={[(await getLocationLabel())(o.city, o.department_code), o.region && `— ${o.region}`].filter(Boolean).join(" ") || "—"} />
              <Fact icon={Tag} label="Secteur" value={sectorLabel(o.sector_slug, await getSectorLabels())} />
              <Fact icon={CalendarDays} label="Publication" value={formatDate(o.published_at)} />
              <Fact icon={CalendarClock} label="Échéance" value={o.response_deadline ? `${formatDateTime(o.response_deadline)}${countdown ? ` (${countdown})` : ""}` : "Non précisée"} />
              {!external && <Fact icon={Wallet} label="Budget" value={budget ?? (o.budget_visible ? "Non précisé" : "Non communiqué")} />}
              {!external && o.max_suppliers && <Fact icon={Users} label="Fournisseurs souhaités" value={String(o.max_suppliers)} />}
              {o.start_date && <Fact icon={CalendarDays} label="Démarrage souhaité" value={formatDate(o.start_date)} />}
              {o.target_company_size && <Fact icon={Users} label="Taille de fournisseur visée" value={COMPANY_SIZE_LABELS[o.target_company_size]} />}
            </dl>

            <p className="mt-4 flex items-start gap-2 text-xs text-slate-500">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {OPPORTUNITY_TYPE_HELP[o.type]}
            </p>

            {o.summary && <p className="mt-6 text-lg text-navy">{o.summary}</p>}
            <Section title="Description">
              <p className="whitespace-pre-line">{o.description}</p>
            </Section>
            {o.services && (
              <Section title="Prestations attendues">
                <p className="whitespace-pre-line">{o.services}</p>
              </Section>
            )}
            {o.skills.length > 0 && (
              <Section title="Compétences recherchées">
                <ul className="flex flex-wrap gap-2">
                  {o.skills.map((s) => (
                    <li key={s}>
                      <Badge tone="sky">{s}</Badge>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
            {o.constraints && (
              <Section title="Contraintes">
                <p className="whitespace-pre-line">{o.constraints}</p>
              </Section>
            )}
            {o.criteria && (
              <Section title="Critères de sélection">
                <p className="whitespace-pre-line">{o.criteria}</p>
              </Section>
            )}

            {(
              <Section title="Documents">
                {!session ? (
                  <p className="flex items-center gap-2 text-sm text-slate-600">
                    <Lock className="size-4" aria-hidden /> Les documents sont accessibles aux membres connectés.{" "}
                    <Link className="font-semibold text-teal-700 underline" href={`/connexion?suite=/opportunites/${o.id}`}>
                      Se connecter
                    </Link>
                  </p>
                ) : o.documents.length === 0 ? (
                  <p className="text-sm text-slate-500">Aucun document joint.</p>
                ) : (
                  <ul className="space-y-2">
                    {o.documents.map((d) => (
                      <li key={d.id}>
                        <a href={`/api/fichiers/opportunite/${d.id}`} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:border-teal hover:bg-teal-50">
                          <FileText className="size-4 text-teal-700" aria-hidden />
                          <span className="flex-1 truncate font-medium text-navy">{d.file_name}</span>
                          <span className="text-xs text-slate-500">{formatBytes(d.size_bytes)}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs text-slate-500">
              <span className="flex items-center gap-1">
                <Eye className="size-3.5" aria-hidden />
                Provenance :{" "}
                besoin publié sur LinkProB2B
              </span>
              <ReportButton targetType="OPPORTUNITY" targetId={o.id} signedIn={Boolean(session)} label="Signaler cette opportunité" />
            </div>
          </article>

          <aside className="min-w-0 space-y-4 [overflow-wrap:anywhere] lg:sticky lg:top-20 lg:self-start">
            {(
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="mb-4 font-heading text-lg font-bold text-navy">Besoin publié sur LinkProB2B</p>
                <InterestPanel
                  opportunityId={o.id}
                  open={isOpen}
                  closedReason={closedReason}
                  signedIn={Boolean(session)}
                  hasCompany={Boolean(session?.activeCompany)}
                  isOwner={isOwner}
                  interest={interest?.data ?? null}
                  proposal={proposal?.data ?? null}
                  inPipeline={Boolean(pipeline?.data)}
                  openMessage={sp.message === "1"}
                />
              </div>
            )}
            <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <FavoriteButton target="opportunity" id={o.id} initial={Boolean(fav?.data)} signedIn={Boolean(session)} />
              {isOpen && o.response_deadline && (
                <a href={`/api/opportunites/${o.id}/agenda`} download className={buttonClasses({ variant: "outline", full: true })} data-testid="deadline-calendar">
                  <CalendarClock className="size-4" aria-hidden /> Ajouter l&apos;échéance à mon agenda
                </a>
              )}
            </div>
            {showLeadForm && (
              <AlertLeadForm
                compact
                label={leadLabel}
                sector={o.sector_slug}
                department={o.department_code}
                region={o.region}
                opportunityId={o.id}
                path={`/opportunites/${o.id}`}
              />
            )}
            {isOpen && o.visibility === "PUBLIC" && !o.is_demo && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <ShareLinks url={`${siteUrl()}/opportunites/${o.id}`} title={o.title} needId={o.id} label="Faire connaître ce besoin" />
              </div>
            )}
            <div className="flex justify-center">
              <ContactTeamButton context={o.title} />
            </div>
          </aside>
        </div>
        <SimilarOpportunities
          id={o.id}
          sector={o.sector_slug}
          department={o.department_code}
          region={o.region}
          signedIn={Boolean(session)}
          morePath={crumbs.at(-1)?.path ?? "/opportunites"}
          moreLabel={leadLabel}
        />
        <PartnersBlock sector={o.sector_slug} department={o.department_code} external={false} />
      </div>
    </div>
  );
}

/**
 * Entreprises du même secteur (annuaire public) : prestataires et partenaires
 * potentiels pour cette opportunité — de préférence dans le même département.
 */
async function PartnersBlock({ sector, department, external }: { sector: string | null; department: string | null; external: boolean }) {
  if (!sector) return null;
  const labels = await getSectorLabels();
  const local = department ? await searchCompanies(parseCompanyFilters({ secteur: sector, departement: department }), 4) : { rows: [] };
  const rows = local.rows.length >= 2 ? local.rows : (await searchCompanies(parseCompanyFilters({ secteur: sector }), 4)).rows;
  return (
    <section className="mt-12" aria-labelledby="partenaires">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="partenaires" className="text-xl font-bold">
            Trouver des partenaires
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {external
              ? "Entreprises du même secteur inscrites sur LinkProB2B : sous-traitants, co-traitants ou partenaires pour répondre à plusieurs."
              : "Entreprises inscrites sur LinkProB2B dont l'activité correspond à ce besoin."}
          </p>
        </div>
        <Link href={`/entreprises/${sector}`} className={buttonClasses({ variant: "outline", size: "sm", className: "min-h-9 h-auto! max-w-full py-1.5 text-left whitespace-normal!" })}>
          Voir les entreprises — {sectorLabel(sector, labels)}
        </Link>
      </div>
      <div className="mt-4">
        <CampaignCompanies sector={sector} title="Entreprises disponibles dans ce métier" />
      </div>
      {rows.length > 0 ? (
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {rows.slice(0, 4).map((c) => (
            <CompanyCard key={c.id} c={c} />
          ))}
        </div>
      ) : (
        <p className="mt-4 rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600">
          Aucune entreprise de ce secteur n&apos;est encore inscrite dans l&apos;annuaire. Vous proposez ce type de prestation ?{" "}
          <Link href="/inscription" className="font-semibold text-teal-700 underline">
            Créez votre profil
          </Link>{" "}
          pour être visible des acheteurs et des partenaires.
        </p>
      )}
    </section>
  );
}

/** Opportunités ouvertes du même secteur : d'abord le même département, puis la région, puis la France. */
async function SimilarOpportunities({
  id,
  sector,
  department,
  region,
  signedIn,
  morePath,
  moreLabel,
  compact = false,
}: {
  id: string;
  sector: string | null;
  department: string | null;
  region: string | null;
  signedIn: boolean;
  morePath: string;
  moreLabel: string;
  /** Page d'accès (sans compte) : simple liste de liens (titre, lieu, date limite), sans résumé */
  compact?: boolean;
}) {
  if (!sector) return null;
  const base = { p_sector: sector, p_status: "OPEN", p_sort: "recent", p_limit: 7, p_include_demo: await showDemoData() };
  const seen = new Set([id]);
  const rows: NonNullable<Awaited<ReturnType<typeof visitorRpc<"search_opportunities">>>["data"]> = [];
  for (const scope of [department ? { p_department: department } : null, region ? { p_region: region } : null, {}]) {
    if (!scope || rows.length >= 6) continue;
    // Résultat public en cache (visiteurs anonymes, robots) : pas de nouvelle recherche à chaque fiche vue
    const { data } = await visitorRpc("search_opportunities", { ...base, ...scope });
    for (const r of data ?? []) {
      if (seen.has(r.id) || rows.length >= 6) continue;
      seen.add(r.id);
      rows.push(r);
    }
  }
  if (rows.length === 0) return null;
  if (compact)
    return (
      <section className="mt-10 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm" aria-labelledby="similaires">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h2 id="similaires" className="text-lg font-bold">
            Autres opportunités {moreLabel}
          </h2>
          <Link href={morePath} className="text-sm font-semibold text-teal-700 underline">
            Voir toutes les offres
          </Link>
        </div>
        <ul className="divide-y divide-slate-100">
          {rows.map((r) => (
            <li key={r.id} className="py-3">
              <Link href={`/opportunites/${r.id}`} className="font-semibold text-navy [overflow-wrap:anywhere] hover:underline">
                {r.title}
              </Link>
              <p className="mt-0.5 text-sm text-slate-500">
                {[r.city, r.response_deadline ? `date limite ${formatDate(r.response_deadline)}` : null].filter(Boolean).join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <section className="mt-12" aria-labelledby="similaires">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <h2 id="similaires" className="text-xl font-bold">
          Opportunités similaires
        </h2>
        <Link href={morePath} className="text-sm font-semibold text-teal-700 underline">
          Tous les marchés {moreLabel}
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {rows.map((r) => (
          <OpportunityCard key={r.id} o={r} headingLevel={3} />
        ))}
      </div>
      {!signedIn && (
        <div className="mt-6 flex flex-col items-start gap-3 rounded-2xl bg-sky p-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-semibold text-navy">Vous recherchez des opportunités similaires ? Créez votre compte LinkProB2B.</p>
          <Link href={`/inscription?suite=${encodeURIComponent(`/opportunites/${id}`)}`} className={buttonClasses()}>
            Créer mon compte gratuitement
          </Link>
        </div>
      )}
    </section>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof MapPin; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3 bg-white px-4 py-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-slate-400" aria-hidden />
      <div className="min-w-0">
        <dt className="text-xs text-slate-500">{label}</dt>
        <dd className="mt-0.5 font-medium text-navy">{value}</dd>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-lg font-bold">{title}</h2>
      <div className="text-[15px] leading-7 text-slate-700">{children}</div>
    </section>
  );
}
