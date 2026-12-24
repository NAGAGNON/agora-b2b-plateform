import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/errors";
import { sendEmail } from "@/lib/email/send";
import { escapeHtml } from "@/lib/email/templates";
import { reportRecipients } from "@/lib/daily-report-email";

type Db = ReturnType<typeof createAdminClient>;

/** Santé de l'adresse d'envoi sur 7 jours, tous e-mails confondus : c'est elle que les messageries jugent. */
export type SendingHealth = { sent: number; bounce: number; complaint: number };

// Clé « accès complet », la même que pour la lecture des réponses
const key = () => process.env.RESEND_RECEIVING_KEY || process.env.RESEND_API_KEY;
const get = async <T>(path: string): Promise<T | null> => {
  const k = key();
  if (!k) return null;
  const res = await fetch(`https://api.resend.com${path}`, { headers: { Authorization: `Bearer ${k}` }, cache: "no-store" });
  if (!res.ok) throw new Error(`Resend ${path.split("?")[0]} ${res.status}`);
  return (await res.json()) as T;
};

/**
 * Rebonds et plaintes réels, lus chez Resend : une adresse refusée l'est souvent quelques minutes après l'envoi, et
 * n'apparaît donc jamais comme un échec chez nous. Null si les chiffres ne sont pas disponibles.
 */
export async function sendingHealth(now = Date.now()): Promise<SendingHealth | null> {
  try {
    const from = new Date(now - 7 * 86_400_000).toISOString();
    const r = await get<{ totals?: Record<string, unknown> }>(`/emails/metrics?metrics=sent,delivered,bounced,complained&start_date=${encodeURIComponent(from)}`);
    const n = (k: string) => Number(r?.totals?.[k] ?? NaN);
    const [sent, bounced, complained] = [n("sent"), n("bounced"), n("complained")];
    if (![sent, bounced, complained].every(Number.isFinite) || sent <= 0) return null;
    return { sent, bounce: bounced / sent, complaint: complained / sent };
  } catch (e) {
    logServerError("santé d'envoi", e);
    return null;
  }
}

/** Personnes qui ont signalé un de nos e-mails comme indésirable : plus jamais contactées, par aucune campagne. */
export async function syncComplaints(db: Db): Promise<number> {
  try {
    const r = await get<{ data?: { email?: string }[] }>("/suppressions?origin=complaint&limit=100");
    const emails = [...new Set((r?.data ?? []).map((x) => x.email?.trim().toLowerCase()).filter((x): x is string => !!x))];
    if (!emails.length) return 0;
    const { data: known } = await db.from("outreach_suppressions").select("value").eq("kind", "EMAIL").in("value", emails);
    const fresh = emails.filter((e) => !(known ?? []).some((k) => k.value === e));
    if (!fresh.length) return 0;
    await db.from("outreach_suppressions").upsert(fresh.map((value) => ({ kind: "EMAIL", value, reason: "COMPLAINT" })), { onConflict: "kind,value", ignoreDuplicates: true });
    for (const email of fresh) await tellFounder(db, email).catch((e) => logServerError("plainte signalée", e));
    return fresh.length;
  } catch (e) {
    logServerError("plaintes", e);
    return 0;
  }
}

/** Le fondateur est prévenu de chaque plainte : qui, pour quelle campagne, après quel message. */
async function tellFounder(db: Db, email: string) {
  const { data: r } = await db
    .from("outreach_recipients")
    .select("sent_at, subject, prospect:outreach_prospects(name, city), campaign:outreach_campaigns(kind, boost:visibility_boosts(company:companies(name)))")
    .eq("email", email)
    .not("sent_at", "is", null)
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!r) return;
  const p = r.prospect as unknown as { name: string; city: string | null } | null;
  const c = r.campaign as unknown as { kind: string; boost: { company: { name: string } | null } | null } | null;
  const from = c?.kind === "OWN" ? "notre prospection" : `la campagne de ${c?.boost?.company?.name ?? "LinkProB2B"}`;
  const lines = [
    `${p?.name ?? email}${p?.city ? ` (${p.city})` : ""} a signalé un e-mail de ${from} comme indésirable.`,
    `E-mail envoyé le ${new Date(r.sent_at!).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "long", timeStyle: "short" })}.`,
    "Son adresse est exclue de toutes les campagnes. Tu n'as rien à faire.",
  ];
  for (const to of await reportRecipients())
    await sendEmail({ to, subject: `Plainte pour spam : ${p?.name ?? email}`, text: lines.join("\n"), html: lines.map((l) => `<p style="margin:0 0 10px;font-family:Arial,sans-serif;font-size:14px;line-height:22px">${escapeHtml(l)}</p>`).join(""), idempotencyKey: `complaint-${email}-${to}` });
}
