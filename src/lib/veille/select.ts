/**
 * Sélection des opportunités de la veille : uniquement des annonces réelles, ouvertes et publiques,
 * choisies selon les critères explicitement renseignés (préférences de veille), à défaut les
 * données professionnelles réelles (secteurs et région de l'entreprise), sinon une sélection
 * générale récente et variée. Jamais d'annonce déjà envoyée au même destinataire.
 */
export type VeilleOpportunity = {
  id: string;
  title: string;
  summary: string | null;
  description: string | null;
  sector_slug: string | null;
  region: string | null;
  department_code: string | null;
  city: string | null;
  type: string;
  published_at: string | null;
  response_deadline: string | null;
  origin: string;
  external_buyer_name: string | null;
  source: string | null;
};

export type VeilleCriteria = { sectors: string[]; regions: string[]; types: string[]; keywords: string[]; departments?: string[]; /** Au moins un mot-clé doit apparaître (mots du métier tirés des alertes) */ requireKeyword?: boolean };
export type CriteriaBasis = "preferences" | "entreprise" | null;

export type AudienceMember = {
  user_id: string;
  email: string;
  full_name: string;
  frequency: string;
  sectors: string[];
  regions: string[];
  types: string[];
  keywords: string[];
  company_name: string | null;
  company_sectors: string[];
  company_region: string | null;
  consent: string;
  /** Département de l'entreprise */
  company_department?: string | null;
  /** Critères des alertes actives de la personne (départements, secteurs, mots du métier) */
  alert_departments?: string[];
  alert_sectors?: string[];
  alert_terms?: string[];
};

/** Secteurs trop généraux pour choisir des offres quand l'entreprise en a un plus précis (ex. « Services aux entreprises »). */
const GENERIC_SECTORS = new Set(["services-aux-entreprises", "autres"]);
/** Retire les secteurs généraux s'il reste au moins un secteur précis. */
export function preciseSectors(sectors: readonly string[]): string[] {
  const precise = sectors.filter((s) => !GENERIC_SECTORS.has(s));
  return precise.length ? precise : [...sectors];
}

export const MAX_ITEMS = 10;
/** Newsletter : en dessous de ce nombre d'annonces pertinentes, rien n'est envoyé à la personne. */
export const MIN_NEWSLETTER_ITEMS = 3;
export const MIN_DAILY_ITEMS = 1;

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Critères de la veille, du plus précis au plus général : préférences de veille explicites, sinon les alertes
 * actives de la personne (département, secteur, mots du métier), sinon l'entreprise (secteurs précis et son
 * département, à défaut sa région). Un secteur général (« Services aux entreprises ») ne sert plus à choisir
 * des offres quand un secteur précis existe : il ramenait de l'intérim ou de l'archivage à un nettoyeur.
 */
export function criteriaFor(
  m: Pick<AudienceMember, "sectors" | "regions" | "types" | "keywords" | "company_sectors" | "company_region" | "company_department" | "alert_departments" | "alert_sectors" | "alert_terms">,
): { criteria: VeilleCriteria; basis: CriteriaBasis } {
  const explicit = { sectors: preciseSectors(m.sectors ?? []), regions: m.regions ?? [], types: m.types ?? [], keywords: (m.keywords ?? []).map((k) => k.trim()).filter((k) => k.length >= 2) };
  if (explicit.sectors.length || explicit.regions.length || explicit.types.length || explicit.keywords.length) {
    // Préférences sans zone : la zone de l'entreprise s'applique (département, à défaut région)
    const zone = explicit.regions.length ? {} : m.company_department ? { departments: [m.company_department] } : m.company_region ? { regions: [m.company_region] } : {};
    return { criteria: { ...explicit, ...zone }, basis: "preferences" };
  }
  const alertSectors = preciseSectors(m.alert_sectors ?? []);
  if (alertSectors.length || (m.alert_terms ?? []).length) {
    const deps = (m.alert_departments ?? []).length ? m.alert_departments! : m.company_department ? [m.company_department] : [];
    // Mots du métier des alertes : une offre doit en contenir au moins un (le secteur seul est trop large)
    const terms = (m.alert_terms ?? []).filter((k) => k.trim().length >= 3);
    return {
      criteria: { sectors: alertSectors, regions: deps.length || !m.company_region ? [] : [m.company_region], types: [], keywords: terms, departments: deps, requireKeyword: terms.length > 0 },
      basis: "preferences",
    };
  }
  if (m.company_sectors?.length) {
    return {
      criteria: { sectors: preciseSectors(m.company_sectors), regions: m.company_department || !m.company_region ? [] : [m.company_region], types: [], keywords: [], departments: m.company_department ? [m.company_department] : [] },
      basis: "entreprise",
    };
  }
  return { criteria: { sectors: [], regions: [], types: [], keywords: [] }, basis: null };
}

