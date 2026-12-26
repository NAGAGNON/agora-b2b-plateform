import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { queueComeback } from "@/lib/comeback-send";
import { startCronMeter } from "@/lib/cron-usage";
import { processEmailOutbox } from "@/lib/email/outbox";
import { env } from "@/lib/env";

export const maxDuration = 300;

/** Message aux inscrits qu'on n'a pas revus : le 7 janvier 2027 à 9 h 40 (vercel.json), sans effet les autres jours. */
export async function GET(req: Request) {
  const secret = env.cronSecret;
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (!secret || header.length !== expected.length || !timingSafeEqual(Buffer.from(header), Buffer.from(expected))) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const stop = startCronMeter("retour");
  try {
    const started = Date.now();
    const report = await queueComeback();
    let sent = 0;
    while (report.due && Date.now() - started < 220_000) {
      const r = await processEmailOutbox(50);
      sent += r.sent;
      if (r.sent + r.skipped + r.failed === 0) break;
    }
    return NextResponse.json({ ...report, sent });
  } finally {
    await stop();
  }
}
