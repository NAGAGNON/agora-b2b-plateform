import { prettyCity } from "@/lib/outreach/names";

/**
 * Mise en forme des informations déclarées par les entreprises (fiche et annuaire). Beaucoup collent un texte
 * entier dans « Compétences » : il arrive découpé en morceaux, avec des signes de mise en page (« ### », « * »).
 * On nettoie la présentation, on écarte les morceaux de phrase illisibles ; rien n'est réécrit ni inventé.
 */

const MAX_ITEM = 60; // longueur à laquelle les compétences et certifications sont coupées à l'enregistrement
const MAX_TAGLINE = 160;
const FRAGMENT = /^(?:les?|la|l['’]|des|du|tout|et|ou|un|une|nous|je|nos|notre|votre|vos|à|en|dans|avec|pour|sans|aux?|améliorez)[\s'’]/i;

const lettersOf = (s: string) => s.replace(/[^\p{L}]/gu, "");

/** « NETTOYAGE DES VITRES » → « Nettoyage des vitres » ; les sigles courts (« IRVE », « RGE ») restent. */
function calm(s: string) {
  const l = lettersOf(s);
  return l.length >= 8 && l === l.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Compétences ou certifications lisibles, sans doublon, dans l'ordre choisi par l'entreprise. */
export function cleanItems(items: string[] | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  let cut = false;
  for (const raw of items ?? []) {
    const t = raw.replace(/\s+/g, " ").trim();
    const truncated = t.length === MAX_ITEM;
    const [head, ...tail] = t.split(/\s+:\s+/);
    // Suite d'une phrase coupée : « Réparation informatique : remplacement d'écrans » puis « claviers »
    const follows: boolean = cut && /^\p{Ll}/u.test(t);
    cut = follows || truncated || tail.length > 0;
    // « Réparation informatique : remplacement d'écrans » → « Réparation informatique »
    if (follows || (truncated && !tail.length) || (/^\p{Ll}/u.test(t) && /\.$/.test(t))) continue;
    const s = capital(calm(head.replace(/^[#*•\-–—\s]+/, "").replace(/\*\*/g, "").replace(/[\s.;,]+$/, "").trim()));
    if (s.length < 2 || /:$/.test(s) || FRAGMENT.test(s) || /^comp[ée]tences? et prestations?$/i.test(s) || /[.!?•*]\s/.test(s)) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

/** Texte de présentation : signes de mise en page retirés, paragraphes conservés. */
export function cleanText(raw: string | null | undefined): string {
  return (raw ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\*\*|__/g, "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^\s*[*-]\s+/gm, "• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Présentation vue sans compte : les lignes qui donnent un e-mail ou un téléphone sont réservées aux membres. */
export const withoutContacts = (text: string): string =>
  text
    .split("\n")
    .filter((l) => !/[\w.+-]+@[\w-]+\.\w|(?:\+33|\b0)\s?[1-9](?:[\s.-]?\d{2}){4}\b/.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Phrase d'accroche : majuscule au début, point final retiré ; coupée à l'enregistrement, elle s'arrête à la dernière phrase entière. */
export function cleanTagline(raw: string | null | undefined): string {
  let t = (raw ?? "").replace(/\s+/g, " ").trim();
  const stop = t.lastIndexOf(". ");
  if (t.length >= MAX_TAGLINE - 1 && !/[.!?]$/.test(t) && stop > 40) t = t.slice(0, stop + 1);
  t = t.replace(/(?<!\.)\.{1,2}$/, "");
  return t ? capital(calm(t)) : "";
}

/** « CHATELAUDREN » → « Chatelaudren », « Pusignan - 69330 » → « Pusignan », avec le département. */
export function placeLabel(city: string | null | undefined, department?: string | null): string {
  const c = capital(prettyCity((city ?? "").replace(/[\s,–-]*\(?\b\d{5}\b\)?/g, "").trim()));
  if (!c) return department ? `Département ${department}` : "";
  return department ? `${c} (${department})` : c;
}

/** Effectif saisi librement (« 10_19 », « 1 salarié », « 10 a 20 salaries ») ; null si aucun nombre lisible. */
export function peopleLabel(range: string | null | undefined): string | null {
  const n = (range ?? "").match(/\d+/g)?.map(Number);
  if (!n?.length || n.length > 2 || n[0] === 0) return null;
  return n.length === 2 && n[1] > n[0] ? `${n[0]} à ${n[1]}` : String(n[0]);
}

export type CompanyFact = { value: string; label: string; kind: "years" | "people" | "photos" | "certifications" };

/** Chiffres de l'entreprise : uniquement ceux qu'elle a renseignés. */
export function companyFacts(p: { foundedYear?: number | null; employees?: string | null; photos: number; certifications: number }, year = new Date().getFullYear()): CompanyFact[] {
  const age = p.foundedYear ? year - p.foundedYear : 0;
  const people = peopleLabel(p.employees);
  return [
    ...(age >= 2 && age < 300 ? [{ value: `${age} ans`, label: "d'activité", kind: "years" as const }] : []),
    ...(people && people !== "1" ? [{ value: people, label: "personnes", kind: "people" as const }] : []),
    ...(p.photos > 1 ? [{ value: String(p.photos), label: "réalisations en photo", kind: "photos" as const }] : []),
    ...(p.certifications > 1 ? [{ value: String(p.certifications), label: "certifications déclarées", kind: "certifications" as const }] : []),
  ];
}

/** Ce qui manque à la fiche, du plus utile au moins utile, avec l'endroit où l'ajouter. */
export function profileProgress(p: { logo: boolean; photos: number; tagline: boolean; description: boolean; skills: number; certifications: number; foundedYear: boolean; zone: boolean; phone: boolean; website: boolean }) {
  const steps: { done: boolean; weight: number; label: string }[] = [
    { done: p.photos > 0, weight: 20, label: "3 photos de vos réalisations" },
    { done: p.logo, weight: 15, label: "votre logo" },
    { done: p.description, weight: 15, label: "la présentation de votre entreprise" },
    { done: p.tagline, weight: 10, label: "une phrase d'accroche" },
    { done: p.skills > 0, weight: 15, label: "vos prestations" },
    { done: p.zone, weight: 5, label: "votre zone d'intervention" },
    { done: p.certifications > 0, weight: 5, label: "vos certifications" },
    { done: p.foundedYear, weight: 5, label: "votre année de création" },
    { done: p.phone, weight: 5, label: "votre téléphone" },
    { done: p.website, weight: 5, label: "votre site internet" },
  ];
  return { percent: steps.reduce((n, s) => n + (s.done ? s.weight : 0), 0), missing: steps.filter((s) => !s.done).map((s) => s.label) };
}
