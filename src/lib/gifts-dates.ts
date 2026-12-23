/** Cadeaux de fin d'année : jours d'ouverture (heure de Paris, inclus). */
export const GIFTS = {
  noel: { key: "noel-2026", from: "2026-12-25", until: "2027-01-15" },
  "nouvel-an": { key: "nouvel-an-2027", from: "2027-01-01", until: "2027-03-31" },
} as const;
export type Occasion = keyof typeof GIFTS;

export const parisDay = (now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export function giftState(occasion: Occasion, now = new Date()): "SOON" | "OPEN" | "OVER" {
  const day = parisDay(now);
  return day < GIFTS[occasion].from ? "SOON" : day > GIFTS[occasion].until ? "OVER" : "OPEN";
}

/** Le cadeau du nouvel an est en préparation : aucun e-mail tant que sa page n'est pas en ligne. */
const NEW_YEAR_READY = false;

/** Vœux à envoyer aujourd'hui (le jour même uniquement, jamais en retard). */
export function greetingToday(now = new Date()): Occasion | null {
  const day = parisDay(now);
  return day === GIFTS.noel.from ? "noel" : NEW_YEAR_READY && day === GIFTS["nouvel-an"].from ? "nouvel-an" : null;
}
