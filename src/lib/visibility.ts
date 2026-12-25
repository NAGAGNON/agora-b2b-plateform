/**
 * Offre « Visibilité » : présentation de l'entreprise (ou d'un besoin) à un nombre d'entreprises chaque
 * jour, et/ou affichage « À la une ». Gratuite pendant la phase de lancement ; les prix ci-dessous
 * (hors taxes) s'appliqueront au lancement payant, après validation du propriétaire.
 */
/** Toutes les valeurs connues (anciennes campagnes comprises). */
export const DAILY_OPTIONS = [0, 5, 10, 20, 40, 50, 80, 100, 200, 300, 400, 500] as const;
/** Choix proposés pour une nouvelle campagne (décision du 16/12) : 20, 50 ou 100 nouvelles entreprises par jour. */
export const CHOOSABLE_DAILY = [0, 20, 50, 100] as const;
/** Plafond réel d'envoi par campagne et par jour (anciennes campagnes à 200-500 comprises). */
export const MAX_DAILY_SEND = 100;
export const FEATURED_OPTIONS = [0, 7, 14, 30, 60] as const;
export const DURATION_OPTIONS = [7, 14, 30, 60] as const;
export type Daily = (typeof DAILY_OPTIONS)[number];
export type Featured = (typeof FEATURED_OPTIONS)[number];
export type Duration = (typeof DURATION_OPTIONS)[number];

/** Prix HT par jour selon le nombre d'entreprises présentées chaque jour. */
export const PRESENTATION_DAY_PRICE: Record<Daily, number> = { 0: 0, 5: 1.5, 10: 2.5, 20: 4, 40: 7, 50: 8, 80: 13, 100: 15, 200: 32.5, 300: 48.75, 400: 65, 500: 81.25 };
/** Palier « Intensif » (le plus de présentations). */
export const INTENSIVE_DAILY: Daily = 100;
/** Prix HT par jour d'affichage « À la une ». */
export const FEATURED_DAY_PRICE = 1;

/**
 * Prix forfaitaires d'une campagne (décision du fondateur du 16/12, appliqués au lancement payant) :
 * 149 € HT les 14 jours, 249 € HT le mois. Autres durées : au prorata du tarif mensuel.
 */
export const CAMPAIGN_PRICE_HT: Partial<Record<Duration, number>> = { 14: 149, 30: 249 };
/** Grille par volume (20 / 50 / 100 entreprises par jour) : plus de volume et plus long = plus cher. */
export const CAMPAIGN_GRID_HT: Record<20 | 50 | 100, Record<Duration, number>> = {
  20: { 7: 89, 14: 149, 30: 249, 60: 449 },
  50: { 7: 149, 14: 249, 30: 399, 60: 699 },
  100: { 7: 229, 14: 399, 30: 649, 60: 1149 },
};
const tier = (daily: Daily): 20 | 50 | 100 => (daily <= 20 ? 20 : daily <= 50 ? 50 : 100);

export function boostPrice(daily: Daily, featured: Featured, duration: Duration): number {
  const campaign = daily ? CAMPAIGN_GRID_HT[tier(daily)][duration] : 0;
  // « À la une » inclus dans le forfait ; vendu seul au prix par jour
  return Math.round((daily ? campaign : FEATURED_DAY_PRICE * featured) * 100) / 100;
}

/** Nombre maximal d'entreprises présentées sur toute la durée. */
export const totalPresentations = (daily: Daily, duration: Duration) => daily * duration;

/**
 * Avancement d'une campagne. Les campagnes prolongées durent plus que leur formule : on suit alors les vraies dates,
 * jamais « 772 présentations sur 600 prévues » ni « jour 30 sur 30 » pour une campagne qui continue.
 */
export function campaignProgress(
  b: { starts_at: string | null; ends_at: string | null; duration_days: number; daily_presentations: number },
  done: number,
  now: number,
): { day: number; days: number; planned: number; extended: boolean; pct: number } {
  const start = b.starts_at ? Date.parse(b.starts_at) : NaN;
  const end = b.ends_at ? Date.parse(b.ends_at) : NaN;
  const real = Number.isNaN(start) || Number.isNaN(end) ? b.duration_days : Math.round((end - start) / 86_400_000);
  const extended = real > b.duration_days + 1;
  const days = extended ? real : b.duration_days;
  const day = Number.isNaN(start) ? 0 : Math.min(days, Math.max(1, Math.floor((now - start) / 86_400_000) + 1));
  const planned = extended ? 0 : totalPresentations(b.daily_presentations as Daily, b.duration_days as Duration);
  const share = planned ? done / planned : days ? day / days : 0;
  return { day, days, planned, extended, pct: Math.min(100, Math.round(share * 100)) };
}

export const BOOST_STATUS_LABEL: Record<string, string> = {
  PENDING: "En attente",
  ACTIVE: "En cours",
  ENDED: "Terminée",
  REJECTED: "Non retenue",
  CANCELLED: "Annulée",
};

/** Offre proposée à la création de l'entreprise (cochée par la personne, jamais d'office). */
export const STARTER_BOOST: { daily: Daily; featured: Featured; duration: Duration } = { daily: 20, featured: 7, duration: 14 };

/**
 * Prix après déduction des présentations incluses dans l'abonnement (Pro / Business) : les présentations
 * couvertes ne sont pas facturées ; la mise en avant « À la une » reste au prix normal.
 */
