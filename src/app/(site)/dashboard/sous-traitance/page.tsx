import Link from "next/link";
import { Handshake } from "lucide-react";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { requireSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOptouts } from "@/lib/queries/awards";
import { getSectorLabels } from "@/lib/queries/platform";
import { sectorLabel } from "@/lib/constants";
import { EmptyState } from "@/components/ui/states";
import { ButtonLink } from "@/components/ui/button";
import { WinnerContact } from "@/components/dashboard/winner-contact";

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

  return (
    <>
      <DashboardPageHeader
        icon={<Handshake />}
        title="Sous-traitance"
        description="Les entreprises qui ont remporté des marchés publics près de chez vous ces 12 derniers mois. Elles ont souvent besoin de sous-traitants : proposez-leur vos services."
      />
      <form className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200" method="get">
        <label className="text-sm font-semibold text-navy">
          Département
          <input name="dep" defaultValue={dep} maxLength={3} className="mt-1 block w-24 rounded-xl px-3 py-2 ring-1 ring-slate-300" />
        </label>
        <label className="text-sm font-semibold text-navy">
          Métier des marchés
          <select name="secteur" defaultValue={sector ?? ""} className="mt-1 block rounded-xl px-3 py-2 ring-1 ring-slate-300">
            <option value="">Travaux et bâtiment</option>
            {Object.entries(labels).sort((a, b) => a[1].localeCompare(b[1])).map(([slug, label]) => (
              <option key={slug} value={slug}>{label}</option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-xl bg-navy px-4 py-2 font-semibold text-white">Afficher</button>
      </form>
      {winners.length === 0 ? (
        <EmptyState
          icon={<Handshake className="size-6" aria-hidden />}
          title="Aucun marché attribué trouvé"
          description="Essayez un autre métier ou un département voisin."
        />
      ) : (
        <>
          <p className="mb-3 text-sm text-slate-600" data-testid="subcontract-count">
            {winners.length} entreprise{winners.length > 1 ? "s" : ""} ·{" "}
            {sector ? sectorLabel(sector, labels) : "travaux et bâtiment"} · département {dep}
          </p>
          <ul className="grid gap-3 sm:grid-cols-2" data-testid="subcontract-list">
            {winners.map((w) => (
              <li key={w.key} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                <Link href={`/titulaires/${w.key}`} className="font-semibold text-navy hover:underline">{w.name}</Link>
                <p className="text-sm font-semibold text-teal-700">
                  {w.count} marché{w.count > 1 ? "s" : ""} remporté{w.count > 1 ? "s" : ""} en 12 mois
                </p>
                <p className="mt-1 line-clamp-2 text-sm text-slate-600">Dernier : {w.last.title}</p>
                <p className="text-xs text-slate-500">
                  {w.last.buyer ? `${w.last.buyer} · ` : ""}{date(w.last.date)}
                </p>
                {(() => {
                  const c = contactOf.get(w.key);
                  const email = c?.status === "ACTIVE" ? c.email : null;
                  return <WinnerContact prospectId={c?.id ?? null} email={email} phone={c?.status === "ACTIVE" ? (c.phone ?? null) : null} website={c?.website ?? null} mailto={email ? mailtoFor(w, email) : null} />;
                })()}
              </li>
            ))}
          </ul>
          <div className="mt-6 rounded-2xl bg-teal-50/60 p-4 text-sm text-slate-700 ring-1 ring-teal/30">
            <p className="font-semibold text-navy">Deux façons de les contacter</p>
            <p className="mt-1">
              <strong>Appeler</strong> ou <strong>Contacter par e-mail</strong> : votre messagerie s&apos;ouvre avec un message prêt, qui cite le marché
              remporté ; complétez la phrase sur ce que vous faites. <strong>Envoyer en passant par LinkPro</strong> :
              l&apos;entreprise est ajoutée à votre{" "}
              <Link href="/dashboard/visibilite" className="font-semibold text-teal-700 underline">campagne de visibilité</Link>{" "}
              et reçoit votre présentation, avec les relances prévues.
            </p>
          </div>
        </>
      )}
    </>
  );
}
