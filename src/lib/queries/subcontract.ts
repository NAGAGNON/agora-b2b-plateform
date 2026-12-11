import { createAdminClient } from "@/lib/supabase/admin";
import { getOptouts } from "@/lib/queries/awards";

/** Par défaut : les travaux, ceux qui sous-traitent le plus (nettoyage de chantier, second œuvre, etc.). */
export const SUBCONTRACT_DEFAULT_SECTORS = ["travaux-btp", "batiment-technique"];
/** En dessous, une page département n'est ni indexée ni dans le plan du site. */
export const SUBCONTRACT_MIN_WINNERS = 3;

export type SubcontractWinner = {
  key: string;
  name: string;
  count: number;
  last: { title: string; buyer: string | null; date: string };
  contact: { id: string; email: string | null; phone: string | null; website: string | null } | null;
  reachable: boolean;
};

/**
 * Entreprises qui ont remporté des marchés publics dans un département (avis d'attribution BOAMP des
 * 12 derniers mois). Les entreprises joignables passent d'abord, puis les marchés les plus récents.
 * Rien d'inventé ; les entreprises qui ont demandé le retrait ne sont jamais affichées.
 */
export async function getSubcontractWinners(dep: string, sector: string | null, limit = 40): Promise<SubcontractWinner[]> {
  const db = createAdminClient();
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
  let q = db.from("awards").select("title, buyer_name, winners, winner_keys, published_on").eq("department_code", dep).gte("published_on", since).order("published_on", { ascending: false }).limit(2000);
  q = sector ? q.eq("sector_slug", sector) : q.in("sector_slug", SUBCONTRACT_DEFAULT_SECTORS);
  const [{ data: awards }, optouts] = await Promise.all([q, getOptouts()]);
  const out = new Set(optouts);
  const byKey = new Map<string, Omit<SubcontractWinner, "contact" | "reachable">>();
  for (const a of awards ?? []) {
    a.winner_keys.forEach((key, i) => {
      if (!key || out.has(key)) return;
      const w = byKey.get(key);
      if (w) w.count++;
      else byKey.set(key, { key, name: a.winners[i] ?? key, count: 1, last: { title: a.title, buyer: a.buyer_name, date: a.published_on } });
    });
  }
  const all = [...byKey.values()];
  const keys = all.map((w) => w.key);
  const links: { winner_key: string; prospect_id: string | null }[] = [];
  for (let i = 0; i < keys.length; i += 300) {
    const { data } = await db.from("award_winner_links").select("winner_key, prospect_id").in("winner_key", keys.slice(i, i + 300)).not("prospect_id", "is", null);
    links.push(...(data ?? []));
  }
  const pIds = links.map((l) => l.prospect_id!);
  const prospects: { id: string; email: string | null; phone: string | null; website: string | null; status: string }[] = [];
  for (let i = 0; i < pIds.length; i += 300) {
    const { data } = await db.from("outreach_prospects").select("id, email, phone, website, status").in("id", pIds.slice(i, i + 300));
    prospects.push(...(data ?? []));
  }
  const pById = new Map(prospects.map((p) => [p.id, p]));
  const contactOf = new Map(links.map((l) => [l.winner_key, pById.get(l.prospect_id!)]));
  return all
    .map((w) => {
      const p = contactOf.get(w.key);
      const active = p?.status === "ACTIVE";
      const contact = p ? { id: p.id, email: active ? p.email : null, phone: active ? p.phone : null, website: p.website } : null;
      return { ...w, contact, reachable: Boolean(contact?.email || contact?.phone) };
    })
    .sort((a, b) => Number(b.reachable) - Number(a.reachable) || b.last.date.localeCompare(a.last.date) || b.count - a.count)
    .slice(0, limit);
}

/** Départements ayant assez d'entreprises titulaires de marchés de travaux (12 derniers mois). */
export async function getSubcontractDepartments(): Promise<{ dep: string; winners: number }[]> {
  const db = createAdminClient();
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
  const keysByDep = new Map<string, Set<string>>();
  for (let from = 0; from < 60_000; from += 1000) {
    const { data } = await db.from("awards").select("department_code, winner_keys").in("sector_slug", SUBCONTRACT_DEFAULT_SECTORS).gte("published_on", since).not("department_code", "is", null).range(from, from + 999);
    for (const a of data ?? []) {
      const set = keysByDep.get(a.department_code!) ?? new Set<string>();
      for (const k of a.winner_keys) if (k) set.add(k);
      keysByDep.set(a.department_code!, set);
    }
    if ((data ?? []).length < 1000) break;
  }
  return [...keysByDep].map(([dep, s]) => ({ dep, winners: s.size })).filter((d) => d.winners >= SUBCONTRACT_MIN_WINNERS).sort((a, b) => b.winners - a.winners);
}
