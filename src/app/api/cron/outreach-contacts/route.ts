import { cronPausedResponse } from "@/lib/cron-usage";
import { NextResponse } from "next/server";
import { startCronMeter } from "@/lib/cron-usage";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { logServerError } from "@/lib/errors";
import { enrichNeedCampaigns } from "@/lib/needs";
import { discoverBroad, generalProspectingPaused, runManualCampaign, runOutreachFollowUp, runSendPass } from "@/lib/outreach/pipeline";
import { loadSettings } from "@/lib/outreach/data";
import { cronCpuBudgetReached } from "@/lib/cron-usage";
import { parisToday } from "@/lib/daily-report";
import { importRgeCompanies, importRgeContacts } from "@/lib/outreach/rge-import";
import { resolveAwardWinners } from "@/lib/outreach/award-winners";
import { importDecp } from "@/lib/decp-import";
import { importOsmEmails } from "@/lib/outreach/osm-import";

export const maxDuration = 300;

function authorized(req: Request): boolean {
  const secret = env.cronSecret;
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  return header.length === expected.length && timingSafeEqual(Buffer.from(header), Buffer.from(expected));
}

/**
 * Passes suivantes LinkProB2B Outreach (vercel.json, quatre fois par jour) : prépare la campagne
 * du jour si elle manque, sinon poursuit la recherche des adresses e-mail génériques des
 * entreprises sélectionnées sans e-mail et envoie aussitôt les e-mails devenus possibles.
 * `complement=1` (midi et après-midi) : campagne complémentaire avec les opportunités collectées
 * depuis le matin, mêmes garde-fous (exclusions, délai entre deux e-mails à une même entreprise).
 */
/** Campagne automatique du jour présente et utilisable (ni absente, ni en échec, ni bloquée en préparation). */
async function dailyCampaignOk(db: ReturnType<typeof createAdminClient>) {
  const { data: c } = await db.from("outreach_campaigns").select("status, updated_at").eq("campaign_date", parisToday()).eq("kind", "AUTO").maybeSingle();
  if (!c || c.status === "FAILED") return false;
  return !(c.status === "BUILDING" && Date.now() - new Date(c.updated_at).getTime() > 10 * 60_000);
}

async function run(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const db = createAdminClient();
  try {
    // Plafond quotidien de temps de calcul de la prospection atteint (forfait Vercel) : seuls les e-mails
    // déjà prêts partent ; la recherche d'adresses et les campagnes complémentaires reprennent demain.
    // Exception : la campagne du jour manque, a échoué ou s'est arrêtée en route → elle est toujours
    // (re)préparée, sinon aucune prospection ne partirait de la journée.
    if ((await dailyCampaignOk(db)) && (await cronCpuBudgetReached())) {
      return NextResponse.json({ ok: true, mode: "envoi seul", reason: "Plafond quotidien de temps de calcul atteint", send: await runSendPass(db, { budgetMs: 240_000 }) });
    }
    const complement = new URL(req.url).searchParams.get("complement") === "1";
    // Titulaires de marchés publics (page Sous-traitance) en premier : fiche officielle (SIREN) retrouvée, pour
    // chercher ensuite leur site, e-mail et téléphone (prioritaires dans la recherche d'adresses)
    // Marchés attribués hors BOAMP (Mégalis, PLACE…) : données essentielles de la commande publique
    const decp = await importDecp(db, { deadline: Date.now() + 60_000 }).catch((e) => (logServerError("decp", e), { error: e instanceof Error ? e.message : String(e) }));
    const winners = await resolveAwardWinners(db, { deadline: Date.now() + 90_000, limit: 400 }).catch((e) => (logServerError("award winners", e), { error: e instanceof Error ? e.message : String(e) }));
    // Annuaire officiel RGE (ADEME) : e-mails publiés par les entreprises, importés en masse (une fois par semaine, reprise si interrompu)
    const rge = await importRgeContacts(db, { deadline: Date.now() + 60_000 }).catch((e) => (logServerError("rge import", e), { error: e instanceof Error ? e.message : String(e) }));
    // Adresses publiées par les entreprises sur OpenStreetMap (données ouvertes), quelques départements par passage
    const osm = await importOsmEmails(db, { deadline: Date.now() + 100_000, max: 3 }).catch((e) => (logServerError("osm import", e), { error: e instanceof Error ? e.message : String(e) }));
    // Entreprises RGE (bâtiment, chauffage, énergies renouvelables, études) : nouvelles entreprises joignables
    const rgeCompanies = await importRgeCompanies(db, { deadline: Date.now() + 30_000 }).catch((e) => (logServerError("rge companies import", e), { error: e instanceof Error ? e.message : String(e) }));
    // Collecte large de la base de prospection (annuaire public des entreprises), si la découverte est activée
    const settingsNow = await loadSettings(db);
    const broad = settingsNow.discovery_enabled
      ? await discoverBroad(db, Date.now() + 60_000, 200).catch((e) => (logServerError("broad discovery", e), { error: e instanceof Error ? e.message : String(e) }))
      : null;
    // Besoins publiés d'abord : recherche d'adresses et envoi (quota séparé), puis la prospection habituelle
    const needs = await enrichNeedCampaigns(db, { deadline: Date.now() + 90_000 }).catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    // Prospection générale en pause : pas de campagne complémentaire (les besoins publiés sont traités ci-dessus)
    const paused = generalProspectingPaused(settingsNow);
    const report =
      complement && !paused ? { mode: "complement" as const, ...(await runManualCampaign(db, { userId: null, budgetMs: 180_000 })) } : await runOutreachFollowUp(db, { budgetMs: 180_000 });
    return NextResponse.json({ ok: true, decp, rge, rgeCompanies, osm, broad, winners, needs, ...report });
  } catch (e) {
    logServerError("cron outreach-contacts", e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

/** Passage mesuré (temps de calcul, voir src/lib/cron-usage.ts). */
export async function GET(req: Request) {
  if (!authorized(req)) return run(req);
  const paused = cronPausedResponse();
  if (paused) return paused;
  const stop = startCronMeter(`outreach-contacts${new URL(req.url).search}`);
  try {
    return await run(req);
  } finally {
    await stop();
  }
}
