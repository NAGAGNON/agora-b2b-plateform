/**
 * Familles de secteurs : regroupement des secteurs d'activité en grandes familles de métiers,
 * pour une recherche plus rapide (listes déroulantes, accueil). Un secteur absent d'une famille
 * (secteur ajouté depuis l'administration) est rangé dans « Autres secteurs ».
 */
export type SectorFamily = { slug: string; label: string; sectors: string[] };

export const SECTOR_FAMILIES: SectorFamily[] = [
  { slug: "industrie", label: "Industrie et production", sectors: ["maintenance-industrielle", "fournitures-industrielles", "sous-traitance-industrielle", "electricite-automatisme"] },
  { slug: "btp", label: "BTP et ingénierie", sectors: ["travaux-btp", "batiment-technique", "ingenierie-etudes"] },
  { slug: "energie-environnement", label: "Énergie et environnement", sectors: ["energie", "espaces-verts"] },
  { slug: "numerique", label: "Numérique et télécoms", sectors: ["informatique", "cybersecurite", "telecoms"] },
  { slug: "conseil-services", label: "Conseil, formation et finance", sectors: ["conseil", "formation", "assurances-finance", "services-aux-entreprises", "communication-evenementiel"] },
  { slug: "services-generaux", label: "Services généraux et logistique", sectors: ["transport-logistique", "nettoyage-proprete", "dechets-environnement", "securite-surete", "restauration-alimentation"] },
];

/** Secteurs rangés par famille, dans l'ordre des familles ; les secteurs inconnus vont dans « Autres secteurs ». */
export function groupSectors<S extends { slug: string }>(sectors: S[]): { family: SectorFamily; sectors: S[] }[] {
  const bySlug = new Map(sectors.map((s) => [s.slug, s]));
  const used = new Set<string>();
  const groups = SECTOR_FAMILIES.map((family) => {
    const list = family.sectors.map((slug) => bySlug.get(slug)).filter((s): s is S => Boolean(s));
    list.forEach((s) => used.add(s.slug));
    return { family, sectors: list };
  }).filter((g) => g.sectors.length > 0);
  const others = sectors.filter((s) => !used.has(s.slug));
  if (others.length) groups.push({ family: { slug: "autres", label: "Autres secteurs", sectors: others.map((s) => s.slug) }, sectors: others });
  return groups;
}

/** Secteurs trop généraux pour représenter une entreprise quand elle en a un plus précis. */
const GENERIC_SECTORS = new Set(["services-aux-entreprises", "autres"]);

/** Secteur principal affiché : le premier secteur précis, sinon le premier tout court. */
export function mainSector(sectors: readonly string[] | null | undefined): string | null {
  if (!sectors?.length) return null;
  return sectors.find((s) => !GENERIC_SECTORS.has(s)) ?? sectors[0];
}

/** Annonce « sous-traitance » du tableau de bord : visible une semaine (jusqu'au 17/12/2026 inclus). */
export function subcontractAnnounceActive(now: number = Date.now()): boolean {
  return now < Date.parse("2026-12-17T23:00:00Z");
}