export function boostPriceWithIncluded(daily: Daily, featured: Featured, duration: Duration, includedLeft: number) {
  const total = totalPresentations(daily, duration);
  const covered = Math.max(0, Math.min(includedLeft, total));
  const perPresentation = daily ? PRESENTATION_DAY_PRICE[daily] / daily : 0;
  const price = Math.max(0, Math.round((boostPrice(daily, featured, duration) - covered * perPresentation) * 100) / 100);
  return { price, covered };
}

/** Argument commercial honnête : taille réelle de la base (arrondie vers le bas, jamais gonflée). */
export function reachLabel(reach: { total: number; reachable: number } | null): string | null {
  if (!reach || !reach.total) return null;
  const down = (n: number) => (n >= 100_000 ? Math.floor(n / 10_000) * 10_000 : n >= 10_000 ? Math.floor(n / 1_000) * 1_000 : n);
  const nf = (n: number) => n.toLocaleString("fr-FR");
  return `Plus de ${nf(down(reach.total))} entreprises françaises référencées, dont ${nf(down(reach.reachable))} joignables par e-mail`;
}

/** Objectif de la campagne : oriente le texte proposé et le message affiché aux entreprises. */
export const OBJECTIVES = [
  { value: "CLIENTS", label: "Trouver des clients", hint: "Des entreprises qui ont besoin de vos services" },
  { value: "SOUS_TRAITANTS", label: "Trouver des sous-traitants", hint: "Des entreprises pour réaliser une partie de vos chantiers" },
  { value: "PARTENAIRES", label: "Trouver des partenaires", hint: "Pour répondre à plusieurs à des marchés" },
] as const;
export type Objective = (typeof OBJECTIVES)[number]["value"];

/** Trois formules prêtes (le détail reste réglable) : présentations par jour, durée, jours « À la une ». */
export const FORMULAS: { key: string; label: string; daily: Daily; duration: Duration; featured: Featured; recommended?: boolean }[] = [
  { key: "essentielle", label: "Essentielle", daily: 20, duration: 14, featured: 7 },
  { key: "croissance", label: "Croissance", daily: 50, duration: 30, featured: 14, recommended: true },
  { key: "intensive", label: "Intensive", daily: 100, duration: 30, featured: 30 },
];

/** Limites de l'annonce (identiques aux contrôles de la base). */
export const AD_LIMITS = { title: 90, point: 80, text: 800 } as const;

/**
 * Contrôle automatique d'une annonce avant la relecture de l'équipe : les e-mails partent au nom de
 * LinkProB2B, donc pas de lien extérieur ni de coordonnées (le contact passe par la messagerie du site),
 * pas de texte en majuscules ni de promesse chiffrée invérifiable.
 */
export function adIssues(ad: { title: string; points: string[]; text: string }): string[] {
  const all = [ad.title, ...ad.points, ad.text].join(" ");
  const issues: string[] = [];
  if (/(https?:\/\/|www\.|\b[a-z0-9-]+\.(fr|com|net|org|io|eu)\b)/i.test(all)) issues.push("Retirez les liens vers d'autres sites : les entreprises vous contactent par LinkProB2B.");
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(all) || /(?:\+33|0)\s*[1-9](?:[\s.-]*\d{2}){4}/.test(all)) issues.push("Retirez l'adresse e-mail et le téléphone : les entreprises vous écrivent par la messagerie du site.");
  const shouting = [ad.title, ...ad.points, ad.text].some((f) => {
    const letters = f.replace(/[^A-Za-zÀ-ÿ]/g, "");
    return letters.length > 12 && letters.replace(/[^A-ZÀ-Ý]/g, "").length / letters.length > 0.6;
  });
  if (shouting) issues.push("Évitez d'écrire en majuscules.");
  if (/\b(garanti|100 ?%|meilleur prix|n°1|numéro 1)\b/i.test(all)) issues.push("Évitez les promesses impossibles à vérifier (« garanti », « n°1 », « 100 % »…).");
  // Présentation arrivée pile à la limite : très probablement coupée (texte collé trop long)
  if (ad.text.trim().length >= AD_LIMITS.text && !/[.!?…)»"]$/.test(ad.text.trim()))
    issues.push(`Votre présentation est coupée à ${AD_LIMITS.text} caractères : raccourcissez-la pour qu'elle se termine par une phrase complète.`);
  return issues;
}

/** Pas d'estimation affichée si elle annonce moins de réponses que cela : le formulaire montre alors les retours déjà obtenus. */
const MIN_REPLIES_SHOWN = 2;

/**
 * Estimation d'une campagne à partir des vrais résultats des derniers envois du site (visites et
 * réponses mesurées) : fourchette, jamais une promesse. Rien si le résultat attendu est trop faible.
 */
export function campaignEstimate(presentations: number, rates: { visit: number; reply: number } | null) {
  if (!rates || presentations <= 0) return null;
  const range = (r: number) => {
    const mid = presentations * r;
    return { low: Math.floor(mid * 0.7), high: Math.max(1, Math.ceil(mid * 1.3)) };
  };
  const replies = range(rates.reply);
  return replies.low < MIN_REPLIES_SHOWN ? null : { visits: range(rates.visit), replies };
}

/** Entreprises réellement contactées : envois du lundi au vendredi seulement. */
export const contactedCompanies = (daily: number, duration: number) => daily * Math.round((duration * 5) / 7);
