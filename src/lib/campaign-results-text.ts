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

/** Phrase prête à réutiliser (rendez-vous, LinkedIn, comité) : rien tant qu'il n'y a pas de vrai retour à montrer. */
export function campaignPitch(t: CampaignTotals): string | null {
  if (!t.since || !t.presented || !t.useful) return null;
  const since = new Date(`${t.since}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" }).replace(/^1 /, "1er ");
  const clients = `${nf.format(t.clients)} entreprise${t.clients > 1 ? "s clientes" : " cliente"}`;
  const visits = t.visits ? `${nf.format(t.visits)} ${t.visits > 1 ? "ont" : "a"} regardé une fiche et ` : "";
  const answers = t.useful > 1 ? `${nf.format(t.useful)} ont répondu pour échanger ou demandé une mise en relation` : "1 a répondu pour échanger ou demandé une mise en relation";
  return `Depuis le ${since}, LinkProB2B a présenté ${clients} à ${nf.format(t.presented)} professionnels : ${visits}${answers}.`;
}
