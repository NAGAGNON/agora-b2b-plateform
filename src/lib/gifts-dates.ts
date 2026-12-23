/** Cadeaux de fin d'année : jours d'ouverture (heure de Paris, inclus). */
export const GIFTS = {
  noel: { key: "noel-2026", from: "2026-12-25", until: "2027-01-14" },
} as const;
export type Occasion = keyof typeof GIFTS;

export const parisDay = (now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export function giftState(occasion: Occasion, now = new Date()): "SOON" | "OPEN" | "OVER" {
  const day = parisDay(now);
  return day < GIFTS[occasion].from ? "SOON" : day > GIFTS[occasion].until ? "OVER" : "OPEN";
}

/** Vœux à envoyer aujourd'hui (le jour même uniquement, jamais en retard). Nouvel an : rien tant que le fondateur n'a pas choisi. */
export function greetingToday(now = new Date()): Occasion | null {
  return parisDay(now) === GIFTS.noel.from ? "noel" : null;
}
