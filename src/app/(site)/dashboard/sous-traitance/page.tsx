import Link from "next/link";
import { Building2, CalendarDays, Handshake, Landmark, MailCheck, Trophy } from "lucide-react";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { requireSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOptouts } from "@/lib/queries/awards";
import { getSectorLabels } from "@/lib/queries/platform";
import { sectorLabel } from "@/lib/constants";
import { EmptyState } from "@/components/ui/states";
import { ButtonLink } from "@/components/ui/button";
import { WinnerContact } from "@/components/dashboard/winner-contact";
import { SubcontractFilters } from "@/components/dashboard/subcontract-filters";
import { DEPARTMENT_NAMES } from "@/lib/departments";

export const metadata = { title: "Sous-traitance" };

/** Par défaut : les travaux, ceux qui sous-traitent le plus (nettoyage de chantier, second œuvre, etc.). */
const DEFAULT_SECTORS = ["travaux-btp", "batiment-technique"];

/** Il y a 12 mois, au format AAAA-MM-JJ. */
function yearAgo() {
  return new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
}

type Winner = { key: string; name: string; count: number; last: { title: string; buyer: string | null; date: string } };

/**
 * Trouver des donneurs d'ordre en sous-traitance : les entreprises qui ont remporté des marchés publics dans
 * la zone de l'entreprise (avis d'attribution BOAMP des 12 derniers mois). Rien d'inventé : seulement les
 * attributions publiées. Les entreprises qui ont demandé le retrait ne sont jamais affichées.
 */
