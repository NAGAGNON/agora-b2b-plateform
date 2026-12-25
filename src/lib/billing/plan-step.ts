import "server-only";
import { cardTrial } from "@/lib/billing/card-trial";
import { logServerError } from "@/lib/errors";

/**
 * Juste après l'inscription, une fois l'offre payante lancée : la page des prix (Gratuit, ou essai avec carte),
 * puis la page prévue. Avant le lancement, on va directement à la page prévue.
 */
export async function planStep(landing: string): Promise<string> {
  // Formule déjà choisie sur la page Tarifs : on ne redemande pas
  if (landing.startsWith("/essai")) return landing;
  const on = await cardTrial().then((t) => t.enabled, (e) => (logServerError("plan step", e), false));
  return on ? `/formule?${new URLSearchParams({ suite: landing })}` : landing;
}
