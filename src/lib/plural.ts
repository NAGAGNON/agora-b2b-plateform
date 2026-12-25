/** « 1 alerte », « 3 alertes » : jamais de « (s) » affiché. Le pluriel s'ajoute à chaque mot, sauf forme donnée. */
export function plural(n: number, words: string, many?: string): string {
  const w = n > 1 ? (many ?? words.split(" ").map((x) => `${x}s`).join(" ")) : words;
  return `${n.toLocaleString("fr-FR")} ${w}`;
}
