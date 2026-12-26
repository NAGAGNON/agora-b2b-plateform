import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { REGIONS, slugify } from "@/lib/geo";

export type BuyerSummary = { name: string; slug: string; region: string | null; open: number; total: number; /** Clé de regroupement des variantes d'écriture (calculée une fois, gardée en cache) */ key?: string };

/** L'API de la base renvoie au plus 1 000 lignes par lecture, quelle que soit la limite demandée. */
const PAGE = 1000;

/**
 * Tous les acheteurs publics référencés (nom, région, marchés ouverts), en cache une heure.
 * Lecture par tranches : en une seule lecture, seuls les 1 000 premiers arrivaient, et les pages des
 * 4 500 autres n'étaient reliées à aucune page région (Google les trouvait mal).
 */
export const allBuyers = unstable_cache(
  async (): Promise<BuyerSummary[]> => {
    const db = createAdminClient();
    const all: BuyerSummary[] = [];
    for (let page = 0; page < 20; page++) {
      // Tri par adresse : un ordre stable d'une tranche à l'autre (ni doublon, ni oubli)
      const { data, error } = await db.rpc("public_buyers", { p_limit: 20000, p_offset: 0 }).order("slug").range(page * PAGE, page * PAGE + PAGE - 1);
      if (error) throw error;
      all.push(...(data ?? []).map((x) => ({ name: x.name, slug: x.slug, region: x.region, open: Number(x.open_count), total: Number(x.total_count), key: looseBuyerKey(x.slug) })));
      if ((data ?? []).length < PAGE) break;
    }
    return all;
  },
  ["public-buyers-all-v2"],
  { revalidate: 3600 },
);

/** Page « acheteurs d'une région » : chaque région, plus « national » pour les acheteurs sans région. */
export const NATIONAL_BUYERS = { slug: "national", name: "France entière" } as const;
export function buyerRegionSlug(region: string | null): string {
  return region ? (REGIONS.find((r) => r.name === region)?.slug ?? slugify(region)) : NATIONAL_BUYERS.slug;
}

/**
 * Même acheteur écrit de deux façons (« CHU de Dijon Bourgogne » / « CHU Dijon Bourgogne ») : deux adresses
 * qui se partagent les visites Google. Clé sans les petits mots, et sans tenir compte de leur ordre
 * (« Université d'Avignon » / « Avignon Université »), pour les regrouper.
 */
export function looseBuyerKey(slug: string): string {
  let k = `-${slug}-`;
  for (let i = 0; i < 3; i++) k = k.replace(/-(de|du|des|la|le|les|l|d|et)-/g, "-");
  return k.replace(/^-+|-+$/g, "").split("-").sort().join("-");
}

/** Une seule entrée par acheteur : celle qui a le plus d'annonces parmi ses variantes d'écriture. */
export function mainBuyers<T extends { slug: string; total: number; key?: string }>(all: T[]): T[] {
  const best = new Map<string, T>();
  for (const b of all) {
    const k = b.key ?? looseBuyerKey(b.slug);
    const cur = best.get(k);
    if (!cur || b.total > cur.total || (b.total === cur.total && b.slug.localeCompare(cur.slug) < 0)) best.set(k, b);
  }
  return [...best.values()];
}

/** Adresse principale d'un acheteur : celle qui a le plus d'annonces parmi ses variantes d'écriture. */
export function canonicalBuyerSlug<T extends { slug: string; total: number; key?: string }>(slug: string, all: T[]): string {
  const k = looseBuyerKey(slug);
  const same = all.filter((b) => (b.key ?? looseBuyerKey(b.slug)) === k);
  if (same.length < 2) return slug;
  return same.sort((a, b) => b.total - a.total || a.slug.localeCompare(b.slug))[0].slug;
}
