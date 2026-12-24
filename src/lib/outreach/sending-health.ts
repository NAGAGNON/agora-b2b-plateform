import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/errors";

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
    if (fresh.length) await db.from("outreach_suppressions").upsert(fresh.map((value) => ({ kind: "EMAIL", value, reason: "COMPLAINT" })), { onConflict: "kind,value", ignoreDuplicates: true });
    return fresh.length;
  } catch (e) {
    logServerError("plaintes", e);
    return 0;
  }
}
