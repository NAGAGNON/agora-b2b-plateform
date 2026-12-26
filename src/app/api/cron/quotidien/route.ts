import { fillMissingDepartments } from "@/lib/starter-alert";
import { welcomeActiveNewcomers } from "@/lib/newcomer-welcome";
import { processApplicationReminders, processProgressNudges } from "@/lib/application-reminders";
import { queueWeeklyRecaps } from "@/lib/weekly-recap";
import { queueComeback } from "@/lib/comeback-send";
import { queueGreetings } from "@/lib/greetings-send";
import { requestReviewsAfterDeposit } from "@/lib/testimonial-after-deposit";
import { processAwardWatch } from "@/lib/award-watch";
import { queueBoostPresentations } from "@/lib/visibility-send";
import { queueOwnProspecting } from "@/lib/outreach/own";
import { announceFollowUps, sendVisibilityRecaps } from "@/lib/visibility-report";
import { remindCampaignReturns } from "@/lib/campaign-returns";
import { cronPausedResponse } from "@/lib/cron-usage";
import { NextResponse } from "next/server";
import { startCronMeter } from "@/lib/cron-usage";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { processAlertDigests, processEmailOutbox } from "@/lib/email/outbox";
import { processFounderCampaign } from "@/lib/billing/founder-emails";
import { appSendsAuthEmails, remindUnconfirmedSignups } from "@/lib/email/auth-emails";
import { processLeadDigests, processLeadNudges } from "@/lib/alert-leads";
import { processMissingLogos } from "@/lib/company-logos";
import { processNeedCampaigns } from "@/lib/needs";
import { runDueSources } from "@/lib/collect/run";
import { classifyMissingSectors } from "@/lib/collect/ai-sectors";
import { importAwards } from "@/lib/awards-import";
import { importPlaces } from "@/lib/collect/places";
import { logServerError } from "@/lib/errors";
import { processPendingNeeds } from "@/lib/auto-moderation";
import { processUnverifiedCompanies } from "@/lib/company-verify";
import { runDailyArticles } from "@/lib/articles";
import { submitChangedUrls } from "@/lib/indexnow";
import type { Json } from "@/lib/database.types";
import { sweepMissedSignupNotices } from "@/lib/signup-notify";

// La collecte de plusieurs sources peut prendre du temps.
export const maxDuration = 300;

function authorized(req: Request): boolean {
  const secret = env.cronSecret;
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  return header.length === expected.length && timingSafeEqual(Buffer.from(header), Buffer.from(expected));
}

/**
 * Tâche planifiée (Vercel Cron — vercel.json) :
 * 0. référentiel des villes de France (une seule fois, geo.api.gouv.fr) ;
 * 1. collecte des sources externes dont l'échéance est atteinte (France entière) ;
 * 2. expiration des opportunités ;
 * 3. analyses de marché rédigées à partir des données (Administration → Articles) ;
 * 4. IndexNow : signalement des pages nouvelles ou modifiées aux moteurs de recherche ;
 * 5. résumés d'alertes ;
 * 6. envoi de la file d'e-mails ;
 * 7. purge de la mesure d'audience de plus de 13 mois.
 * Chaque étape est isolée : l'échec de l'une n'empêche pas les suivantes.
 *
 * Plusieurs passages par jour (vercel.json : matin, midi, après-midi, soir) : chaque passage
 * reprend les sources dont la dernière collecte date de plus de 3 h 30 (annonces publiées dans la
 * journée), signale les nouvelles pages et envoie les e-mails en attente. Les étapes quotidiennes
 * (articles, résumés d'alertes) ne refont rien une fois leur quota du jour atteint.
 */
