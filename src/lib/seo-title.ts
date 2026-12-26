/** Longueur affichée par Google pour un titre (au-delà, il est coupé ou réécrit). */
export const TITLE_MAX = 65;

/** Raccourcis essayés l'un après l'autre : le sens ne change pas, le mot-clé et le lieu restent devant. */
const SHORTER: [RegExp, string][] = [
  [/marchés publics ouverts/i, "marchés ouverts"],
  [/opportunités ouvertes/i, "offres ouvertes"],
  [/,? (?:en )?France(?=[ ,:(…]|$)/, ""],
  [/analyse (?:du marché|des (?:marchés publics|marchés|opportunités|appels d'offres))/i, "analyse"],
  // Date en fin de titre (« en novembre 2026 », « (octobre 2026) », « – analyse d'octobre 2026 »)
  [/[ ,–—:(]*(?:analyse )?(?:en |de |d')?(?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre) \d{4}\)?$/i, ""],
];

/** Petits mots qui ne finissent jamais un titre (« …marchés ouverts en »). */
const DANGLING = /[\s,;:.(–—-]+(?:à|au|aux|avec|comment|dans|de|des|du|en|et|la|le|les|leur|où|ou|par|petite|pour|quand|qui|sur|un|une|l'|d'|y)?$/i;

/**
 * Titre pour Google (65 signes au plus), sans « … » au milieu d'une phrase : d'abord des raccourcis sans perte
 * de sens, puis une coupe à la dernière ponctuation, enfin une coupe à un mot entier.
 */
export function seoTitle(title: string, max = TITLE_MAX): string {
  let t = title.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  for (const [re, by] of SHORTER) {
    t = t.replace(re, by).replace(/\s+/g, " ").replace(/ ([,)])/g, "$1").trim();
    if (t.length <= max) return t;
  }
  const head = t.slice(0, max + 1);
  const stop = Math.max(head.lastIndexOf(" : "), head.lastIndexOf(" – "), head.lastIndexOf(" — "), head.lastIndexOf(", "));
  if (stop >= max * 0.55) return t.slice(0, stop);
  let cut = head.slice(0, head.lastIndexOf(" "));
  for (let i = 0; i < 4 && DANGLING.test(cut); i++) cut = cut.replace(DANGLING, "");
  return cut;
}
