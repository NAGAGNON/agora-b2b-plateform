import { suggestedAd } from "@/lib/campaign-advice";
import Link from "next/link";
import {
  CalendarDays,
  Crown,
  Eye,
  Mail,
  Megaphone,
  MessageSquare,
  Target,
  Users,
} from "lucide-react";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { Notice } from "@/components/ui/notice";
import {
  BoostForm,
  type TargetingOptions,
} from "@/components/dashboard/boost-form";
import { ProfileReadiness } from "@/components/visibility/profile-readiness";
import { HubNav } from "@/components/prospection/hub-nav";
import { CampaignReturnsCard } from "@/components/visibility/campaign-returns-gate";
import { NewCampaign } from "@/components/dashboard/new-campaign";
import {
  CancelBoostButton,
  EditAdForm,
  PayBoostButton,
} from "@/components/dashboard/boost-actions";
import { requireCompany } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { freeLaunch, freeCampaignWindow } from "@/lib/billing/entitlements";
import {
  DAILY_PRESENTATION_CAP,
  PLAN_LABEL,
  type PlanCode,
} from "@/lib/billing/plans";
import {
  BOOST_STATUS_LABEL,
  campaignProgress,
  reachLabel,
} from "@/lib/visibility";
import { incomingConversations, notAProspect } from "@/lib/campaign-messages";
import { allRows } from "@/lib/supabase/all-rows";
import { includedPresentationsLeft } from "@/lib/visibility-credit";
import { formatDate } from "@/lib/format";
import { formatEuros } from "@/lib/billing/plans";
import { boostPaymentOpen } from "@/lib/billing/boost-checkout";
import { confirmBoostSession } from "@/lib/billing/sync";
import { getSectors } from "@/lib/queries/platform";
import { groupSectors, mainSector } from "@/lib/sector-families";
import { REGIONS } from "@/lib/geo";
import { COMPANY_KIND_LABELS, COMPANY_SIZE_LABELS } from "@/lib/constants";
import { cn } from "@/lib/cn";

export const metadata = { title: "Visibilité" };

const DAY = 86_400_000;
const nowMs = () => Date.now();
const nf = (n: number) => n.toLocaleString("fr-FR");
const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "bg-teal text-navy",
  PENDING: "bg-sky text-navy ring-1 ring-sky-200",
  ENDED: "bg-slate-100 text-slate-600",
  REJECTED: "bg-red-50 text-red-700",
  CANCELLED: "bg-slate-100 text-slate-500",
};

/**
 * Offre « Visibilité » : demande (démarrage immédiat) et suivi réel jour après jour : présentations
 * réalisées (espace des entreprises inscrites et e-mails), vues de la fiche ou du besoin, mise en avant.
 */
