/**
 * Tri du plan du site envoyé à Google. Google ne lit qu'une partie de nos pages (21 378 connues mais jamais
 * lues au 26/12/2026) : on lui propose d'abord celles qu'il montre vraiment. Les pages retirées du plan
 * restent en ligne et reliées au reste du site ; rien n'est supprimé.
 *
 * Relevé du 26/12 (offres publiées du 07/10 au 10/12, comparées aux pages montrées par Google) :
 *  - projets à venir, sans acheteur ni dossier : 1 page montrée sur 3 677 ;
 *  - appels d'offres avec un acheteur connu : 184 sur 27 135, soit 25 fois plus souvent ;
 *  - acheteurs : sur un échantillon de 92 montrés par Google, 63 avaient cinq annonces ou plus et 1 seul n'en
 *    avait qu'une, alors que 1 121 acheteurs du plan (sur 5 536) étaient dans ce cas.
 */

/** Une offre qui ferme dans moins de 10 jours n'a presque aucune chance d'être montrée à temps. */
export const SITEMAP_MIN_DAYS_LEFT = 10;

/** Un acheteur entre au plan du site à partir de deux annonces (sa page a alors un vrai historique). */
export const SITEMAP_MIN_BUYER_NOTICES = 2;

/**
 * Filtre des offres du plan du site (syntaxe de l'API de la base) : besoins publiés par nos membres, toujours ;
 * marchés publics, s'il reste assez de temps pour répondre. Les projets à venir n'y sont pas.
 */
export function sitemapOfferFilter(now = new Date()): string {
  const limit = new Date(now.getTime() + SITEMAP_MIN_DAYS_LEFT * 86_400_000).toISOString();
  return `origin.eq.INTERNAL,and(type.eq.PUBLIC_TENDER,or(response_deadline.is.null,response_deadline.gt.${limit}))`;
}
