/** Mise en page des articles : choisit la présentation d'une liste selon son contenu, sans toucher aux textes. */
export type ListKind = "steps" | "avoid" | "limits" | "choices" | "cards" | "check";

/** Identifiant de section pour le sommaire (« Les 6 étapes » → « les-6-etapes »). */
export function anchor(heading: string): string {
  return heading
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** « Kbis : extrait d'immatriculation » → libellé et explication. Rien si la phrase n'est pas construite ainsi. */
export function splitLabel(text: string): { label: string; text: string } | null {
  const i = text.indexOf(" : ");
  if (i < 2 || i > 90) return null;
  const rest = text.slice(i + 3).trim();
  if (!rest || /[.!?]\s/.test(text.slice(0, i))) return null;
  return { label: text.slice(0, i).trim(), text: rest.charAt(0).toUpperCase() + rest.slice(1) };
}

/** « 2. TED, le journal officiel » → numéro et titre. */
export function splitNumber(heading: string): { number: string | null; title: string } {
  const m = heading.match(/^(\d+)\.\s+(.+)$/);
  return m ? { number: m[1], title: m[2] } : { number: null, title: heading };
}

export function listKind(heading: string, items: string[]): ListKind {
  if (/erreur|éviter/i.test(heading)) return "avoid";
  if (/limites/i.test(heading)) return "limits";
  if (/étapes|^comment (répondre|les contacter)|^construire/i.test(heading)) return "steps";
  const labelled = items.filter((x) => splitLabel(x)).length;
  if (items.length > 1 && labelled === items.length) return /selon votre situation/i.test(heading) ? "choices" : "cards";
  return "check";
}

/** Temps de lecture, à 200 mots par minute. */
export function readingMinutes(texts: (string | undefined)[]): number {
  const words = texts.filter(Boolean).join(" ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

/** « 28 décembre 2026 » → jour et mois abrégé, pour une vignette de date. */
export function dateTile(value: string): { day: string; month: string } | null {
  const m = value.match(/^(\d{1,2})(?:er)?\s+(\p{L}+)/u);
  if (!m) return null;
  const month = m[2].toLowerCase();
  const short: Record<string, string> = { janvier: "janv.", février: "févr.", juillet: "juil.", septembre: "sept.", octobre: "oct.", novembre: "nov.", décembre: "déc." };
  return { day: m[1], month: short[month] ?? month };
}

/** Retire les tournures mécaniques des analyses déjà publiées (« graphique généré automatiquement à partir de ces données »). */
export function tidyText(text: string): string {
  return text
    .replace(/, générée?s? automatiquement(?: à partir (?:de ces|des mêmes) données)?,/g, "")
    .replace(/ générée?s? automatiquement(?: à partir (?:de ces|des mêmes) données)?/g, "")
    .replace(/ automatiquement sous cet article/g, " plus bas sur cette page");
}

/** Espaces insécables du français : « : », « ? », « % » ou « € » ne passent jamais seuls à la ligne. */
export function typo(text: string): string {
  return text.replace(/ ([:;?!»%€])/g, "\u00a0$1").replace(/« /g, "«\u00a0");
}
