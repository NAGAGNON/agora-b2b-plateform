import "server-only";
import { invoiceAttachment, type InvoiceRef } from "@/lib/email/invoice-file";
import { decodeEntities } from "@/lib/html-entities";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { founderOffer, founderOpen } from "@/lib/billing/founder";
import { renderComeback, type ComebackEmail } from "@/lib/email/comeback-template";
import { renderGreeting, type GreetingEmail } from "@/lib/email/greeting-template";
import { renderOfferEmail, type OfferEmail } from "@/lib/email/offer-template";
import { renderEmail } from "@/lib/email/templates";
import { familyOf, type Hero } from "@/lib/email/design";
import { sendEmail } from "@/lib/email/send";
import { WEEKEND_HELD, isWeekendPause } from "@/lib/weekend";
import { renderWeeklyRecap, type WeeklyRecap } from "@/lib/weekly-recap";

const CTA_LABELS: Record<string, string> = {
  visibility_announce: "Faire connaître mon entreprise",
  prospection_announce: "Ouvrir Ma prospection",
  launch_announce: "Voir l'offre Pro",
  launch_reminder: "Passer à Pro",
  trial_ending: "Gérer mon abonnement",
  payment_succeeded: "Voir mes factures",
  new_message: "Lire le message",
  proposal_received: "Voir la réponse",
  proposal_status: "Voir ma réponse",
  interest_received: "Voir les fournisseurs intéressés",
  need_contact: "Voir mon besoin",
  campaign_return: "Voir ce retour et la marche à suivre",
  founder: "Découvrir mon offre fondateur",
  interest_status: "Voir l'opportunité",
  opportunity_published: "Voir mon opportunité",
  opportunity_changes_requested: "Modifier mon opportunité",
  opportunity_rejected: "Voir le motif",
  opportunity_closed: "Voir l'opportunité",
  opportunity_expired: "Voir l'opportunité",
  alert_match: "Voir l'opportunité",
  need_match: "Voir le besoin et envoyer un message",
  need_diffusion: "Suivre mon besoin",
  testimonial_request: "Donner mon avis",
  pioneer_reward: "Découvrir mes avantages Pro",
  reengagement: "Voir les nouveaux marchés",
  need_no_response: "Voir les conseils",
  need_deadline_soon: "Comparer les réponses",
  pipeline_due: "Ouvrir mon pipeline",
  deadline_soon: "Voir l'offre et répondre",
  application_result: "Indiquer le résultat",
  alert_digest: "Voir les opportunités",
  lead_confirm: "Confirmer mon alerte",
  lead_digest: "Créer mon compte gratuit",
  lead_nudge: "Créer mon compte gratuit",
  invitation: "Rejoindre l'entreprise",
  moderation_pending: "Ouvrir la modération",
};

