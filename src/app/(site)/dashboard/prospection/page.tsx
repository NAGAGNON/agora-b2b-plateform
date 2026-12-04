import Link from "next/link";
import { ArrowRight, BookOpenCheck, Building2, CalendarClock, Contact, Eye, Mail, Megaphone, MessageSquare, MousePointerClick, Send, Sparkles, Target, TrendingUp } from "lucide-react";
import { requireCompany } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { freeLaunch } from "@/lib/billing/entitlements";
import { companyPlan } from "@/lib/billing/entitlements";
import { DAILY_PRESENTATION_CAP, PLAN_LABEL, type PlanCode } from "@/lib/billing/plans";
import { getSectors } from "@/lib/queries/platform";
import { COMPANY_KIND_LABELS, COMPANY_SIZE_LABELS } from "@/lib/constants";
import { loadHub, parisDay, type Contacted } from "@/lib/prospection-hub";
import { InterestedCompanies, ProspectionTips } from "@/components/prospection/tips";
import { HubNav } from "@/components/prospection/hub-nav";
import { ActivityChart, Funnel, KpiCard, delta } from "@/components/prospection/charts";
import { LiveRefresh } from "@/components/visibility/live-refresh";
import { cn } from "@/lib/cn";

export const metadata = { title: "Prospection" };
export const dynamic = "force-dynamic";

const nf = (n: number) => n.toLocaleString("fr-FR");
const STATE: Record<Contacted["state"], { label: string; style: string }> = {
  member: { label: "Vue dans son espace", style: "bg-slate-100 text-slate-700" },
  sent: { label: "E-mail envoyé", style: "bg-sky text-navy" },
  read: { label: "A lu", style: "bg-teal-50 text-teal-800 ring-1 ring-teal-200" },
  clicked: { label: "A ouvert votre fiche", style: "bg-teal text-navy" },
};
const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });

/**
 * Espace Prospection du client : tout au même endroit (campagnes de visibilité, entreprises contactées,
 * contacts), avec les chiffres réels, l'évolution, le rapport du jour et les prochaines entreprises de la cible.
 */
