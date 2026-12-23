import { cronPausedResponse, startCronMeter } from "@/lib/cron-usage";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { logServerError } from "@/lib/errors";
import { importNoticeFacts } from "@/lib/notice-facts-import";

export const maxDuration = 300;

function authorized(req: Request): boolean {
  const secret = env.cronSecret;
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  return header.length === expected.length && timingSafeEqual(Buffer.from(header), Buffer.from(expected));
}

/**
 * Fiche publique des offres (vercel.json, après chaque collecte) : lit l'avis officiel des nouvelles offres
 * (description, lots, durée, montant) pour que la page dise vraiment ce que l'acheteur demande.
 */
async function run(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  try {
    const avis = await importNoticeFacts(createAdminClient(), { deadline: Date.now() + 200_000 });
    return NextResponse.json({ ok: true, avis });
  } catch (e) {
    logServerError("cron avis", e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

/** Passage mesuré (temps de calcul, voir src/lib/cron-usage.ts). */
export async function GET(req: Request) {
  if (!authorized(req)) return run(req);
  const paused = cronPausedResponse();
  if (paused) return paused;
  const stop = startCronMeter(`avis${new URL(req.url).search}`);
  try {
    return await run(req);
  } finally {
    await stop();
  }
}