/** Catégorie et photo d'en-tête de chaque type d'e-mail. */
const LOOK: Record<string, { kicker: string; hero: Hero }> = {
  new_message: { kicker: "Messagerie", hero: "reunion" },
  proposal_received: { kicker: "Réponse reçue", hero: "accord" },
  proposal_status: { kicker: "Votre réponse", hero: "accord" },
  interest_received: { kicker: "Intérêt reçu", hero: "accord" },
  need_contact: { kicker: "Réponse à votre besoin", hero: "accord" },
  campaign_return: { kicker: "Votre campagne de visibilité", hero: "accord" },
  founder: { kicker: "Membre fondateur", hero: "equipe" },
  interest_status: { kicker: "Opportunité suivie", hero: "accord" },
  opportunity_published: { kicker: "Publication", hero: "plans" },
  opportunity_changes_requested: { kicker: "Publication", hero: "plans" },
  opportunity_rejected: { kicker: "Publication", hero: "plans" },
  opportunity_closed: { kicker: "Consultation", hero: "plans" },
  opportunity_expired: { kicker: "Consultation", hero: "plans" },
  need_match: { kicker: "Besoin correspondant à votre activité", hero: "equipe" },
  need_diffusion: { kicker: "Votre besoin", hero: "equipe" },
  testimonial_request: { kicker: "Votre avis", hero: "equipe" },
  pioneer_reward: { kicker: "Merci", hero: "tableau-de-bord" },
  reengagement: { kicker: "Du nouveau pour vous", hero: "tableau-de-bord" },
  need_no_response: { kicker: "Votre besoin", hero: "plans" },
  need_deadline_soon: { kicker: "Votre besoin", hero: "plans" },
  pipeline_due: { kicker: "Pipeline commercial", hero: "tableau-de-bord" },
  deadline_soon: { kicker: "Rappel de date limite", hero: "plans" },
  application_result: { kicker: "Votre candidature", hero: "accord" },
  alert_match: { kicker: "Alerte opportunités", hero: "tableau-de-bord" },
  alert_digest: { kicker: "Alerte opportunités", hero: "tableau-de-bord" },
  lead_confirm: { kicker: "Alerte opportunités", hero: "tableau-de-bord" },
  lead_digest: { kicker: "Vos nouveaux marchés", hero: "tableau-de-bord" },
  lead_nudge: { kicker: "Votre compte gratuit", hero: "equipe" },
  invitation: { kicker: "Invitation", hero: "equipe" },
  moderation_pending: { kicker: "Modération", hero: "bureau" },
  subscription_activated: { kicker: "Abonnement", hero: "bureau" },
  trial_ending: { kicker: "Votre essai", hero: "bureau" },
  launch_announce: { kicker: "Nouveau sur LinkProB2B", hero: "bureau" },
  visibility_announce: { kicker: "Nouveau : Visibilité", hero: "reunion" },
  prospection_announce: { kicker: "Nouveau : Ma prospection", hero: "tableau-de-bord" },
  launch_reminder: { kicker: "L'offre Pro", hero: "tableau-de-bord" },
  subscription_changed: { kicker: "Abonnement", hero: "bureau" },
  payment_succeeded: { kicker: "Votre facture", hero: "bureau" },
  payment_failed: { kicker: "Abonnement", hero: "bureau" },
  subscription_cancel_scheduled: { kicker: "Abonnement", hero: "bureau" },
  subscription_ended: { kicker: "Abonnement", hero: "bureau" },
};

export type DigestItem = { label: string; url: string; kicker?: string | null; subtitle?: string | null; summary?: string | null; meta?: string[]; deadline?: string | null; image?: string | null };
export type NotificationPayload = { type?: string; title?: string; body?: string; paragraphs?: string[]; link?: string; cta?: string; items?: DigestItem[]; unsubscribe?: string };

/** Gabarit des e-mails de notification (un par type d'événement, via le titre, le texte et l'action). */
/** E-mails envoyés en nombre : par le SMTP d'abord (voir `bulk` dans sendEmail). */
const BULK_TEMPLATES = new Set(["weekly_recap", "alert_digest", "reengagement", "testimonial_request", "prospection_announce", "visibility_announce", "greeting"]);

export function notificationLayout(template: string, payload: NotificationPayload, subject: string): Parameters<typeof renderEmail>[0] {
  const look = LOOK[payload.type ?? template];
  return {
    kicker: look?.kicker,
    hero: look?.hero,
    title: payload.title ?? subject,
    paragraphs: payload.paragraphs?.length ? payload.paragraphs : payload.body ? [payload.body] : [],
    list: payload.items?.map((i) => ({ ...i, url: env.siteUrl + i.url, image: i.image ? env.siteUrl + i.image : null })),
    cta: payload.link ? { label: payload.cta ?? CTA_LABELS[payload.type ?? template] ?? "Voir sur LinkProB2B", url: env.siteUrl + payload.link } : undefined,
    footer: payload.unsubscribe
      ? `Vous recevez cet e-mail car vous avez créé une alerte. Se désabonner en un clic : ${env.siteUrl}${payload.unsubscribe}`
      : undefined,
  };
}

