import { cronPausedResponse, startCronMeter } from "@/lib/cron-usage";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { logServerError } from "@/lib/errors";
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
 * Base de prospection (vercel.json, plusieurs fois par jour) : adresses e-mail publiées par les
 * entreprises sur OpenStreetMap, quelques départements par passage. Surtout de l'attente réseau,
 * donc indépendant du plafond de calcul de la prospection.
 */
async function run(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  try {
    const osm = await importOsmEmails(createAdminClient(), { deadline: Date.now() + 250_000, max: 6 });
    return NextResponse.json({ ok: true, osm });
  } catch (e) {
    logServerError("cron osm", e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

/** Passage mesuré (temps de calcul, voir src/lib/cron-usage.ts). */
export async function GET(req: Request) {
  if (!authorized(req)) return run(req);
  const paused = cronPausedResponse();
  if (paused) return paused;
  const stop = startCronMeter(`osm${new URL(req.url).search}`);
  try {
    return await run(req);
  } finally {
    await stop();
  }
}
