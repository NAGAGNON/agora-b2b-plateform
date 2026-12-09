import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/errors";

type Db = ReturnType<typeof createAdminClient>;
type Received = { id: string; from: string; subject: string | null; created_at: string };

const CURSOR_KEY = "private.outreach_replies_cursor";
/** Réponses automatiques (absence, accusé de réception) : comptées à part, elles n'arrêtent pas la séquence (comme lemlist). */
const AUTO = /(r[ée]ponse automatique|automatic reply|auto[- ]?reply|autoreply|out of office|absen(t|ce)|accus[ée] de r[ée]ception|abwesenheit|undeliverable|non remis|delivery status|mail delivery)/i;

export const isAutoReply = (subject: string | null | undefined) => AUTO.test(subject ?? "");
export const senderAddress = (from: string) => (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();

/**
 * Méthode lemlist : une entreprise qui répond à un e-mail de campagne ne reçoit plus de relance.
 * Les réponses arrivent dans la boîte de réception de LinkProB2B (adresse de réponse des campagnes, en plus
 * du client) ; on les relie au destinataire par son adresse e-mail, on arrête sa séquence et on compte la réponse.
 */
export async function detectReplies(db: Db): Promise<{ replies: number; auto: number }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { replies: 0, auto: 0 };
  const { data: cur } = await db.from("platform_settings").select("value").eq("key", CURSOR_KEY).maybeSingle();
  const since = (cur?.value as { last?: string } | null)?.last ?? new Date(Date.now() - 3 * 86_400_000).toISOString();
  const res = await fetch("https://api.resend.com/emails/receiving?limit=100", { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" });
  if (!res.ok) {
    logServerError("outreach replies", new Error(`Resend receiving ${res.status}`));
    return { replies: 0, auto: 0 };
  }
  const list = ((await res.json()) as { data?: Received[] }).data ?? [];
  const fresh = list.filter((m) => m.created_at > since).sort((a, b) => a.created_at.localeCompare(b.created_at));
  let replies = 0;
  let auto = 0;
  for (const m of fresh) {
    const email = senderAddress(m.from);
    if (!email.includes("@")) continue;
    const { data: rows } = await db
      .from("outreach_recipients")
      .select("id, campaign_id, status, replied_at")
      .eq("email", email)
      .not("sent_at", "is", null)
      .order("sent_at", { ascending: false })
      .limit(1);
    const r = rows?.[0];
    if (!r) continue;
    if (isAutoReply(m.subject)) {
      await db.from("outreach_events").insert({ recipient_id: r.id, campaign_id: r.campaign_id, type: "AUTO_REPLY", meta: { subject: (m.subject ?? "").slice(0, 120) } });
      auto++;
      continue;
    }
    if (r.replied_at) continue;
    const now = new Date().toISOString();
    // Relance déjà en file : annulée (la ligne redevient « envoyée »)
    await db
      .from("outreach_recipients")
      .update({ replied_at: m.created_at, ...(r.status === "PENDING" || r.status === "QUEUED" ? { status: "SENT" } : {}), updated_at: now })
      .eq("id", r.id);
    await db.from("outreach_events").insert({ recipient_id: r.id, campaign_id: r.campaign_id, type: "REPLY", meta: { subject: (m.subject ?? "").slice(0, 120) } });
    replies++;
  }
  if (fresh.length) await db.from("platform_settings").upsert({ key: CURSOR_KEY, value: { last: fresh[fresh.length - 1].created_at }, description: "Dernière réponse de prospect traitée" });
  return { replies, auto };
}