/** Traite la file d'attente des e-mails (appelé par la tâche planifiée). */
export async function processEmailOutbox(limit = 50): Promise<{ sent: number; skipped: number; failed: number }> {
  const admin = createAdminClient();
  // Week-end : les e-mails non urgents restent en attente jusqu'au lundi
  const weekend = isWeekendPause();
  const { data: fetched } = await admin
    .from("email_outbox")
    .select("*")
    .eq("status", "PENDING")
    .lt("attempts", 5)
    .order("created_at")
    .limit(weekend ? limit * 4 : limit);
  const held = (r: { template: string; payload: unknown }) => {
    const p = (r.payload ?? {}) as { type?: string; offer?: unknown };
    return Boolean(p.offer) || WEEKEND_HELD.has(p.type ?? r.template) || WEEKEND_HELD.has(r.template);
  };
  const rows = weekend ? (fetched ?? []).filter((r) => !held(r)).slice(0, limit) : fetched;
  const stats = { sent: 0, skipped: 0, failed: 0 };
  for (const row of rows ?? []) {
    // Réservation : un seul traitement par e-mail même si deux files tournent en même temps
    // (tâche planifiée, envoi après une action) — la tentative est décomptée avant l'envoi.
    const { data: claimed } = await admin
      .from("email_outbox")
      .update({ attempts: row.attempts + 1 })
      .eq("id", row.id)
      .eq("status", "PENDING")
      .eq("attempts", row.attempts)
      .select("id");
    if (!claimed?.length) continue;
    const payload = (row.payload ?? {}) as NotificationPayload & { offer?: OfferEmail; recap?: WeeklyRecap; greeting?: GreetingEmail; comeback?: ComebackEmail; stop?: string; invoice?: InvoiceRef };
    // Facture : le PDF est joint quand il est disponible
    const file = payload.invoice ? await invoiceAttachment(payload.invoice) : null;
    if (file) {
      const lines = payload.paragraphs ?? (payload.body ? [payload.body] : []);
      payload.paragraphs = [...lines.slice(0, -1), "La facture est jointe à cet e-mail, au format PDF.", ...lines.slice(-1)];
    }
    // Offre de lancement : gabarit dédié, court et visuel (prix en grand, trois avantages, un bouton)
    const stopUrl = payload.comeback && payload.stop ? env.siteUrl + payload.stop : null;
    const { html, text } = payload.comeback && stopUrl
      ? renderComeback(payload.comeback, env.siteUrl, stopUrl)
      : payload.greeting
      ? renderGreeting(payload.greeting, env.siteUrl)
      : payload.recap
      ? renderWeeklyRecap(payload.recap, env.siteUrl)
      : payload.offer
      ? renderOfferEmail(payload.offer, env.siteUrl, env.siteUrl + (payload.link ?? "/offre-fondateur"))
      : renderEmail(notificationLayout(row.template, payload, row.subject));
    const result = await sendEmail({ to: row.to_email, subject: row.subject, html, text, idempotencyKey: `outbox-${row.id}`, bulk: BULK_TEMPLATES.has(row.template), headers: stopUrl ? { "List-Unsubscribe": `<${stopUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined, attachments: file ? [file] : undefined });
    stats[result.status === "SENT" ? "sent" : result.status === "SKIPPED" ? "skipped" : "failed"]++;
    await admin
      .from("email_outbox")
      .update({
        status: result.status === "FAILED" && result.retryable && row.attempts + 1 < 5 ? "PENDING" : result.status,
        attempts: row.attempts + 1,
        last_error: result.error ?? null,
        sent_at: result.status === "SENT" ? new Date().toISOString() : null,
      })
      .eq("id", row.id);
  }
  return stats;
}

/** Résumés quotidiens / hebdomadaires des alertes. */
export async function processAlertDigests(): Promise<{ alerts: number; emails: number; skipped?: string }> {
  // Pas de résumé le week-end : celui du lundi reprend tout depuis le dernier envoi
  if (isWeekendPause()) return { alerts: 0, emails: 0, skipped: "pause du week-end : reprise lundi" };
  const admin = createAdminClient();
  const now = Date.now();
  const { data: alerts } = await admin
    .from("alerts")
    .select("id, name, frequency, last_sent_at, created_at, unsubscribe_token, user_id, match_terms, skills, department_code, region, widen_region, users!inner(email, status, notify_email)")
    .eq("is_active", true)
    .in("frequency", ["DAILY", "WEEKLY"]);
  let emails = 0;
  const launchOpen = founderOpen(await founderOffer(admin));
  // Un seul e-mail d'alertes par personne et par jour : une 2e alerte attend le lendemain (rien n'est perdu,
  // ses offres partent depuis son dernier envoi). Demande du fondateur le 10/12 : pas de rafale d'e-mails.
  const { data: today } = await admin
    .from("email_outbox")
    .select("user_id")
    .eq("template", "alert_digest")
    .gte("created_at", new Date(now - 20 * 3_600_000).toISOString());
  const servedToday = new Set((today ?? []).map((r) => r.user_id as string));
  for (const a of alerts ?? []) {
    const periodMs = a.frequency === "DAILY" ? 86_400_000 : 7 * 86_400_000;
    const since = a.last_sent_at ?? a.created_at;
    if (now - new Date(since).getTime() < periodMs - 60_000) continue;
    if (servedToday.has(a.user_id)) continue;
    const user = a.users as unknown as { email: string; status: string; notify_email: boolean };
    const { data: matches } = await admin.rpc("alert_digest_matches", { p_alert_id: a.id, p_since: since });
    await admin.from("alerts").update({ last_sent_at: new Date().toISOString() }).eq("id", a.id);
    if (!matches?.length || user.status !== "ACTIVE") continue;
    // La base renvoie les 8 meilleures offres (métier, puis zone) et le nombre total trouvé
    const total = Number(matches[0]!.total ?? matches.length);
    const found = total > 1 ? `${total} nouvelles offres` : "1 nouvelle offre";
    await admin.from("notifications").insert({
      user_id: a.user_id,
      type: "alert_digest",
      title: `Alerte « ${a.name} » : ${found}`,
      link: "/dashboard/alertes",
    });
    // Préférence « recevoir les e-mails » respectée (la notification dans l'espace reste créée)
    if (!user.notify_email) continue;
    // Offre Gratuite (après la phase de lancement) : quelques offres seulement, le reste réservé à Pro
    const plan = (await admin.rpc("user_plan", { p_user_id: a.user_id })).data ?? "FREE";
    const cap = (await admin.rpc("plan_feature", { p_plan: plan, p_key: "digest_items" })).data as number | null;
    const shown = cap == null ? matches : matches.slice(0, cap);
    const hidden = shown.length < matches.length ? total - shown.length : 0;
    await admin.from("email_outbox").insert({
      user_id: a.user_id,
      to_email: user.email,
      template: "alert_digest",
      subject: `${found} pour votre alerte « ${a.name} »`,
      payload: {
        title: `Votre alerte « ${a.name} »`,
        body:
          total > shown.length && !hidden
            ? `${total} offres correspondent à votre métier depuis le dernier envoi. Voici les ${shown.length} plus proches de votre activité et de votre secteur géographique.`
            : `${total > 1 ? `${total} offres correspondent` : "1 offre correspond"} à votre métier depuis le dernier envoi.`,
        items: await digestItems(admin, shown.map((m) => m.id), {
          terms: [...(a.match_terms ?? []), ...(a.skills ?? [])],
          department: a.department_code,
          region: a.region ?? a.widen_region,
        }),
        ...(hidden > 0
          ? {
              paragraphs: [
                `${total} offres correspondent à votre métier depuis le dernier envoi. Voici ${shown.length > 1 ? `les ${shown.length} plus proches` : "la plus proche"} de votre activité.`,
                `${hidden > 1 ? `Les ${hidden} autres sont réservées` : "L'autre est réservée"} aux membres Pro, qui reçoivent aussi les besoins des entreprises 48 h avant tout le monde.`,
              ],
              link: launchOpen ? "/offre-fondateur" : "/tarifs",
              cta: hidden > 1 ? `Voir les ${hidden} autres opportunités` : "Voir l'autre opportunité",
            }
          : {}),
        unsubscribe: `/alertes/desabonnement?jeton=${a.unsubscribe_token}`,
      },
    });
    servedToday.add(a.user_id);
    emails++;
  }
  return { alerts: alerts?.length ?? 0, emails };
}

const dayFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** Intitulé qui n'est qu'une référence interne de l'acheteur (« UMSDIPA202602 ») : pas lisible seul. */
export const isReferenceTitle = (t: string) => !/\s/.test(t.trim()) || /^[A-Z0-9][A-Z0-9_./-]{3,}$/.test(t.trim());

/**
 * Cartes des offres d'un e-mail d'alerte : de quoi il s'agit (résumé), qui achète, où, date limite,
 * secteur. Un intitulé réduit à une référence est remplacé par le début du descriptif (référence gardée).
 */
/** Critères d'une alerte, pour dire en une ligne pourquoi l'offre correspond au client. */
export type DigestWhy = { terms: string[]; department: string | null; region: string | null };

const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** « Pour vous : votre métier « vitrerie » · votre département » — uniquement ce qui correspond vraiment. */
export function whyLine(why: DigestWhy | undefined, text: string, dept: string | null, region: string | null): string | null {
  if (!why) return null;
  const t = fold(text);
  const term = why.terms.find((x) => x.trim().length > 2 && t.includes(fold(x.trim())));
  const zone = why.department && dept === why.department ? "votre département" : why.region && region === why.region ? "votre région" : null;
  const parts = [term ? `votre métier « ${term.trim()} »` : null, zone].filter(Boolean);
  return parts.length ? `Pour vous : ${parts.join(" · ")}` : null;
}

export async function digestItems(admin: ReturnType<typeof createAdminClient>, ids: string[], why?: DigestWhy): Promise<DigestItem[]> {
  if (!ids.length) return [];
  const [{ data: rows }, { data: sectors }] = await Promise.all([
    admin
      .from("opportunities")
      .select("id, title, summary, description, sector_slug, city, department_code, region, response_deadline, origin, external_buyer_name, company:companies(name), source:external_sources(name)")
      .in("id", ids.slice(0, 20)),
    admin.from("sectors").select("slug, label"),
  ]);
  const label = new Map((sectors ?? []).map((s) => [s.slug, s.label]));
  const byId = new Map((rows ?? []).map((r) => [r.id, r]));
  return ids
    .slice(0, 20)
    .map((id) => byId.get(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((r) => {
      const one = <T,>(x: T | T[] | null) => (Array.isArray(x) ? (x[0] ?? null) : x);
      const desc = decodeEntities(r.summary ?? r.description ?? "").replace(/\s+/g, " ").trim();
      const heading = decodeEntities(r.title);
      const ref = isReferenceTitle(heading);
      const title = ref && desc ? cut(desc, 110) : cut(heading, 140);
      const buyer = r.origin === "EXTERNAL" ? (r.external_buyer_name ? decodeEntities(r.external_buyer_name) : null) : (one(r.company as { name: string } | { name: string }[] | null)?.name ?? null);
      const place = [r.city, r.department_code ? `(${r.department_code})` : null].filter(Boolean).join(" ") || r.region;
      const source = one(r.source as { name: string } | { name: string }[] | null)?.name;
      return {
        label: title,
        url: `/opportunites/${r.id}`,
        kicker: [r.sector_slug ? label.get(r.sector_slug) : null, ref ? `Réf. ${heading.trim()}` : null].filter(Boolean).join(" · ") || null,
        subtitle: buyer,
        // Intitulé remplacé par le descriptif : pas de répétition en dessous
        summary: !ref && desc ? cut(desc, 200) : null,
        meta: [whyLine(why, `${heading} ${desc}`, r.department_code, r.region), place, r.origin === "EXTERNAL" && source ? `Source : ${source}` : r.origin === "INTERNAL" ? "Publiée sur LinkProB2B" : null].filter((x): x is string => Boolean(x)),
        deadline: r.response_deadline ? dayFmt.format(new Date(r.response_deadline)) : null,
        image: `/email/vignette-${familyOf(r.sector_slug)}.jpg`,
      };
    });
}
