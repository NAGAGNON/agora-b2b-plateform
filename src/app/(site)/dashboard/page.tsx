import { plural } from "@/lib/plural";
import { createAdminClient } from "@/lib/supabase/admin";
import { mainSector } from "@/lib/sector-families";
import { ContactTeamButton } from "@/components/contact-team-button";
import Link from "next/link";
import { subcontractAnnounceActive } from "@/lib/sector-families";
import { SubcontractAnnounce } from "@/components/dashboard/subcontract-announce";
import { CampaignReturnsCard } from "@/components/visibility/campaign-returns-gate";
import { GiftCard } from "@/components/dashboard/gift-card";
import { giftWaiting } from "@/lib/gifts";
import { TeamCard } from "@/components/dashboard/team-card";
import { ArrowRight, BellRing, Briefcase, Megaphone, FileStack, Handshake, Heart, Inbox, Send, Sparkles, Users } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { MemberProofCompact } from "@/components/home/member-proof";
import { FeedbackPrompt, SatisfactionAsk } from "@/components/dashboard/feedback-prompt";
import { PioneerBadge } from "@/components/dashboard/pioneer-badge";
import { DashboardProspection } from "@/components/prospection/dashboard-prospection";
import { SirenPrompt } from "@/components/dashboard/siren-prompt";
import { TrialInvite } from "@/components/dashboard/trial-invite";
import { LaunchFounderNote } from "@/components/dashboard/launch-founder-note";
import { PreciseAlertPrompt } from "@/components/dashboard/precise-alert-prompt";
import { createClient } from "@/lib/supabase/server";
import { DashboardCard, Card, CardHeader } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { Notice } from "@/components/ui/notice";
import { StatusBadge } from "@/components/ui/status-badge";
import { RecommendationList } from "@/components/dashboard/recommendations";
import { GettingStarted } from "@/components/dashboard/getting-started";
import { NextActions } from "@/components/dashboard/next-actions";
import { SinceLastVisit } from "@/components/dashboard/since-last-visit";
import { DashboardHero } from "@/components/dashboard/dashboard-hero";
import { QuickTiles } from "@/components/dashboard/quick-tiles";
import { PartnerLeadsCard } from "@/components/dashboard/partner-leads-card";
import { getMemberCompanies, getPlatformStats, getSectorLabels, liveStats, showDemoData } from "@/lib/queries/platform";
import { PIPELINE_STAGES, type PipelineStage } from "@/lib/constants";
import { formatMoney, relativeTime } from "@/lib/format";

export const metadata = { title: "Tableau de bord" };

/** Heure courante (hors rendu pur). */
const nowMs = () => Date.now();

/** Début de la visite précédente : la dernière activité si elle date de plus de 30 min, sinon celle d'avant. */
function previousVisit(p: { last_seen_at: string | null; previous_visit_at: string | null }, now: number) {
  if (p.last_seen_at && now - new Date(p.last_seen_at).getTime() > 30 * 60_000) return p.last_seen_at;
  return p.previous_visit_at;
}