export default async function VisibilityPage(
  props: PageProps<"/dashboard/visibilite">,
) {
  const sp = await props.searchParams;
  const session = await requireCompany("/dashboard/visibilite");
  const company = session.activeCompany.company;
  const supabase = await createClient();
  const admin = createAdminClient();
  const payOpen = boostPaymentOpen(session.isStaff);
  // Retour de la page de paiement : la campagne démarre tout de suite, sans attendre
  const paid =
    sp.paiement === "succes" && typeof sp.session_id === "string" && payOpen
      ? await confirmBoostSession(sp.session_id, company.id)
      : null;
  const [
    { data: needs },
    { data: boosts },
    free,
    sectors,
    audienceRaw,
    credit,
    { data: reachRaw },
  ] = await Promise.all([
    supabase
      .from("opportunities")
      .select("id, title")
      .eq("company_id", company.id)
      .eq("origin", "INTERNAL")
      .eq("status", "PUBLISHED")
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("visibility_boosts")
      .select("*")
      .eq("company_id", company.id)
      .order("created_at", { ascending: false })
      .limit(20),
    freeLaunch(),
    getSectors(),
    supabase.rpc("boost_audience", {
      p_company_id: company.id,
      p_targeting: {},
    }),
    includedPresentationsLeft(company.id),
    supabase.rpc("public_prospect_reach"),
  ]);
  const reach = reachRaw as { total?: number; reachable?: number } | null;
  // Annonce pré-remplie depuis la fiche ; taux réels des derniers envois pour une estimation honnête
  const [{ data: prof }, { data: co }, rates, returns] = await Promise.all([
    supabase
      .from("company_profiles")
      .select(
        "tagline, description, sectors, skills, certifications, founded_year, contact_phone",
      )
      .eq("company_id", company.id)
      .maybeSingle(),
    supabase
      .from("companies")
      .select("name, city, logo_path, postal_code")
      .eq("id", company.id)
      .single(),
    recentEmailRates(admin),
    returnsObtained(admin),
  ]);
  const firstSector = mainSector(prof?.sectors);
  // Département de l'entreprise (outre-mer sur 3 chiffres) : zone proposée par défaut aux nouvelles campagnes
  const pc = (co?.postal_code ?? "").trim();
  const ownDepartment = /^\d{5}$/.test(pc)
    ? pc.startsWith("97")
      ? pc.slice(0, 3)
      : pc.slice(0, 2)
    : null;
  // Annonce proposée, écrite pour donner envie de répondre (fiche uniquement, modifiable par le client)
  const suggestion = suggestedAd({
    company: co?.name ?? company.name,
    city: co?.city ?? null,
    sectorLabel: firstSector
      ? (sectors.find((x) => x.slug === firstSector)?.label ?? null)
      : null,
    tagline: prof?.tagline ?? null,
    description: prof?.description ?? null,
    skills: prof?.skills ?? null,
    certifications: prof?.certifications ?? null,
    foundedYear: prof?.founded_year ?? null,
    phone: prof?.contact_phone ?? null,
  });
  const adDefaults = {
    company: co?.name ?? company.name,
    city: co?.city ?? null,
    ...suggestion,
  };
  // Fiche prête ? Les entreprises présentées cliquent vers elle : une fiche complète donne de meilleurs résultats
  const profileChecks = [
    { label: "Logo", ok: Boolean(co?.logo_path) },
    {
      label: "Présentation de l'activité (80 caractères au moins)",
      ok: (prof?.description ?? "").trim().length >= 80,
    },
    { label: "Métier", ok: (prof?.sectors ?? []).length > 0 },
    { label: "Ville", ok: Boolean(co?.city) },
  ];
  const aud = (audienceRaw.data ?? {}) as {
    members?: number;
    prospects?: number;
  };
  const titles = new Map((needs ?? []).map((n) => [n.id, n.title]));
  const sectorLabel = new Map(sectors.map((s) => [s.slug, s.label]));
  const options: TargetingOptions = {
    sectors: groupSectors(sectors).map(({ family, sectors: items }) => ({
      family: family.label,
      items: items.map((i) => ({ slug: i.slug, label: i.label })),
    })),
    regions: REGIONS.map((r) => r.name),
    sizes: Object.entries(COMPANY_SIZE_LABELS).map(([value, label]) => ({
      value,
      label: label.replace(/ \(.*\)$/, ""),
    })),
    kinds: Object.entries(COMPANY_KIND_LABELS).map(([value, label]) => ({
      value,
      label,
    })),
  };

  // Ni nos propres messages ni ceux de l'équipe LinkProB2B : seulement ceux d'autres entreprises
  const excluded = await notAProspect(admin, company.id);
  // Suivi réel par offre : présentations par jour (14 derniers jours), vues depuis le démarrage
  const now = nowMs();
  const stats = new Map(
    await Promise.all(
      (boosts ?? [])
        .filter((b) => b.starts_at)
        .map(async (b) => {
          const path = b.opportunity_id
            ? `/opportunites/${b.opportunity_id}`
            : `/entreprises/${company.slug}`;
          const [pres, { count: views }, { data: camp }] =
            await Promise.all([
              allRows((x, y) =>
                admin
                  .from("boost_presentations")
                  .select("created_at, prospect_id")
                  .eq("boost_id", b.id)
                  .order("created_at", { ascending: false })
                  .order("id")
                  .range(x, y),
              ),
              admin
                .from("page_views_human")
                .select("id", { count: "exact", head: true })
                .eq("path", path)
                .gte("created_at", b.starts_at!),
              admin
                .from("outreach_campaigns")
                .select("id")
                .eq("kind", "BOOST")
                .eq("boost_id", b.id)
                .maybeSingle(),
            ]);
          // Fiche ouverte depuis l'e-mail, réponses directes et demandes de mise en relation (plus de pixel : une ouverture d'e-mail n'est jamais comptée)
          const [{ data: ev }, { count: replies }, { count: intros }] =
            await Promise.all([
              camp
                ? admin
                    .from("outreach_events")
                    .select("recipient_id, type")
                    .eq("campaign_id", camp.id)
                    .eq("type", "CLICK")
                    .limit(20_000)
                : Promise.resolve({
                    data: [] as { recipient_id: string; type: string }[],
                  }),
              camp
                ? admin
                    .from("outreach_recipients")
                    .select("id", { count: "exact", head: true })
                    .eq("campaign_id", camp.id)
                    .not("replied_at", "is", null)
                    .is("refused_at", null)
                : Promise.resolve({ count: 0 }),
              admin
                .from("company_contacts")
                .select("id", { count: "exact", head: true })
                .eq("company_id", company.id)
                .not("outreach_recipient_id", "is", null)
                .in("kind", ["INTRO", "MESSAGE"])
                .gte("created_at", b.starts_at!),
            ]);
          // Messages reçus depuis le début : conversations ouvertes par d'autres entreprises
          const messages = await incomingConversations(admin, company.id, b.starts_at!, excluded);
          const clicks = new Set(
            (ev ?? [])
              .filter((e) => e.type === "CLICK")
              .map((e) => e.recipient_id),
          ).size;
          const days = Array.from({ length: 14 }, (_, i) => {
            const d = new Date(now - (13 - i) * DAY).toISOString().slice(0, 10);
            return {
              d,
              n: pres.filter((p) => p.created_at.slice(0, 10) === d)
                .length,
            };
          });
          return [
            b.id,
            {
              members: pres.filter((p) => !p.prospect_id).length,
              emails: pres.filter((p) => p.prospect_id).length,
              views: views ?? 0,
              clicks,
              intros: intros ?? 0,
              messages: messages + (replies ?? 0),
              days,
            },
          ] as const;
        }),
    ),
  );
  const isAdmin = session.activeCompany.role === "COMPANY_ADMIN";
  // Entreprises contactées par jour par les campagnes déjà en cours (la limite de la formule est un total)
  const liveDaily = (boosts ?? [])
    .filter((b) => b.status === "ACTIVE" || b.status === "PENDING")
    .reduce((t, b) => t + b.daily_presentations, 0);
  const targets = [
    { value: "COMPANY", label: `Mon entreprise : ${company.name}` },
    ...(needs ?? []).map((n) => ({
      value: n.id,
      label: `Mon besoin : ${n.title}`,
    })),
  ];
  const chips = (t: unknown) => {
    const g = (t ?? {}) as {
      sectors?: string[];
      regions?: string[];
      departments?: string[];
      sizes?: string[];
      kinds?: string[];
    };
    return [
      ...(g.departments?.length
        ? [
            `Département${g.departments.length > 1 ? "s" : ""} ${g.departments.join(", ")}`,
          ]
        : []),
      ...(g.regions ?? []),
      ...(g.sizes ?? []).map(
        (s) =>
          COMPANY_SIZE_LABELS[s as keyof typeof COMPANY_SIZE_LABELS]?.replace(
            / \(.*\)$/,
            "",
          ) ?? s,
      ),
      ...(g.kinds ?? []).map(
        (k) => COMPANY_KIND_LABELS[k as keyof typeof COMPANY_KIND_LABELS] ?? k,
      ),
      ...(g.sectors ?? []).map((s) => sectorLabel.get(s) ?? s),
    ];
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="-mb-8">
        <HubNav active="campagnes" />
      </div>
      <CampaignReturnsCard />
      <DashboardPageHeader
        icon={<Megaphone />}
        image="/images/illustrations/reunion.webp"
        title="Campagnes de visibilité"
        description={
          free
            ? "On présente votre entreprise chaque jour aux entreprises que vous choisissez. Gratuit en ce moment, payant après le lancement."
            : "On présente votre entreprise chaque jour aux entreprises que vous choisissez."
        }
      />
      {paid === "ok" && (
        <Notice tone="success" title="Paiement confirmé, votre campagne est lancée">
          Votre facture arrive par e-mail. Notre équipe relit votre annonce
          avant les premiers envois, en général sous 24 h ouvrées.
        </Notice>
      )}
      {paid === "pending" && (
        <Notice title="Paiement en cours de confirmation">
          Votre campagne démarre dès que la banque confirme le paiement.
        </Notice>
      )}
      {sp.paiement === "annule" && (
        <Notice title="Paiement non terminé">
          Rien n&apos;a été débité. Votre campagne est gardée ci-dessous, vous
          pouvez la régler quand vous voulez.
        </Notice>
      )}
      <section aria-labelledby="mes-offres" hidden={!boosts?.length}>
        <h2
          id="mes-offres"
          className="font-heading text-2xl font-extrabold text-navy"
        >
          Mes campagnes
        </h2>
        {!boosts?.length ? (
          <p className="mt-3 rounded-3xl bg-white p-6 text-slate-600 shadow-sm ring-1 ring-slate-200">
            Aucune campagne pour l&apos;instant.
          </p>
        ) : (
          <ul className="mt-4 space-y-5">
            {boosts.map((b, i) => {
              const s = stats.get(b.id);
              const done = (s?.members ?? 0) + (s?.emails ?? 0);
              const { day, days, planned, pct } = campaignProgress(b, done, now);
              const max = Math.max(1, ...(s?.days.map((d) => d.n) ?? [1]));
              const tags = chips(b.targeting);
              return (
                <li
                  key={b.id}
                  className="plan-in overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200 transition hover:shadow-lg"
                  style={{ animationDelay: `${i * 80}ms` }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 bg-gradient-to-r from-navy to-navy-900 p-5 text-white">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold tracking-wide text-teal uppercase">
                        {b.opportunity_id ? "Besoin" : "Entreprise"}
                      </p>
                      <p className="mt-0.5 truncate font-heading text-lg font-extrabold">
                        {b.opportunity_id
                          ? (titles.get(b.opportunity_id) ?? "Besoin")
                          : company.name}
                      </p>
                      <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-300">
                        {b.daily_presentations > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Users className="size-4" aria-hidden />{" "}
                            {b.daily_presentations} / jour · {days} jours
                          </span>
                        )}
                        {b.featured_days > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Crown className="size-4" aria-hidden />{" "}
                            {b.featured_days} jours « À la une »
                          </span>
                        )}
                        {b.starts_at && b.ends_at && (
                          <span className="inline-flex items-center gap-1">
                            <CalendarDays className="size-4" aria-hidden /> du{" "}
                            {formatDate(b.starts_at)} au {formatDate(b.ends_at)}
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={cn(
                          "rounded-full px-3 py-1 text-xs font-bold",
                          STATUS_STYLE[b.status] ??
                            "bg-slate-100 text-slate-600",
                        )}
                      >
                        {BOOST_STATUS_LABEL[b.status] ?? b.status}
                      </span>
                      {b.status === "PENDING" && isAdmin && (
                        <CancelBoostButton id={b.id} />
                      )}
                    </div>
                  </div>

                  <div className="space-y-5 p-5">
                    {tags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Target
                          className="size-4 text-teal-700"
                          aria-label="Ciblage"
                        />
                        {tags.map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                    {b.status === "REJECTED" && b.note && (
                      <p className="text-sm text-slate-600">Motif : {b.note}</p>
                    )}
                    {b.ad_title && (
                      <div
                        className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200"
                        data-testid="campaign-ad"
                      >
                        <p className="text-xs font-bold tracking-wide text-slate-500 uppercase">
                          Votre annonce ·{" "}
                          {b.ad_status === "APPROVED" ? (
                            <span className="text-teal-700">
                              validée, les e-mails partent
                            </span>
                          ) : b.ad_status === "REJECTED" ? (
                            <span className="text-rose-700">à corriger</span>
                          ) : (
                            <span className="text-navy">
                              en relecture par notre équipe (en général sous 24
                              h ouvrées)
                            </span>
                          )}
                        </p>
                        <p className="mt-1 font-semibold text-navy">
                          {b.ad_title}
                        </p>
                        {b.ad_status === "REJECTED" && b.ad_review_note && (
                          <p className="mt-1 text-sm text-rose-700">
                            À corriger : {b.ad_review_note}
                          </p>
                        )}
                        {b.ad_status === "REJECTED" &&
                          isAdmin &&
                          (b.status === "ACTIVE" || b.status === "PENDING") && (
                            <EditAdForm
                              id={b.id}
                              title={b.ad_title}
                              points={b.ad_points ?? []}
                              text={b.ad_text}
                            />
                          )}
                      </div>
                    )}
                    {b.status === "PENDING" && (
                      <div className="space-y-3" data-testid="boost-to-pay">
                        <p className="text-sm text-slate-600">
                          {Number(b.price_ht) < 0.5
                            ? "Cette campagne est incluse dans votre abonnement : il ne reste qu'à la démarrer."
                            : payOpen
                              ? "Votre campagne démarre dès le paiement. La facture vous est envoyée par e-mail."
                              : "Le paiement en ligne ouvre très bientôt. Votre campagne est enregistrée et démarrera dès qu'elle sera réglée."}
                        </p>
                        {isAdmin && payOpen && (
                          <PayBoostButton
                            id={b.id}
                            label={
                              Number(b.price_ht) < 0.5
                                ? "Démarrer ma campagne"
                                : `Régler ${formatEuros(Number(b.price_ht))} HT et démarrer`
                            }
                          />
                        )}
                      </div>
                    )}
                    {s && (
                      <>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          {[
                            {
                              l: "Entreprises présentées",
                              v: (s.members ?? 0) + (s.emails ?? 0),
                            },
                            { l: "Ont ouvert votre fiche", v: s.clicks },
                            {
                              l: "Demandent une mise en relation",
                              v: s.intros,
                            },
                            { l: "Vous ont écrit", v: s.messages },
                          ].map(({ l, v }) => (
                            <div
                              key={l}
                              className="rounded-2xl bg-slate-50 p-4 text-center ring-1 ring-slate-200"
                            >
                              <p className="font-heading text-3xl font-extrabold text-navy">
                                {nf(v)}
                              </p>
                              <p className="mt-1 text-xs font-semibold text-slate-500">
                                {l}
                              </p>
                            </div>
                          ))}
                        </div>
                        <Link
                          href={`/dashboard/visibilite/${b.id}`}
                          className="flex items-center justify-between gap-3 rounded-2xl bg-navy px-4 py-3 text-sm font-semibold text-white transition hover:bg-navy-900"
                          data-testid="campaign-follow-link"
                        >
                          <span>
                            Voir à qui nous vous avons présenté, jour par jour
                          </span>
                          <span aria-hidden>→</span>
                        </Link>
                        <details className="group rounded-2xl ring-1 ring-slate-200">
                          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-teal-700 [&::-webkit-details-marker]:hidden">
                            Voir le détail de la campagne
                          </summary>
                          <div className="space-y-5 p-4 pt-0">
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                              {[
                                {
                                  icon: Users,
                                  l: "Entreprises inscrites",
                                  v: s.members,
                                },
                                {
                                  icon: Mail,
                                  l: "Entreprises par e-mail",
                                  v: s.emails,
                                },
                                {
                                  icon: Eye,
                                  l: "Clics vers votre fiche",
                                  v: s.clicks,
                                },
                                {
                                  icon: Eye,
                                  l: b.opportunity_id
                                    ? "Vues du besoin"
                                    : "Vues de votre fiche",
                                  v: s.views,
                                },
                                {
                                  icon: MessageSquare,
                                  l: "Messages et réponses reçus",
                                  v: s.messages,
                                },
                                {
                                  icon: CalendarDays,
                                  l: "Jour de campagne",
                                  v: `${day} sur ${days}`,
                                },
                              ].map(({ icon: Icon, l, v }) => (
                                <div
                                  key={l}
                                  className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200"
                                >
                                  <p className="flex items-center gap-1.5 text-xs text-slate-500">
                                    <Icon
                                      className="size-4 text-teal-700"
                                      aria-hidden
                                    />{" "}
                                    {l}
                                  </p>
                                  <p className="mt-1 font-heading text-2xl font-extrabold text-navy">
                                    {typeof v === "number" ? nf(v) : v}
                                  </p>
                                </div>
                              ))}
                            </div>
                            {planned > 0 && (
                              <div>
                                <div className="flex justify-between text-sm">
                                  <span className="font-semibold text-navy">
                                    Présentations réalisées
                                  </span>
                                  <span className="text-slate-600">
                                    {nf(done)} / {nf(planned)} · {pct} %
                                  </span>
                                </div>
                                <div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className="h-full rounded-full bg-gradient-to-r from-teal to-electric transition-[width] duration-700"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            )}
                            <div>
                              <p className="text-sm font-semibold text-navy">
                                Présentations par jour (14 derniers jours)
                              </p>
                              <div
                                className="mt-3 flex h-24 items-end gap-1.5"
                                role="img"
                                aria-label="Présentations par jour sur les 14 derniers jours"
                              >
                                {s.days.map((d) => (
                                  <div
                                    key={d.d}
                                    className="group relative flex h-full flex-1 flex-col justify-end"
                                  >
                                    <div
                                      className="rounded-t-md bg-gradient-to-t from-teal-600 to-teal transition-all duration-500 group-hover:from-navy group-hover:to-electric"
                                      style={{
                                        height: `${Math.max(d.n ? 8 : 2, (d.n / max) * 100)}%`,
                                      }}
                                    />
                                    <span className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 rounded bg-navy px-1.5 py-0.5 text-[10px] whitespace-nowrap text-white opacity-0 transition group-hover:opacity-100">
                                      {new Date(d.d).toLocaleDateString(
                                        "fr-FR",
                                        { day: "numeric", month: "short" },
                                      )}{" "}
                                      : {d.n}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        </details>
                        {b.opportunity_id && b.status === "ACTIVE" && (
                          <p className="text-sm text-slate-600">
                            Détail des entreprises prévenues dans le{" "}
                            <Link
                              href={`/dashboard/opportunites/${b.opportunity_id}`}
                              className="font-semibold text-teal-700 hover:underline"
                            >
                              suivi du besoin
                            </Link>
                            .
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {isAdmin ? (
        <NewCampaign open={!boosts?.length}>
          <ProfileReadiness
            companyId={session.activeCompany.company.id}
            hasLogo={!!session.activeCompany.company.logo_path}
            context="launch"
          />
          <BoostForm
            targets={targets}
            freeLaunch={free}
            freeWindow={await freeCampaignWindow()}
            discount={free ? 0 : ((await supabase.rpc("campaign_discount", { p_company_id: company.id })).data ?? 0)}
            initialAudience={{
              members: Number(aud.members ?? 0),
              prospects: Number(aud.prospects ?? 0),
            }}
            includedLeft={free ? 0 : credit.left}
            includedPlan={
              free
                ? "Business (gratuite pour le moment)"
                : (PLAN_LABEL[credit.plan as PlanCode] ?? credit.plan)
            }
            maxDaily={Math.max(
              0,
              (free
                ? DAILY_PRESENTATION_CAP.BUSINESS
                : (DAILY_PRESENTATION_CAP[credit.plan as PlanCode] ??
                  DAILY_PRESENTATION_CAP.FREE)) - liveDaily,
            )}
            options={options}
            baseLabel={reachLabel(
              reach
                ? {
                    total: Number(reach.total ?? 0),
                    reachable: Number(reach.reachable ?? 0),
                  }
                : null,
            )}
            defaultTarget={typeof sp.cible === "string" ? sp.cible : undefined}
            adDefaults={adDefaults}
            rates={rates}
            returns={returns}
            profileChecks={profileChecks}
            ownSector={firstSector ?? null}
            ownDepartment={ownDepartment}
          />
        </NewCampaign>
      ) : (
        <Notice tone="info">
          Seul un administrateur de l&apos;entreprise peut lancer une campagne.
        </Notice>
      )}
    </div>
  );
}

/**
 * Résultats réels des campagnes de visibilité des 30 derniers jours (toutes campagnes confondues) :
 * part des entreprises contactées qui ont visité la fiche, et qui ont répondu. Base de l'estimation
 * affichée, honnête et sans garantie. Rien tant que la méthode actuelle n'a pas assez d'envois.
 */
/** Méthode actuelle des campagnes (ciblage resserré, 20 par jour) : point de départ de la mesure. */
const BOOST_METHOD_SINCE = "2026-12-14T00:00:00+01:00";
/** Pas d'estimation chiffrée avant assez d'envois avec la méthode actuelle. */
const MIN_SENDS_FOR_ESTIMATE = 3000;
/** Ni avant assez de réponses : sur 3 ou 4 réponses, une moyenne ne veut rien dire. */
const MIN_REPLIES_FOR_ESTIMATE = 20;

/** Retours utiles déjà obtenus pour nos clients (réponse favorable, question, demande de mise en relation). */
async function returnsObtained(db: ReturnType<typeof createAdminClient>): Promise<number> {
  const { count } = await db.from("company_contacts").select("id", { count: "exact", head: true }).not("outreach_recipient_id", "is", null);
  return count ?? 0;
}

async function recentEmailRates(
  db: ReturnType<typeof createAdminClient>,
): Promise<{ visit: number; reply: number } | null> {
  // Seulement la méthode actuelle (ciblage resserré, séquence sans lien, depuis le 14/12) : les anciens
  // envois en volume ne disent rien de ce qu'un client peut attendre aujourd'hui
  const since = new Date(Math.max(Date.now() - 30 * 86_400_000, Date.parse(BOOST_METHOD_SINCE))).toISOString();
  const { data: camps } = await db.from("outreach_campaigns").select("id").eq("kind", "BOOST").limit(500);
  const cids = (camps ?? []).map((c) => c.id);
  if (!cids.length) return null;
  const { count: sent } = await db
    .from("outreach_recipients")
    .select("id", { count: "exact", head: true })
    .in("campaign_id", cids)
    // Toutes les entreprises contactées, y compris celles qui en sont à la relance
    .neq("status", "FAILED")
    .gte("sent_at", since);
  if (!sent || sent < MIN_SENDS_FOR_ESTIMATE) return null;
  const { data: ev } = await db
    .from("outreach_events")
    .select("recipient_id, type, outreach_recipients!inner(campaign_id, refused_at)")
    .in("type", ["CLICK", "REPLY"])
    .is("outreach_recipients.refused_at", null)
    .in("outreach_recipients.campaign_id", cids)
    .gte("created_at", since)
    .limit(5000);
  const visited = new Set<string>();
  const replied = new Set<string>();
  for (const e of ev ?? []) if (e.recipient_id) (e.type === "CLICK" ? visited : replied).add(e.recipient_id);
  if (replied.size < MIN_REPLIES_FOR_ESTIMATE) return null;
  return { visit: visited.size / sent, reply: replied.size / sent };
}
