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

/** E-mails de vœux : jour d'envoi (heure de Paris). Noël porte un cadeau, le nouvel an n'en a pas (choix du fondateur). */
export const GREETINGS = {
  noel: { key: "noel-2026", day: "2026-12-25" },
  "nouvel-an": { key: "nouvel-an-2027", day: "2027-01-01" },
} as const;

/** Vœux à envoyer aujourd'hui (le jour même uniquement, jamais en retard). */
export function greetingToday(now = new Date()): keyof typeof GREETINGS | null {
  const day = parisDay(now);
  return day === GREETINGS.noel.day ? "noel" : day === GREETINGS["nouvel-an"].day ? "nouvel-an" : null;
}
