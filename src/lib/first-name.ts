/**
 * Prénom sûr à partir d'un nom complet, sinon null (« Joyeux Noël » tout court plutôt qu'un nom de famille ou un
 * nom de société). Sûr : exactement un mot en minuscules à côté d'un nom tout en capitales (« VIAUD Cedric »).
 */
export function safeFirstName(full: string | null | undefined): string | null {
  const words = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 4 || !words.every((w) => /^[\p{L}'’-]{2,}$/u.test(w))) return null;
  const upper = words.filter((w) => w === w.toUpperCase());
  const lower = words.filter((w) => w !== w.toUpperCase());
  return upper.length >= 1 && lower.length === 1 && /^\p{Lu}/u.test(lower[0]!) ? lower[0]! : null;
}