export default async function DashboardPage(props: PageProps<"/dashboard">) {
  const sectorLabels = await getSectorLabels();
  const session = await requireSession("/dashboard");
  const sp = await props.searchParams;
  const company = session.activeCompany?.company;

  if (!company) {
    return (
      <EmptyState
        icon={<Users className="size-6" aria-hidden />}
        title="Voyez les offres faites pour votre entreprise"
        description="Indiquez votre métier et votre ville (30 secondes) : les offres sont triées pour vous, avec la raison de chaque recommandation, et les nouvelles arrivent par e-mail."
        action={<ButtonLink href="/onboarding/entreprise">Compléter mon profil en 30 secondes</ButtonLink>}
      />
    );
  }

  const supabase = await createClient();
  const cid = company.id;
  const supplier = company.kind !== "BUYER";
  const buyer = company.kind !== "SUPPLIER";

  const [{ data: prof }, { data: comp }] = await Promise.all([
    supabase.from("company_profiles").select("description, sectors, skills").eq("company_id", cid).maybeSingle(),
    supabase.from("companies").select("city, department_code").eq("id", cid).maybeSingle(),
  ]);
  const missing = [
    !prof?.sectors?.length && "vos secteurs d'activité",
    !(comp?.city || comp?.department_code) && "votre localisation",
    !prof?.skills?.length && "vos compétences et services (mots-clés)",
    !(prof?.description && prof.description.length >= 30) && "une description de l'entreprise",
  ].filter(Boolean) as string[];

  const { data: veille } = await supabase.from("veille_preferences").select("frequency, consent_at").eq("user_id", session.userId).maybeSingle();
  const veilleOn = veille ? veille.frequency !== "NONE" && (Boolean(veille.consent_at) || session.profile.marketing_consent) : session.profile.marketing_consent;
  const [recommended, favs, alerts, interests, proposals, pipeline, myOpps, receivedInterests, receivedProposals, latestProposals] = await Promise.all([
    supplier ? supabase.rpc("recommended_opportunities", { p_company_id: cid, p_limit: 5, p_include_demo: await showDemoData() }) : null,
    supabase.from("favorites").select("id", { count: "exact", head: true }).eq("user_id", session.userId),
    supabase.from("alerts").select("id", { count: "exact", head: true }).eq("user_id", session.userId).eq("is_active", true),
    supabase.from("interests").select("id", { count: "exact", head: true }).eq("company_id", cid).neq("status", "WITHDRAWN"),
    supabase.from("proposals").select("id", { count: "exact", head: true }).eq("company_id", cid).neq("status", "WITHDRAWN"),
    supabase.from("pipeline_items").select("stage").eq("company_id", cid),
    buyer ? supabase.from("opportunities").select("id, title, type, status, response_deadline").eq("company_id", cid).order("updated_at", { ascending: false }) : null,
    buyer
      ? supabase.from("interests").select("id, opportunity:opportunities!inner(company_id)", { count: "exact", head: true }).eq("opportunity.company_id", cid).neq("status", "WITHDRAWN")
      : null,
    buyer
      ? supabase.from("proposals").select("id, opportunity:opportunities!proposals_opportunity_id_fkey!inner(company_id)", { count: "exact", head: true }).eq("opportunity.company_id", cid).neq("status", "WITHDRAWN")
      : null,
    buyer
      ? supabase
          .from("proposals")
          .select("id, status, price_amount, submitted_at, company:companies(name), opportunity:opportunities!proposals_opportunity_id_fkey!inner(id, title, company_id)")
          .eq("opportunity.company_id", cid)
          .neq("status", "WITHDRAWN")
          .order("submitted_at", { ascending: false })
          .limit(5)
      : null,
  ]);

  const stageCounts = Object.fromEntries(PIPELINE_STAGES.map((s) => [s.stage, 0])) as Record<PipelineStage, number>;
  for (const p of pipeline.data ?? []) stageCounts[p.stage]++;
  const opps = myOpps?.data ?? [];
  const now = new Date();
  const active = opps.filter((o) => o.status === "PUBLISHED" && (!o.response_deadline || new Date(o.response_deadline) > now));
  const consultations = active.filter((o) => o.type !== "NEED");
  const pending = opps.filter((o) => ["PENDING_REVIEW", "CHANGES_REQUESTED", "DRAFT"].includes(o.status));
  const finished = opps.filter((o) => ["CLOSED", "EXPIRED"].includes(o.status) || (o.status === "PUBLISHED" && o.response_deadline && new Date(o.response_deadline) <= now));

  // Communauté en direct (chiffres réels) : le membre voit le site grandir à chaque visite
  const [platform, memberCompanies] = await Promise.all([getPlatformStats().catch(() => null), getMemberCompanies(12).catch(() => [])]);
  const live = liveStats(platform);
  // Cadeau de Noël pas encore ouvert : simple rappel, jamais une fenêtre
  const gift = await giftWaiting(createAdminClient(), "noel", company.id).catch(() => false);
  return (
    <div className="space-y-10">
      <CampaignReturnsCard />
      {gift && <GiftCard company={company.name} />}
      <PartnerLeadsCard companyId={company.id} />
      {subcontractAnnounceActive() && <SubcontractAnnounce />}
      {sp.bienvenue && (
        <Notice tone="success" title="Bienvenue sur LinkProB2B !">
          Votre entreprise est créée. Complétez son profil pour apparaître dans l&apos;annuaire et recevoir des recommandations pertinentes.{" "}
          <Link href="/dashboard/entreprise" className="font-semibold underline">
            Compléter le profil
          </Link>
        </Notice>
      )}
      {missing.length > 0 && !sp.bienvenue && (
        <Notice tone="info" title="Complétez votre profil pour recevoir des opportunités adaptées à votre activité">
          Il manque : {missing.join(", ")}. Ces informations servent aux recommandations, aux alertes et à votre visibilité dans l&apos;annuaire.{" "}
          <Link href="/dashboard/entreprise" className="font-semibold underline">
            Compléter mon profil
          </Link>
        </Notice>
      )}
      {sp.refus === "admin" && <Notice tone="error">Accès refusé : cet espace est réservé à l&apos;administration.</Notice>}

      <DashboardHero
        firstName={(session.profile.full_name ?? "").trim().split(/\s+/)[0] ?? ""}
        company={{ name: company.name, logo_path: company.logo_path ?? null }}
        sector={mainSector(prof?.sectors)}
        now={nowMs()}
        chips={[
          ...(supplier && (recommended?.data?.length ?? 0) > 0 ? [{ label: "Des offres correspondent à votre activité", href: "/dashboard/recommandations" }] : []),
          ...((pipeline.data?.length ?? 0) > 0 ? [{ label: `${pipeline.data!.length} opportunité${pipeline.data!.length > 1 ? "s" : ""} dans votre pipeline`, href: "/dashboard/pipeline" }] : []),
          ...(veilleOn ? [{ label: "Veille par e-mail active", href: "/dashboard/veille" }] : []),
        ]}
      />
      {/* Nouveau membre : les premiers pas d'abord (le bloc disparaît quand tout est fait) */}
      <GettingStarted
        steps={[
          { done: missing.length === 0, label: "Compléter le profil de l'entreprise", hint: "Secteurs, zone, compétences : la base de vos recommandations.", href: "/dashboard/entreprise", cta: "Compléter le profil" },
          { done: Boolean(company.logo_path), label: "Ajouter le logo de l'entreprise", hint: "Il s'affiche sur votre fiche, dans l'annuaire et sur vos opportunités.", href: "/dashboard/entreprise#logo", cta: "Ajouter mon logo" },
          { done: (alerts.count ?? 0) > 0, label: "Créer une alerte", hint: "Soyez prévenu dès qu'une opportunité correspond à vos critères.", href: "/dashboard/alertes", cta: "Créer une alerte" },
          { done: veilleOn, label: "Recevoir la veille par e-mail", hint: "Une sélection le lundi et le vendredi, ou chaque jour si vous préférez.", href: "/dashboard/veille", cta: "Choisir ma veille" },
          { done: (favs.count ?? 0) > 0, label: "Enregistrer une première opportunité", hint: "Ajoutez en favori les offres à suivre pour les retrouver ici.", href: supplier ? "/dashboard/recommandations" : "/opportunites", cta: "Voir les opportunités" },
        ]}
      />
      {/* À faire maintenant : une seule chose en premier (actions en attente, nouveautés depuis la visite) */}
      <NextActions companyId={cid} userId={session.userId} buyer={buyer} supplier={supplier} now={nowMs()} />
      <SinceLastVisit userId={session.userId} companyId={cid} supplier={supplier} since={previousVisit(session.profile, nowMs())} now={nowMs()} includeDemo={await showDemoData()} />
      <LaunchFounderNote userId={session.userId} now={nowMs()} />
      <SirenPrompt companyId={cid} />
      <DashboardProspection companyId={cid} />
      <QuickTiles
        tiles={[
          supplier
            ? { href: "/dashboard/recommandations", title: "Offres pour moi", text: "Triées selon votre métier et votre zone.", image: "/images/illustrations/ordinateurs.webp" }
            : { href: "/opportunites", title: "Opportunités", text: "Appels d'offres et besoins en cours.", image: "/images/illustrations/ordinateurs.webp" },
          { href: "/dashboard/candidatures", title: "Mes candidatures", text: "Vos réponses, étape par étape.", image: "/images/illustrations/tableau-de-bord.webp" },
          { href: "/dashboard/opportunites", title: "Mes besoins", text: "Publiez et suivez les réponses reçues.", image: "/images/illustrations/reunion.webp" },
          { href: "/dashboard/visibilite", title: "Ma visibilité", text: "On présente votre entreprise pour vous.", image: "/images/illustrations/poignee-de-main.webp" },
        ]}
      />

      {supplier && (
        <section aria-labelledby="fournisseur" className="space-y-5">
          <h2 id="fournisseur" className="flex items-center gap-3 text-xl font-bold">
            <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-navy to-navy-900 text-teal-300 shadow-md" aria-hidden>
              <Briefcase className="size-4" />
            </span>
            Offres pour vous
          </h2>
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Sparkles className="size-5 text-teal-600" aria-hidden /> Opportunités correspondant à votre activité
                </span>
              }
              description="Selon les secteurs, la localisation et les compétences de votre profil."
            />
            {recommended?.data && recommended.data.length > 0 ? (
              <>
                <RecommendationList items={recommended.data} sectorLabels={sectorLabels} />
                <div className="border-t border-slate-100 px-5 py-3 text-right">
                  <Link href="/dashboard/recommandations" className="text-sm font-semibold text-teal-700 hover:underline">
                    Toutes les recommandations et le barème →
                  </Link>
                </div>
              </>
            ) : (
              <p className="px-5 py-6 text-sm text-slate-500">
                Aucune recommandation pour le moment. Renseignez vos secteurs et compétences dans{" "}
                <Link href="/dashboard/entreprise" className="font-semibold text-teal-700 underline">
                  le profil de l&apos;entreprise
                </Link>{" "}
                et créez une{" "}
                <Link href="/dashboard/alertes" className="font-semibold text-teal-700 underline">
                  alerte
                </Link>
                .
              </p>
            )}
          </Card>
        </section>
      )}

      {buyer && (
        <section aria-labelledby="demandeur" className="space-y-5">
          <h2 id="demandeur" className="flex items-center gap-3 text-xl font-bold">
            <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-navy to-navy-900 text-teal-300 shadow-md" aria-hidden>
              <Megaphone className="size-4" />
            </span>
            Espace demandeur
          </h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <DashboardCard animate label="Besoins actifs" value={active.length} href="/dashboard/opportunites" icon={<FileStack className="size-5" aria-hidden />} />
            <DashboardCard animate label="Consultations en cours" value={consultations.length} href="/dashboard/opportunites" />
            <DashboardCard animate label="Fournisseurs intéressés" value={receivedInterests?.count ?? 0} icon={<Users className="size-5" aria-hidden />} />
            <DashboardCard animate label="Réponses reçues" value={receivedProposals?.count ?? 0} icon={<Inbox className="size-5" aria-hidden />} />
            <DashboardCard animate label="Terminées" value={finished.length} href="/dashboard/opportunites?statut=terminees" />
          </div>
          {pending.length > 0 && (
            <Notice tone="info">
              {plural(pending.length, "publication")} en brouillon ou en attente de validation.{" "}
              <Link href="/dashboard/opportunites" className="font-semibold underline">
                Voir mes publications
              </Link>
            </Notice>
          )}
          <Card>
            <CardHeader title="Dernières réponses reçues" />
            {latestProposals?.data && latestProposals.data.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {latestProposals.data.map((p) => {
                  const opp = Array.isArray(p.opportunity) ? p.opportunity[0] : p.opportunity;
                  const comp = Array.isArray(p.company) ? p.company[0] : p.company;
                  return (
                    <li key={p.id} className="flex flex-col gap-1 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <Link href={`/dashboard/opportunites/${opp?.id}`} className="font-semibold text-navy hover:text-teal-700">
                          {comp?.name ?? "Fournisseur"}
                        </Link>
                        <p className="truncate text-sm text-slate-500">{opp?.title}</p>
                      </div>
                      <div className="flex items-center gap-3 text-sm">
                        {p.price_amount != null && <span className="font-semibold text-navy">{formatMoney(p.price_amount)}</span>}
                        <StatusBadge kind="proposal" status={p.status} />
                        <span className="text-xs text-slate-500">{relativeTime(p.submitted_at)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="px-5 py-6 text-sm text-slate-500">
                Aucune réponse reçue pour le moment.{" "}
                <Link href="/publier" className="inline-flex items-center gap-1 font-semibold text-teal-700 underline">
                  Publier un besoin <ArrowRight className="size-3" aria-hidden />
                </Link>
              </div>
            )}
          </Card>
        </section>
      )}
      <details className="group rounded-3xl bg-white shadow-sm ring-1 ring-slate-200" data-testid="dashboard-more">
        <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 font-semibold text-navy [&::-webkit-details-marker]:hidden">
          Plus de détails : équipe, alertes, chiffres
          <span className="text-sm text-teal-700 group-open:hidden">Afficher</span>
        </summary>
        <div className="space-y-8 border-t border-slate-100 p-5">
          <PioneerBadge userId={session.userId} now={nowMs()} />
          <TrialInvite userId={session.userId} companyId={cid} />
          {supplier && <PreciseAlertPrompt userId={session.userId} />}
          <TeamCard companyId={cid} isAdmin={session.activeCompany?.role === "COMPANY_ADMIN"} />
          {supplier && (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <DashboardCard animate label="Favoris" value={favs.count ?? 0} href="/dashboard/favoris" icon={<Heart className="size-5" aria-hidden />} />
              <DashboardCard animate label="Alertes actives" value={alerts.count ?? 0} href="/dashboard/alertes" icon={<BellRing className="size-5" aria-hidden />} />
              <DashboardCard animate label="Intérêts manifestés" value={interests.count ?? 0} href="/dashboard/opportunites?onglet=reponses" icon={<Handshake className="size-5" aria-hidden />} />
              <DashboardCard animate label="Réponses envoyées" value={proposals.count ?? 0} href="/dashboard/opportunites?onglet=reponses" icon={<Send className="size-5" aria-hidden />} />
            </div>
          )}
          {live && <MemberProofCompact initial={live} companies={memberCompanies} />}
        </div>
      </details>
      <FeedbackPrompt userId={session.userId} createdAt={session.profile.created_at} now={nowMs()} />
      <SatisfactionAsk userId={session.userId} createdAt={session.profile.created_at} now={nowMs()} />
      <div className="flex justify-center pt-2">
        <ContactTeamButton />
      </div>
    </div>
  );
}