export default async function SubcontractingPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await props.searchParams;
  const session = await requireSession("/dashboard/sous-traitance");
  const company = session.activeCompany?.company;
  const db = createAdminClient();
  const { data: own } = company ? await db.from("companies").select("department_code").eq("id", company.id).maybeSingle() : { data: null };
  const dep = (typeof sp.dep === "string" && /^(\d{2}|2A|2B|97\d)$/.test(sp.dep) ? sp.dep : own?.department_code) ?? null;
  const sector = typeof sp.secteur === "string" && sp.secteur ? sp.secteur : null;
  const labels = await getSectorLabels();

  if (!dep) {
    return (
      <EmptyState
        icon={<Handshake className="size-6" aria-hidden />}
        title="Indiquez la ville de votre entreprise"
        description="On vous montrera les entreprises qui gagnent des marchés près de chez vous."
        action={<ButtonLink href="/dashboard/entreprise">Compléter ma fiche</ButtonLink>}
      />
    );
  }

  const since = yearAgo();
  let q = db.from("awards").select("title, buyer_name, winners, winner_keys, published_on, sector_slug").eq("department_code", dep).gte("published_on", since).order("published_on", { ascending: false }).limit(2000);
  q = sector ? q.eq("sector_slug", sector) : q.in("sector_slug", DEFAULT_SECTORS);
  const [{ data: awards }, optouts] = await Promise.all([q, getOptouts()]);
  const out = new Set(optouts);
  const byKey = new Map<string, Winner>();
  for (const a of awards ?? []) {
    a.winner_keys.forEach((key, i) => {
      if (!key || out.has(key)) return;
      const w = byKey.get(key);
      if (w) w.count++;
      else byKey.set(key, { key, name: a.winners[i] ?? key, count: 1, last: { title: a.title, buyer: a.buyer_name, date: a.published_on } });
    });
  }
  const winners = [...byKey.values()].sort((a, b) => b.count - a.count || b.last.date.localeCompare(a.last.date)).slice(0, 40);
  // Coordonnées publiques des titulaires (fiche SIRENE reliée, e-mail trouvé sur leur site)
  const keys = winners.map((w) => w.key);
  const { data: links } = keys.length ? await db.from("award_winner_links").select("winner_key, prospect_id").in("winner_key", keys).not("prospect_id", "is", null) : { data: [] };
  const pIds = (links ?? []).map((l) => l.prospect_id!);
  const { data: prospects } = pIds.length ? await db.from("outreach_prospects").select("id, email, phone, website, status").in("id", pIds) : { data: [] };
  const pById = new Map((prospects ?? []).map((p) => [p.id, p]));
  const contactOf = new Map((links ?? []).map((l) => [l.winner_key, pById.get(l.prospect_id!)]));
  const me = company?.name ?? "notre entreprise";
  const mailtoFor = (w: Winner, email: string) => {
    const subject = `Sous-traitance : ${me} pour vos chantiers`;
    const body = `Bonjour,\n\nJ'ai vu que vous avez remporté le marché « ${w.last.title} »${w.last.buyer ? ` (${w.last.buyer})` : ""}.\n\nJe dirige ${me}. Nous pouvons prendre en charge une partie de ce chantier en sous-traitance : [décrivez en une phrase ce que vous faites, par exemple le nettoyage de fin de chantier ou l'entretien des bases-vie].\n\nSeriez-vous disponible pour un court échange cette semaine ?\n\nBien cordialement,\n${me}`;
    return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };
  const date = (d: string) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

  const withContact = winners.filter((w) => contactOf.get(w.key)?.status === "ACTIVE" && contactOf.get(w.key)?.email).length;
  const totalWins = winners.reduce((n, w) => n + w.count, 0);
  const depName = DEPARTMENT_NAMES[dep] ?? `département ${dep}`;
  const initials = (n: string) => n.replace(/[^A-Za-zÀ-ÿ0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join("") || "?";
  const sectorsList = Object.entries(labels).sort((a, b) => a[1].localeCompare(b[1])) as [string, string][];

  return (
    <>
      <DashboardPageHeader
        icon={<Handshake />}
        title="Sous-traitance"
        description="Les entreprises qui ont remporté des marchés publics près de chez vous. Elles cherchent souvent des sous-traitants : proposez-leur vos services."
      />
      <section className="relative mb-6 animate-rise overflow-hidden rounded-3xl bg-gradient-to-br from-navy via-navy-700 to-petrol p-6 text-white shadow-xl shadow-navy/20 sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 size-72 animate-aurora rounded-full bg-teal/30 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-28 left-10 size-64 animate-aurora rounded-full bg-electric/25 blur-3xl" />
        <p className="relative text-xs font-bold tracking-[0.2em] text-teal-300 uppercase">{depName} · 12 derniers mois</p>
        <h2 className="relative mt-2 max-w-xl text-2xl leading-tight font-extrabold text-white sm:text-3xl">
          Des entreprises gagnent des marchés près de chez vous. <span className="text-teal-300">Travaillez avec elles.</span>
        </h2>
        <dl className="relative mt-6 grid grid-cols-3 gap-3">
          {[
            { icon: Building2, value: winners.length, label: "entreprises" },
            { icon: Trophy, value: totalWins, label: "marchés gagnés" },
            { icon: MailCheck, value: withContact, label: "joignables" },
          ].map(({ icon: Icon, value, label }) => (
            <div key={label} className="rounded-2xl bg-white/10 p-3 ring-1 ring-white/15 backdrop-blur sm:p-4">
              <Icon className="size-4 text-teal-300" aria-hidden />
              <dd className="mt-2 text-2xl font-extrabold tabular-nums sm:text-3xl">{value}</dd>
              <dt className="text-xs text-white/70 sm:text-sm">{label}</dt>
            </div>
          ))}
        </dl>
      </section>
      <SubcontractFilters dep={dep} sector={sector} sectors={sectorsList} />
      {winners.length === 0 ? (
        <EmptyState
          icon={<Handshake className="size-6" aria-hidden />}
          title="Aucun marché attribué trouvé"
          description="Essayez un autre métier ou un département voisin."
        />
      ) : (
        <>
          <p className="mb-4 text-sm font-semibold text-slate-500" data-testid="subcontract-count">
            {winners.length} entreprise{winners.length > 1 ? "s" : ""} · {sector ? sectorLabel(sector, labels) : "travaux et bâtiment"} · {depName}
          </p>
          <ul className="grid gap-4 lg:grid-cols-2" data-testid="subcontract-list">
            {winners.map((w, i) => {
              const c = contactOf.get(w.key);
              const email = c?.status === "ACTIVE" ? c.email : null;
              return (
                <li
                  key={w.key}
                  style={{ animationDelay: `${Math.min(i, 10) * 60}ms` }}
                  className="group relative flex animate-rise flex-col rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-navy/10 hover:ring-teal/40"
                >
                  <div className="flex items-start gap-3">
                    <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal to-electric text-sm font-extrabold text-white shadow-lg shadow-teal/25 transition duration-300 group-hover:scale-105 group-hover:rotate-3">
                      {initials(w.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link href={`/titulaires/${w.key}`} className="line-clamp-2 font-bold text-navy hover:text-teal-700">{w.name}</Link>
                      <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-800 ring-1 ring-teal/25">
                        <Trophy className="size-3" aria-hidden />
                        {w.count} marché{w.count > 1 ? "s" : ""} remporté{w.count > 1 ? "s" : ""}
                      </span>
                    </div>
                  </div>
                  <div className="mt-4 rounded-2xl bg-canvas p-3.5">
                    <p className="text-[11px] font-bold tracking-wide text-slate-400 uppercase">Dernier marché gagné</p>
                    <p className="mt-1 line-clamp-2 text-sm font-medium text-slate-700">{w.last.title}</p>
                    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      {w.last.buyer && (
                        <span className="inline-flex items-center gap-1"><Landmark className="size-3" aria-hidden /> {w.last.buyer}</span>
                      )}
                      <span className="inline-flex items-center gap-1"><CalendarDays className="size-3" aria-hidden /> {date(w.last.date)}</span>
                    </p>
                  </div>
                  <div className="mt-auto">
                    <WinnerContact prospectId={c?.id ?? null} email={email} phone={c?.status === "ACTIVE" ? (c.phone ?? null) : null} website={c?.website ?? null} mailto={email ? mailtoFor(w, email) : null} />
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            <div className="rounded-3xl bg-white p-5 ring-1 ring-slate-200">
              <p className="flex items-center gap-2 font-bold text-navy"><MailCheck className="size-4 text-teal-600" aria-hidden /> Vous les contactez</p>
              <p className="mt-1 text-sm text-slate-600">« Appeler » ou « Contacter par e-mail » : votre messagerie s&apos;ouvre avec un message prêt, qui cite le marché remporté. Ajoutez une phrase sur ce que vous faites.</p>
            </div>
            <div className="rounded-3xl bg-gradient-to-br from-teal-50 to-sky p-5 ring-1 ring-teal/30">
              <p className="flex items-center gap-2 font-bold text-navy"><Handshake className="size-4 text-teal-600" aria-hidden /> LinkPro les contacte pour vous</p>
              <p className="mt-1 text-sm text-slate-600">
                L&apos;entreprise reçoit votre présentation via votre{" "}
                <Link href="/dashboard/visibilite" className="font-semibold text-teal-700 underline">campagne de visibilité</Link>, avec les relances prévues.
              </p>
            </div>
          </div>
        </>
      )}
    </>
  );
}
