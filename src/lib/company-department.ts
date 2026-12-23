import communes from "@/data/communes.json";
import { departmentFromPostcode } from "@/lib/geo";

/**
 * Département d'une entreprise à partir de ce qu'elle a écrit (ville, code postal). Toutes les communes de France
 * (API officielle geo.api.gouv.fr, Licence Ouverte) : la table `places` ne connaît que les villes de plus de
 * 10 000 habitants, donc une entreprise d'une petite commune recevait des offres de toute la France.
 * Rien n'est deviné : un code postal inconnu (ville étrangère) ou un nom porté par plusieurs départements → null.
 */
const CODES = new Map<string, string>(Object.entries(communes.codes as Record<string, string>).flatMap(([dep, list]) => list.split(" ").map((c) => [c, dep] as [string, string])));
const NAMES = new Map<string, string>(Object.entries(communes.names as Record<string, string>).flatMap(([dep, list]) => list.split("|").map((n) => [n, dep] as [string, string])));

export const foldCity = (s: string) =>
  s
    .replace(/œ/gi, "oe")
    .replace(/æ/gi, "ae")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z ]+/g, " ")
    .replace(/\bst\b/g, "saint")
    .replace(/\bste\b/g, "sainte")
    .replace(/\s+/g, " ")
    .trim();

export function resolveDepartment(city: string | null | undefined, postalCode: string | null | undefined): string | null {
  const cp = (postalCode ?? "").replace(/\s/g, "").match(/^\d{5}$/)?.[0] ?? (city ?? "").match(/\b\d{5}\b/)?.[0];
  if (cp && CODES.has(cp)) return departmentFromPostcode(cp) ?? CODES.get(cp) ?? null;
  return city ? (NAMES.get(foldCity(city)) ?? null) : null;
}