const REFRESH_AFTER_MS = 3.5 * 3_600_000;
async function run(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const started = Date.now();
  const report: Record<string, unknown> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      report[name] = await fn();
    } catch (e) {
      logServerError(`cron ${name}`, e);
      report[name] = { error: e instanceof Error ? e.message : String(e) };
    }
  };
  await step("referentiel", () => importPlaces());
  // Une source en panne n'empêche pas les autres (erreur journalisée par source, nouvelle tentative au passage suivant)
  await step("sources", async () => {
    const results = await runDueSources({ budgetMs: 180_000, refreshAfterMs: REFRESH_AFTER_MS });
    const failed = results.filter((r) => r.status === "FAILED").map((r) => r.source);
    // Une source en échec est signalée (supervision, bilan du jour) ; les autres ont bien été collectées
    return failed.length ? { results, error: `Collecte en échec : ${failed.join(", ")}` } : results;
  });
  // Inscrits dont l'e-mail « nouvel inscrit » n'est pas parti : rattrapage
  await step("inscrits", async () => ({ rattrapes: await sweepMissedSignupNotices() }));
  // Annonce republiée (date corrigée) ou parue deux fois : une seule version visible, la plus récente
  await step("doublons", async () => {
    const { data, error } = await createAdminClient().rpc("archive_republished_duplicates");
    if (error) throw error;
    return data;
  });
  await step("expired", async () => {
    const { data, error } = await createAdminClient().rpc("expire_opportunities");
    if (error) throw error;
    return data;
  });
  // Budget de la tâche (limite 300 s) : la rédaction d'articles est reportée au passage suivant
  // si la collecte a pris trop de temps, pour garder le temps d'envoyer alertes et e-mails.
  const elapsed = () => Date.now() - started;
  // Rédaction bornée : il reste toujours environ 80 s pour les étapes suivantes
  await step("articles", async () => (elapsed() < 150_000 ? runDailyArticles({ deadline: started + 220_000 }) : { skipped: "reporté au passage suivant (temps insuffisant)" }));
  await step("indexnow", () => submitChangedUrls());
  // Entreprises d'une petite commune : département retrouvé (sinon leurs alertes couvraient toute la France)
  await step("departements", () => fillMissingDepartments());
  // Dans quels métiers chaque expression des alertes apparaît vraiment : écarte les offres d'un autre métier
  await step("mots-des-alertes", async () => {
    const { data, error } = await createAdminClient().rpc("refresh_term_trades");
    if (error) throw error;
    return { lignes: data };
  });
  // Alertes d'un département trop peu actif : élargies à la région (même métier) avant l'envoi des résumés
  await step("alertes-elargies", async () => {
    const { data, error } = await createAdminClient().rpc("widen_sparse_alerts");
    if (error) throw error;
    return { elargies: data };
  });
  await step("digests", () => processAlertDigests());
  // Résultats des marchés (avis d'attribution BOAMP) : derniers jours + rattrapage des 12 derniers mois
  await step("resultats-marches", async () => (elapsed() < 200_000 ? importAwards(createAdminClient(), { deadline: started + 235_000 }) : { skipped: "reporté au passage suivant" }));
  // Offres que les règles n'ont pas su ranger : métier choisi par un tri automatique (titre + acheteur)
  await step("metiers-manquants", async () => (elapsed() < 220_000 ? classifyMissingSectors(createAdminClient(), { deadline: started + 250_000 }) : { skipped: "reporté au passage suivant" }));
  // Fiches synthèse : rédigées uniquement quand quelqu'un ouvre l'offre (jamais à l'avance, pour ne rien dépenser inutilement)
  // Offre membre fondateur : rien tant qu'elle n'est pas lancée (réglage « founder_offer »)
  await step("offre-fondateur", () => processFounderCampaign());
  await step("alertes-email", () => processLeadDigests());
  await step("alertes-relance", () => processLeadNudges());
  // Mise en relation des besoins publiés (filet de sécurité de la publication, relances) avant l'envoi des e-mails
  await step("validation-besoins", async () => (elapsed() < 170_000 ? processPendingNeeds(createAdminClient(), { limit: 5 }) : { skipped: "reporté au passage suivant (temps insuffisant)" }));
  await step("verification-entreprises", async () => (elapsed() < 180_000 ? processUnverifiedCompanies(createAdminClient(), { limit: 15 }) : { skipped: "reporté au passage suivant (temps insuffisant)" }));
  await step("besoins", async () => (elapsed() < 190_000 ? processNeedCampaigns(createAdminClient(), { deadline: started + 215_000 }) : { skipped: "reporté au passage suivant (temps insuffisant)" }));
  // Rappels aux demandeurs : besoin sans réponse après 3 jours, date limite dans moins de 48 h
  await step("rappels-besoins", async () => {
    const { data, error } = await createAdminClient().rpc("process_need_reminders", { p_limit: 100 });
    if (error) throw error;
    return data;
  });
  // Après le dépôt : avis de résultat publié au BOAMP (une recherche par jour et par candidature)
  await step("resultats-boamp", () => processAwardWatch(createAdminClient()));
  // Demande d'avis à ceux qui ont déposé une candidature trouvée sur LinkProB2B (une seule fois, en semaine)
  await step("avis-apres-depot", () => requestReviewsAfterDeposit(createAdminClient()));
  // Demande d'avis, une seule fois, aux membres les plus actifs (témoignages relus avant publication)
  // Demandes d'avis aux membres actifs retirées le 10/12 (e-mail non essentiel, demande du fondateur)
  // Membres pionniers (revenus au moins 3 jours) : 3 mois de Pro offerts, une seule fois
  await step("membres-pionniers", async () => {
    const { data, error } = await createAdminClient().rpc("process_pioneer_rewards", { p_limit: 20 });
    if (error) throw error;
    return data;
  });
  // Offre « Visibilité » (démarrage automatique) : fins d'offre et présentations du jour
  await step("visibilite", async () => {
    // Garantie : campagne arrivée à terme sans le nombre prévu d'entreprises présentées → prolongée une fois
    const { data: prolongees } = await createAdminClient().rpc("extend_underdelivered_boosts");
    const { data, error } = await createAdminClient().rpc("process_visibility_boosts", { p_limit: 50 });
    if (error) throw error;
    // Puis présentations par e-mail aux entreprises de la base (file d'envoi de l'Outreach)
    return { ...(data as object), prolongees_garantie: prolongees ?? 0, ...(await queueBoostPresentations()) };
  });
  // Prospection de LinkProB2B pour elle-même (30 entreprises par jour ouvré à partir du 04/01/2027), après celles des clients
  await step("prospection-linkprob2b", async () => (elapsed() < 200_000 ? queueOwnProspecting(createAdminClient()) : { skipped: "reporté au passage suivant (temps insuffisant)" }));
  // Bilan des campagnes par e-mail chaque soir du lundi au vendredi (choix du fondateur le 04/12)
  if (new URL(req.url).searchParams.get("passe") === "soir") await step("visibilite-bilan", async () => sendVisibilityRecaps());
  await step("visibilite-relance-annonce", async () => announceFollowUps());
  // Retour de campagne resté sans suite : rappel au client (deux au plus, en journée, hors jours de fête)
  await step("visibilite-retours", async () => remindCampaignReturns(createAdminClient()));
  // Nouveaux inscrits vraiment actifs : un message de bienvenue personnel dans la messagerie, une seule fois
  await step("bienvenue-actifs", async () => welcomeActiveNewcomers());
  // Rappel dans le site (notification, pas d'e-mail) : fiche prête ou aucun contact depuis 14 jours
  await step("visibilite-rappel", async () => {
    const { data, error } = await createAdminClient().rpc("process_visibility_nudges", { p_limit: 100 });
    if (error) throw error;
    return { notifications: data ?? 0 };
  });
  // Annonce du service « Visibilité » (inactive tant que le propriétaire ne l'a pas validée ; le mardi)
  await step("candidatures-resultat", async () => processApplicationReminders());
  await step("candidatures-relance", async () => processProgressNudges());
  await step("annonce-visibilite", async () => {
    const { data, error } = await createAdminClient().rpc("process_visibility_announce", { p_limit: 30 });
    if (error) throw error;
    return data;
  });
  // Annonce « Ma prospection » (J0 puis J7 si aucun contact ; textes validés par le propriétaire)
  // Annonce « Ma prospection » retirée le 10/12 (e-mail non essentiel, demande du fondateur)
  // Pipeline : rappel le jour de la relance prévue
  await step("rappels-pipeline", async () => {
    const { data, error } = await createAdminClient().rpc("process_pipeline_reminders", { p_limit: 200 });
    if (error) throw error;
    return data;
  });
  // Inscrits qui n'ont jamais activé leur compte : un seul rappel avec un nouveau lien (1 à 7 jours après)
  await step("rappels-dates-limites", async () => {
    const { data, error } = await createAdminClient().rpc("process_deadline_reminders", { p_limit: 300 });
    if (error) throw error;
    return { rappels: data ?? 0 };
  });
  await step("rappel-activation", async () => (appSendsAuthEmails() ? remindUnconfirmedSignups() : { skipped: "aucun fournisseur d'e-mail" }));
  // « Le point de la semaine » : le vendredi à partir de 18 h (passage du soir), membres actifs dans la semaine
  await step("point-semaine", () => queueWeeklyRecaps());
  // Vœux : normalement partis à minuit (/api/cron/voeux) ; ce passage reprend un envoi interrompu, le jour même seulement
  await step("voeux", () => queueGreetings());
  // Message aux inscrits inactifs (7 janvier, /api/cron/retour) : reprise d'un envoi interrompu, le jour même seulement
  await step("retour", () => queueComeback());
  await step("emails", () => processEmailOutbox(elapsed() < 220_000 ? 200 : 40));
  await step("logos", async () => (elapsed() < 200_000 ? processMissingLogos(createAdminClient(), { limit: 20, deadline: started + 230_000 }) : { skipped: "reporté au passage suivant (temps insuffisant)" }));
  // Lignes de campagne inutiles (entreprises sans adresse, déjà contactées) des jours passés : par paquets
  await step("purge-campagnes", async () => {
    let deleted = 0;
    while (elapsed() < 255_000) {
      const { data, error } = await createAdminClient().rpc("purge_campaign_placeholders", { p_limit: 1500 });
      if (error) throw error;
      deleted += data ?? 0;
      if (!data) break;
    }
    return { deleted };
  });
  await step("audience", async () => {
    const { data, error } = await createAdminClient().rpc("purge_page_views");
    if (error) throw error;
    return data;
  });
  const failed = Object.entries(report).filter(([, v]) => v && typeof v === "object" && "error" in v).map(([k]) => k);
  // Trace des exécutions (supervision : /api/sante, Administration → Synchronisations, bilan du jour)
  const db = createAdminClient();
  const { data: prev } = await db.from("platform_settings").select("value").eq("key", "private.cron").maybeSingle();
  const at = new Date().toISOString();
  const history = [...(((prev?.value ?? {}) as { history?: Json[] }).history ?? []), { at, passe: new URL(req.url).searchParams.get("passe") ?? "matin", failed_steps: failed }].slice(-12);
  await db
    .from("platform_settings")
    .upsert({ key: "private.cron", value: { last_run_at: at, failed_steps: failed, history }, description: "Dernière exécution de la tâche planifiée" })
    .then(({ error }) => error && logServerError("cron trace", error));
  return NextResponse.json({ ok: failed.length === 0, ...report });
}

/** Passage mesuré (temps de calcul, voir src/lib/cron-usage.ts). */
export async function GET(req: Request) {
  if (!authorized(req)) return run(req);
  const paused = cronPausedResponse();
  if (paused) return paused;
  const stop = startCronMeter(`quotidien${new URL(req.url).search}`);
  try {
    return await run(req);
  } finally {
    await stop();
  }
}
