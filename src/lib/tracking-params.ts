/** Paramètres de suivi (publicité, réseaux sociaux, liens de partage) : ce n'est pas un filtre de recherche. */
export const TRACKING_PARAM = /^(utm_[a-z]+|gclid|gbraid|wbraid|fbclid|msclkid|ref|_vercel_share)$/;

/** Filtres, recherche ou page suivante demandés (paramètres de suivi mis à part). */
export const hasListParams = (keys: Iterable<string>) => [...keys].some((k) => !TRACKING_PARAM.test(k) && !k.startsWith("_"));
