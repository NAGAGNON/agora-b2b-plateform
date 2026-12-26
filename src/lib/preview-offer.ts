/**
 * Visiteur sans compte : une seule offre en aperçu (le temps de voir ce que le site apporte), puis un compte
 * est demandé pour les suivantes (décision du fondateur, 26/12/2026). Le navigateur retient seulement
 * l'identifiant de l'offre lue, 30 jours. Un moteur de recherche ne garde pas de cookie : il voit la même
 * page qu'une personne qui arrive pour la première fois.
 */
export const PREVIEW_COOKIE = "lp_apercu";
export const PREVIEW_DAYS = 30;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** L'aperçu a déjà servi pour une autre offre : celle-ci demande un compte. */
export function previewUsed(cookie: string | undefined, offerId: string): boolean {
  return Boolean(cookie && UUID.test(cookie) && cookie.toLowerCase() !== offerId.toLowerCase());
}
