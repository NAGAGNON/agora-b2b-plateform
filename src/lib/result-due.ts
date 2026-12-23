const DAY = 86_400_000;

/**
 * Le résultat d'une candidature déposée est-il attendu ? 3 semaines après la date limite de l'offre ;
 * sans date limite connue, 6 semaines après le dépôt déclaré.
 */
export function resultDue(deadline: string | null | undefined, submittedAt: string | null | undefined, now: number): boolean {
  if (deadline) return new Date(deadline).getTime() + 21 * DAY < now;
  if (submittedAt) return new Date(submittedAt).getTime() + 42 * DAY < now;
  return false;
}
