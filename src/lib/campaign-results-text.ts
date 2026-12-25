/** Bilan des campagnes, toutes entreprises clientes confondues : uniquement des chiffres réels. */
export type CampaignTotals = { clients: number; presented: number; visits: number; useful: number; handled: number; refused: number; since: string | null };
type Row = { company: string; since: string; presented: number; visits: number; useful: number; handled: number; refused: number };

export function campaignTotals(rows: Row[]): CampaignTotals {
  const sum = (k: "presented" | "visits" | "useful" | "handled" | "refused") => rows.reduce((n, r) => n + Number(r[k]), 0);
  return {
    // Un client inscrit deux fois (même nom) ne compte qu'une fois
    clients: new Set(rows.map((r) => r.company.trim().toLowerCase())).size,
    presented: sum("presented"),
    visits: sum("visits"),
    useful: sum("useful"),
    handled: sum("handled"),
    refused: sum("refused"),
    since: rows.length ? rows.map((r) => r.since).sort()[0] : null,
  };
}

const nf = new Intl.NumberFormat("fr-FR");

/** Phrase prête à réutiliser : seulement les retours obtenus, jamais le nombre d'entreprises contactées (demande du fondateur). */
export function campaignPitch(t: CampaignTotals): string | null {
  if (!t.since || !t.useful) return null;
  const since = new Date(`${t.since}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" }).replace(/^1 /, "1er ");
  const n = t.useful;
  return `Depuis le ${since}, les campagnes de visibilité LinkProB2B ont déjà apporté ${nf.format(n)} prise${n > 1 ? "s" : ""} de contact à nos clients : réponses favorables, questions et demandes de mise en relation.`;
}
