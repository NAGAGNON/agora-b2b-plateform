/**
 * Pause du week-end des e-mails envoyés à l'initiative du site (prospection, veille, suivi des inscrits) :
 * samedi et dimanche, heure de Paris. Les professionnels lisent peu leurs e-mails le week-end et un
 * message reçu le samedi est noyé lundi matin. OUTREACH_WEEKEND_SENDS=1 lève la pause (tests).
 */
export function isWeekendPause(now = new Date()): boolean {
  if (process.env.OUTREACH_WEEKEND_SENDS === "1") return false;
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", weekday: "short" }).format(now);
  return day === "Sat" || day === "Sun" || isFeastDay(now);
}

/** 25 décembre et 1er janvier (heure de Paris) : seuls les vœux et les e-mails attendus partent, le reste attend. */
export function isFeastDay(now = new Date()): boolean {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", month: "2-digit", day: "2-digit" }).format(now);
  return date === "12-25" || date === "01-01";
}

/** Dimanche de Pâques (calendrier grégorien), en jours depuis le 1er janvier 1970. */
function easterDay(year: number): number {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1) / 86_400_000;
}

/** Jours fériés à date fixe, et les veilles de Noël et du Nouvel An (mois-jour). */
const FIXED_HOLIDAYS = new Set(["01-01", "05-01", "05-08", "07-14", "08-15", "11-01", "11-11", "12-24", "12-25", "12-31"]);
/** Lundi de Pâques, Ascension, lundi de Pentecôte : jours après le dimanche de Pâques. */
const EASTER_OFFSETS = [1, 39, 50];

/** Jour de fête en France (heure de Paris) : jours fériés, 24 et 31 décembre. */
export function isHoliday(now = new Date()): boolean {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  if (FIXED_HOLIDAYS.has(date.slice(5))) return true;
  return EASTER_OFFSETS.includes(Date.parse(`${date}T00:00:00Z`) / 86_400_000 - easterDay(Number(date.slice(0, 4))));
}

/**
 * Campagnes par e-mail et leur bilan du soir : rien le week-end ni les jours de fête (demande du
 * fondateur le 23/12/2026). Les envois reprennent le jour ouvré suivant, aucune entreprise n'est perdue.
 */
export function isCampaignPauseDay(now = new Date()): boolean {
  if (process.env.OUTREACH_WEEKEND_SENDS === "1") return false;
  return isWeekendPause(now) || isHoliday(now);
}

/**
 * E-mails non urgents gardés en attente le samedi et le dimanche (partent le lundi) : alertes et
 * résumés, relances, offres, demandes d'avis. Les e-mails attendus tout de suite (message reçu,
 * réponse ou intérêt reçu, invitation, inscription, rappel de date limite) partent normalement.
 */
export const WEEKEND_HELD = new Set([
  "alert_digest",
  "alert_match",
  "lead_digest",
  "need_match",
  "need_diffusion",
  "need_no_response",
  "testimonial_request",
  "pioneer_reward",
  "reengagement",
  "comeback",
  "founder",
  "pipeline_due",
  "application_result",
]);