/** Score d'une annonce pour des critères ; null si elle ne correspond pas. */
export function matchScore(o: VeilleOpportunity, c: VeilleCriteria): number | null {
  let score = 0;
  if (c.sectors.length) {
    if (!o.sector_slug || !c.sectors.includes(o.sector_slug)) return null;
    score += 3;
  }
  if (c.departments?.length) {
    if (!o.department_code || !c.departments.includes(o.department_code)) return null;
    score += 3;
  }
  if (c.regions.length) {
    if (!o.region || !c.regions.includes(o.region)) return null;
    score += 2;
  }
  if (c.types.length) {
    if (!c.types.includes(o.type)) return null;
    score += 1;
  }
  if (c.keywords.length) {
    const text = norm(`${o.title} ${o.summary ?? ""} ${(o.description ?? "").slice(0, 1500)}`);
    const hits = c.keywords.filter((k) => text.includes(norm(k))).length;
    // Mots-clés seuls : au moins un doit apparaître ; sinon ils départagent seulement
    if (!hits && (c.requireKeyword || (!c.sectors.length && !c.regions.length && !c.types.length))) return null;
    score += hits * 3;
  }
  // Besoin publié par une entreprise inscrite : mis en avant (une mise en relation est attendue)
  if (o.origin === "INTERNAL") score += 4;
  return score;
}

const dedupKey = (o: VeilleOpportunity) => norm(`${o.title}|${o.external_buyer_name ?? ""}`).replace(/[^a-z0-9|]+/g, " ").trim();

/** Annonces encore valables : ouvertes au moins jusqu'à après-demain, source citée si externe, sans doublon. */
export function cleanPool(pool: VeilleOpportunity[], now = new Date()): VeilleOpportunity[] {
  const limit = now.getTime() + 2 * 86_400_000;
  const seen = new Set<string>();
  const out: VeilleOpportunity[] = [];
  for (const o of pool) {
    if (o.response_deadline && new Date(o.response_deadline).getTime() < limit) continue;
    if (o.origin === "EXTERNAL" && !o.source) continue;
    if (o.title.trim().length < 8) continue;
    const k = dedupKey(o);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(o);
  }
  return out;
}

/** Projet d'achat public à venir (APProch) : consultation pas encore ouverte. */
export const isUpcoming = (o: Pick<VeilleOpportunity, "summary">) => (o.summary ?? "").startsWith("Projet à venir");
/** Au plus 2 projets à venir par veille : les offres ouvertes restent majoritaires. */
const MAX_UPCOMING = 2;
function capUpcomingFilter() {
  let n = 0;
  return (o: VeilleOpportunity) => !isUpcoming(o) || ++n <= MAX_UPCOMING;
}

const recent = (a: VeilleOpportunity, b: VeilleOpportunity) => (b.published_at ?? "").localeCompare(a.published_at ?? "");

export function selectOpportunities(pool: VeilleOpportunity[], c: VeilleCriteria, basis: CriteriaBasis, exclude: Set<string>, max = MAX_ITEMS): VeilleOpportunity[] {
  const available = pool.filter((o) => !exclude.has(o.id));
  if (basis) {
    return available
      .map((o) => ({ o, s: matchScore(o, c) }))
      .filter((x): x is { o: VeilleOpportunity; s: number } => x.s !== null)
      .sort((a, b) => b.s - a.s || recent(a.o, b.o))
      .map((x) => x.o)
      .filter(capUpcomingFilter())
      .slice(0, max);
  }
  // Sélection générale : besoins d'entreprises inscrites d'abord, puis récentes avec résumé et date limite, 2 au plus par secteur
  const ranked = [...available].sort(
    (a, b) => Number(b.origin === "INTERNAL") - Number(a.origin === "INTERNAL") || Number(Boolean(b.summary && b.response_deadline)) - Number(Boolean(a.summary && a.response_deadline)) || recent(a, b),
  );
  const perSector = new Map<string, number>();
  const out: VeilleOpportunity[] = [];
  const keep = capUpcomingFilter();
  for (const o of ranked) {
    if (!keep(o)) continue;
    const k = o.sector_slug ?? "autre";
    if ((perSector.get(k) ?? 0) >= 2) continue;
    perSector.set(k, (perSector.get(k) ?? 0) + 1);
    out.push(o);
    if (out.length >= max) break;
  }
  return out;
}
