/**
 * Page « Évolution » de l'administration : périodes proposées, découpage, interprétation et projection.
 * Fonctions pures (testées) : la page ne fait que lire les séries réelles et les afficher.
 */
export type Period = { key: string; label: string; hours: number };

const H = 1, D = 24, W = 7 * D, M = 30 * D;
export const PERIODS: Period[] = [
  { key: "24h", label: "24 h", hours: 24 * H },
  { key: "48h", label: "48 h", hours: 48 * H },
  { key: "72h", label: "72 h", hours: 72 * H },
  ...[1, 2, 3, 4].map((n) => ({ key: `${n}s`, label: `${n} semaine${n > 1 ? "s" : ""}`, hours: n * W })),
  ...Array.from({ length: 13 }, (_, i) => i + 1).map((n) => ({ key: `${n}m`, label: `${n} mois`, hours: n * M })),
];
export const DEFAULT_PERIOD = "1m";
export const periodByKey = (k: string | undefined) => PERIODS.find((p) => p.key === k) ?? PERIODS.find((p) => p.key === DEFAULT_PERIOD)!;

/** Taille d'une tranche : assez fine pour voir l'évolution, assez large pour rester lisible (≤ ~31 barres). */
export function stepFor(hours: number): { interval: string; label: string; hours: number } {
  if (hours <= 72) return { interval: hours <= 24 ? "1 hour" : "3 hours", label: hours <= 24 ? "heure" : "3 heures", hours: hours <= 24 ? 1 : 3 };
  if (hours <= 31 * D) return { interval: "1 day", label: "jour", hours: D };
  if (hours <= 4 * M) return { interval: "7 days", label: "semaine", hours: W };
  return { interval: "30 days", label: "mois", hours: M };
}

const pct = (a: number, b: number) => (b === 0 ? (a === 0 ? 0 : null) : Math.round(((a - b) / b) * 100));
const nf = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });

/** Tendance linéaire (moindres carrés) : pente par tranche. */
export function slope(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const mx = (n - 1) / 2;
  const my = values.reduce((s, v) => s + v, 0) / n;
  let num = 0, den = 0;
  values.forEach((v, i) => {
    num += (i - mx) * (v - my);
    den += (i - mx) ** 2;
  });
  return den ? num / den : 0;
}

/**
 * Lecture en français simple : première moitié de la période contre la seconde, puis projection
 * « si on continue comme ça » (tendance linéaire, jamais négative), présentée comme une estimation.
 */
export function interpret(values: number[], unit: string, stepLabel: string, money = false): { change: string; projection: string | null } {
  const fmt = (n: number) => (money ? `${nf(n)} €` : nf(n));
  const total = values.reduce((s, v) => s + v, 0);
  if (values.length < 4 || total === 0)
    return { change: total === 0 ? `Aucun ${unit} sur cette période.` : `Pas assez de points pour mesurer une tendance (${fmt(total)} au total).`, projection: null };
  const half = Math.floor(values.length / 2);
  const a = values.slice(0, half).reduce((s, v) => s + v, 0);
  const b = values.slice(values.length - half).reduce((s, v) => s + v, 0);
  const p = pct(b, a);
  const change =
    p === null
      ? `${fmt(b)} ${unit} sur la seconde moitié de la période, contre 0 sur la première.`
      : p === 0
        ? `Stable : ${fmt(a)} puis ${fmt(b)} ${unit} sur chaque moitié de la période.`
        : `${p > 0 ? "En hausse" : "En baisse"} de ${Math.abs(p)} % : ${fmt(a)} ${unit} sur la première moitié de la période, ${fmt(b)} sur la seconde.`;
  // Projection sur les mêmes tranches, à partir de la moyenne récente et de la tendance
  const s = slope(values);
  const recent = values.slice(-Math.max(2, Math.ceil(values.length / 4)));
  const base = recent.reduce((x, v) => x + v, 0) / recent.length;
  const next = (k: number) => Math.max(0, base + s * k);
  const sumNext = (k: number) => Array.from({ length: k }, (_, i) => next(i + 1)).reduce((x, v) => x + v, 0);
  const n1 = values.length;
  const projection = `Si le rythme actuel continue : environ ${fmt(Math.round(sumNext(n1)))} ${unit} sur une période équivalente à venir (≈ ${fmt(Math.round(next(1)))} par ${stepLabel}). Estimation, pas une promesse.`;
  return { change, projection };
}
