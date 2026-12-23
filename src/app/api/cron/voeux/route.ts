import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { startCronMeter } from "@/lib/cron-usage";
import { processEmailOutbox } from "@/lib/email/outbox";
import { env } from "@/lib/env";
import { queueGreetings } from "@/lib/greetings-send";

export const maxDuration = 300;

/** Vœux de fin d'année, à minuit (vercel.json). Sans effet les autres jours ; le passage du matin reprend un envoi interrompu. */
export async function GET(req: Request) {
  const secret = env.cronSecret;
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (!secret || header.length !== expected.length || !timingSafeEqual(Buffer.from(header), Buffer.from(expected))) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const stop = startCronMeter("voeux");
  try {
    const started = Date.now();
    const report = await queueGreetings();
    let sent = 0;
    while (report.occasion && Date.now() - started < 240_000) {
      const r = await processEmailOutbox(50);
      sent += r.sent;
      if (r.sent + r.skipped + r.failed === 0) break;
    }
    return NextResponse.json({ ...report, sent });
  } finally {
    await stop();
  }
}