export default async function ProspectionHubPage() {
  const session = await requireCompany("/dashboard/prospection");
  const company = session.activeCompany.company;
  const supabase = await createClient();
  const [sectors, free, plan, { count: contacts }] = await Promise.all([
    getSectors(),
    freeLaunch(),
    companyPlan(company.id),
    supabase.from("client_contacts").select("id", { count: "exact", head: true }).eq("company_id", company.id),
  ]);
  const sectorLabel = new Map(sectors.map((s) => [s.slug, s.label]));
  const label = (t: unknown, opp: string | null) => {
    if (opp) return "Mon besoin publié";
    const g = (t ?? {}) as { sectors?: string[]; regions?: string[]; sizes?: string[]; kinds?: string[] };
    const parts = [
      ...(g.sectors ?? []).slice(0, 2).map((s) => sectorLabel.get(s) ?? s),
      ...(g.regions ?? []).slice(0, 2),
      ...(g.sizes ?? []).map((s) => COMPANY_SIZE_LABELS[s as keyof typeof COMPANY_SIZE_LABELS]?.replace(/ \(.*\)$/, "") ?? s).slice(0, 1),
      ...(g.kinds ?? []).map((k) => COMPANY_KIND_LABELS[k as keyof typeof COMPANY_KIND_LABELS] ?? k).slice(0, 1),
    ];
    return parts.length ? parts.join(" · ") : "Toutes entreprises";
  };
  const hub = await loadHub(company.id, label);
  const cap = free ? DAILY_PRESENTATION_CAP.BUSINESS : (DAILY_PRESENTATION_CAP[plan as PlanCode] ?? DAILY_PRESENTATION_CAP.FREE);
  const planName = free ? "Business" : (PLAN_LABEL[plan as PlanCode] ?? plan);
  const live = hub.campaigns.filter((c) => c.status === "ACTIVE" || c.status === "PENDING");

  // Prochaines entreprises de la cible (campagne en cours la plus récente) : nom, ville, activité seulement
  const { data: liveBoost } = await supabase.from("visibility_boosts").select("targeting").eq("company_id", company.id).eq("status", "ACTIVE").eq("target", "COMPANY").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const { data: next } = liveBoost ? await supabase.rpc("boost_target_sample", { p_company_id: company.id, p_targeting: liveBoost.targeting, p_limit: 8 }) : { data: [] };

  const d = hub.days;
  const last7 = d.slice(-7), prev7 = d.slice(-14, -7);
  const sum = (a: typeof d, k: "sent" | "read" | "clicked") => a.reduce((t, p) => t + p[k], 0);
  const spark = (k: "sent" | "read" | "clicked") => d.slice(-7).map((p) => p[k]);
  const recent = hub.contacted.slice(0, 8);
  const today = parisDay(new Date());

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <LiveRefresh />
      <HubNav active="vue" />
      <InterestedCompanies list={hub.contacted.filter((c) => c.state === "clicked")} />
      <ProspectionTips />

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-3xl font-extrabold text-navy">Votre prospection</h1>
          <p className="mt-1 text-slate-600">Qui vous avez contacté, qui vous a lu, qui vous a écrit. Chiffres réels, mis à jour en continu.</p>
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-sm ring-1 ring-teal-200">
          <span className="grid size-9 place-items-center rounded-xl bg-teal-50 text-teal-700" aria-hidden><Sparkles className="size-5" /></span>
          <div>
            <p className="text-sm font-bold text-navy">Formule {planName}</p>
            <p className="text-xs text-slate-500">{free ? "Gratuit pour le moment · " : ""}de 200 à 500 entreprises / jour par campagne</p>
          </div>
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        <KpiCard tone="sky" icon={<Send />} label="Entreprises contactées" value={hub.totals.sent + hub.totals.members} change={delta(sum(last7, "sent"), sum(prev7, "sent"))} spark={spark("sent")} hint="Depuis le début" />
        <KpiCard tone="teal" icon={<Eye />} label="Ont lu votre présentation" value={hub.totals.read} change={delta(sum(last7, "read"), sum(prev7, "read"))} spark={spark("read")} hint={hub.totals.sent ? `${Math.round((hub.totals.read / hub.totals.sent) * 100)} % des e-mails` : "Depuis le début"} />
        <KpiCard tone="violet" icon={<MousePointerClick />} label="Ont ouvert votre fiche" value={hub.totals.clicked} change={delta(sum(last7, "clicked"), sum(prev7, "clicked"))} spark={spark("clicked")} hint="Intérêt marqué" />
        <KpiCard tone="rose" icon={<MessageSquare />} label="Vous ont écrit" value={hub.totals.messages} change={null} spark={[]} hint="Messages reçus sur LinkPro B2B" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="min-w-0 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 lg:col-span-2">
          <div className="mb-4 flex items-center gap-2.5">
            <TrendingUp className="size-5 text-teal-600" aria-hidden />
            <h2 className="font-heading text-lg font-bold text-navy">Évolution sur 30 jours</h2>
          </div>
          {hub.totals.sent + hub.totals.members === 0 ? (
            <p className="rounded-2xl bg-slate-50 p-6 text-center text-sm text-slate-600">La courbe apparaîtra dès vos premiers envois.</p>
          ) : (
            <ActivityChart
              days={d.map((p) => p.day)}
              series={[
                { key: "sent", label: "Entreprises contactées", color: "#0f2742", values: d.map((p) => p.sent) },
                { key: "read", label: "Ont lu", color: "#14b8a6", values: d.map((p) => p.read) },
                { key: "clicked", label: "Ont ouvert votre fiche", color: "#8b5cf6", values: d.map((p) => p.clicked) },
              ]}
            />
          )}
        </section>

        <section className="min-w-0 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <div className="mb-4 flex items-center gap-2.5">
            <Target className="size-5 text-teal-600" aria-hidden />
            <h2 className="font-heading text-lg font-bold text-navy">De l&apos;envoi au contact</h2>
          </div>
          <Funnel
            steps={[
              { label: "E-mails envoyés", value: hub.totals.sent, color: "#0f2742" },
              { label: "Ont lu", value: hub.totals.read, color: "#14b8a6" },
              { label: "Ont ouvert votre fiche", value: hub.totals.clicked, color: "#8b5cf6" },
              { label: "Vous ont écrit", value: hub.totals.messages, color: "#f43f5e" },
            ]}
          />
          <p className="mt-4 text-xs text-slate-500">Les réponses reçues directement par e-mail arrivent dans votre boîte : notez-les dans « Mes contacts » pour les suivre ici.</p>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="min-w-0 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 lg:col-span-2" data-testid="daily-report">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <CalendarClock className="size-5 text-teal-600" aria-hidden />
              <h2 className="font-heading text-lg font-bold text-navy">Rapport du jour</h2>
            </div>
            <Link href="/dashboard/prospection/entreprises" className="inline-flex items-center gap-1 text-sm font-semibold text-teal-700">Tout voir <ArrowRight className="size-4" aria-hidden /></Link>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Contactées aujourd'hui", hub.today.sent, hub.yesterday.sent],
              ["Lectures aujourd'hui", hub.today.read, hub.yesterday.read],
              ["Fiches ouvertes", hub.today.clicked, hub.yesterday.clicked],
              ["Messages reçus", hub.today.messages, null],
            ].map(([l, v, y]) => (
              <div key={l as string} className="rounded-2xl bg-slate-50 p-3">
                <p className="font-heading text-2xl font-extrabold text-navy tabular-nums">{nf(v as number)}</p>
                <p className="text-xs font-semibold text-slate-600">{l}</p>
                {y !== null && <p className="text-[11px] text-slate-400">Hier : {nf(y as number)}</p>}
              </div>
            ))}
          </div>
          <h3 className="mt-5 mb-1 text-sm font-bold text-navy">Dernières activités</h3>
          {recent.length === 0 ? (
            <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">Rien pour l&apos;instant. {live.length ? "Les premiers envois partent dans la journée (du lundi au vendredi)." : "Lancez une campagne pour commencer."}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recent.map((c, i) => (
                <li key={`${c.name}-${i}`} className="flex items-center gap-3 py-2.5">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-sky text-navy" aria-hidden>{c.state === "member" ? <Building2 className="size-4" /> : <Mail className="size-4" />}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-navy">{c.name}</p>
                    <p className="truncate text-xs text-slate-500">{[c.city, c.activity].filter(Boolean).join(" · ") || c.campaignLabel}</p>
                  </div>
                  <span className="hidden text-xs text-slate-500 sm:block">{parisDay(c.at) === today ? `Aujourd'hui · ${time(c.at)}` : new Date(c.at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</span>
                  <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-bold", STATE[c.state].style)}>{STATE[c.state].label}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="flex min-w-0 flex-col rounded-3xl bg-gradient-to-br from-navy to-violet-700 p-5 text-white shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Megaphone className="size-5 text-teal-300" aria-hidden />
              <h2 className="font-heading text-lg font-bold text-white">Mes campagnes</h2>
            </div>
            {live.length > 0 && <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold"><span className="size-2 rounded-full bg-teal-300" /> {live.length} en cours</span>}
          </div>
          {live.length === 0 ? (
            <p className="mt-4 text-sm text-white/80">Aucune campagne en cours. Choisissez votre cible, on contacte chaque jour les entreprises qui y correspondent.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {live.slice(0, 3).map((c) => (
                <li key={c.id} className="rounded-2xl bg-white/10 p-3 ring-1 ring-white/15">
                  <p className="truncate text-sm font-bold">{c.label}</p>
                  <p className="mt-1 text-xs text-white/75">{c.daily} entreprises / jour · {nf(c.sent)} contactées · {nf(c.read)} lectures</p>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-white/70">En cours : {hub.liveDaily} entreprises contactées par jour. Plusieurs campagnes possibles, avec des cibles différentes.</p>
          <div className="mt-auto flex flex-col gap-2 pt-4">
            <Link href="/dashboard/visibilite" className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal px-4 py-2.5 text-sm font-bold text-navy">
              {live.length ? "Gérer / lancer une campagne" : "Lancer ma campagne"} <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </section>
      </div>

      {(next ?? []).length > 0 && (
        <section className="min-w-0 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <div className="flex items-center gap-2.5">
            <Building2 className="size-5 text-teal-600" aria-hidden />
            <h2 className="font-heading text-lg font-bold text-navy">Prochaines entreprises de votre cible</h2>
          </div>
          <p className="mt-1 text-sm text-slate-600">Exemples d&apos;entreprises qui correspondent à votre ciblage et qui n&apos;ont pas encore été contactées.</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {(next ?? []).map((n, i) => (
              <li key={`${n.name}-${i}`} className="rounded-2xl bg-slate-50 p-3">
                <p className="truncate text-sm font-semibold text-navy">{n.name}</p>
                <p className="truncate text-xs text-slate-500">{[n.city, n.activity].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="comment" className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        <div className="flex items-center gap-2.5">
          <BookOpenCheck className="size-5 text-teal-600" aria-hidden />
          <h2 id="comment" className="font-heading text-lg font-bold text-navy">Comment ça marche</h2>
        </div>
        <ol className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {[
            { icon: Target, title: "1. Vous choisissez votre cible", text: "Métier, région, taille d'entreprise. Vous voyez tout de suite combien d'entreprises correspondent.", href: "/dashboard/visibilite", cta: "Mes campagnes" },
            { icon: Send, title: "2. On les contacte pour vous", text: "Chaque jour, un e-mail de présentation part de notre adresse, dans la limite de votre formule. Vous recevez une copie de chaque envoi.", href: "/dashboard/visibilite", cta: "Voir mes campagnes" },
            { icon: Eye, title: "3. Vous suivez les résultats", text: "Qui a reçu l'e-mail, qui l'a lu, qui a ouvert votre fiche. Les réponses vous arrivent directement.", href: "/dashboard/prospection/entreprises", cta: "Entreprises contactées" },
            { icon: Contact, title: "4. Vous transformez en clients", text: `Notez vos contacts et où en est chacun (${nf(contacts ?? 0)} enregistré${(contacts ?? 0) > 1 ? "s" : ""}) : à relancer, intéressé, client.`, href: "/dashboard/prospection/contacts", cta: "Mes contacts" },
          ].map((s) => (
            <li key={s.title} className="flex flex-col rounded-2xl bg-slate-50 p-4">
              <s.icon className="size-6 text-teal-600" aria-hidden />
              <p className="mt-2 font-bold text-navy">{s.title}</p>
              <p className="mt-1 flex-1 text-sm text-slate-600">{s.text}</p>
              <Link href={s.href} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-teal-700">{s.cta} <ArrowRight className="size-4" aria-hidden /></Link>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
