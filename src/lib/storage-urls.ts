/** URL publique d'un logo (bucket public), servie via le proxy /api/logos pour ne pas exposer l'URL Supabase. */
export function logoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  // Logo de la marque (compte officiel LinkProB2B) : fichier du site, pas du stockage
  if (path.startsWith("brand:")) return `/brand/${path.slice("brand:".length).replace(/[^a-z0-9._-]/gi, "")}`;
  return `/api/logos/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** Logo allégé pour les pages (256 px, logos blancs posés sur fond bleu nuit). Les e-mails gardent `logoUrl`. */
export function lightLogoUrl(path: string | null | undefined): string | null {
  const url = logoUrl(path);
  return url && !path!.startsWith("brand:") ? `${url}?s=256` : url;
}

/** Photo de profil d'un inscrit (bucket public), servie via /api/photos. */
export function avatarUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return `/api/photos/profil/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** Taille allégée d'une photo : largeur, ou « card » (recadrée pour les cartes de l'annuaire). */
export type PhotoSize = 640 | 1280 | "card";

/** Photo de prestation d'une entreprise (bucket public), servie via /api/photos. */
export function companyPhotoUrl(path: string | null | undefined, width?: PhotoSize): string | null {
  if (!path) return null;
  return `/api/photos/entreprise/${path.split("/").map(encodeURIComponent).join("/")}${width ? `?w=${width}` : ""}`;
}
