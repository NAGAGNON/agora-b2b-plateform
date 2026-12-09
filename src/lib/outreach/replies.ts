import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/errors";

type Db = ReturnType<typeof createAdminClient>;
type Received = { id: string; from: string; subject: string | null; created_at: string };

const CURSOR_KEY = "private.outreach_replies_cursor";
/** Réponses automatiques (absence, accusé de réception) : comptées à part, elles n'arrêtent pas la séquence (comme lemlist). */
const AUTO = /(r[ée]ponse automatique|automatic reply|auto[- ]?reply|autoreply|out of office|absen(t|ce)|accus[ée] de r[ée]ception|abwesenheit|undeliverable|non remis|delivery status|mail delivery)/i;

export const isAutoReply = (subject: string | null | undefined) => AUTO.test(subject ?? "");
/**
 * Filtres anti-spam « challenge-réponse » (Buzzee, Oryanoo, Mailinblack…) : un robot demande de valider l'expéditeur.
 * Ce n'est pas une réponse de l'entreprise : on ne la compte pas, on n'arrête pas la séquence, et on ne
 * remplit jamais le captcha (le message reste bloqué chez eux).
 */
const CHALLENGE = /(prot[ée]g[ée]e? (des spams|par)|anti-?spam|valider votre identit[ée]|d[ée]bloquer (votre|mon) (e-?)?mail|authentifi(cation|er) de votre (e-?)?mail|saisir le code|captcha|mail-?buzzee|oryanoo|mailinblack|vade ?secure|verify (your|that you)|confirm you are human)/i;
export const isSpamChallenge = (text: string) => CHALLENGE.test(text);
/** Refus ou demande de ne plus être contacté : on n'envoie pas le lien, on retire l'adresse des envois. */
const NEGATIVE = /(pas int[ée]ress|non,? merci|ne (plus |pas )?(me |nous )?(re)?contacte|d[ée]sinscri|retirez|supprimez|unsubscribe|aucun besoin|pas (de )?besoin|pas concern|^\s*(non|stop)\b)/i;
export const isNegativeReply = (text: string) => NEGATIVE.test(text);
/** Garde la réponse elle-même (sans le message cité en dessous). */
export function replyExcerpt(text: string): string {
  const cut = text.split(/\n(?:>|le .{5,80} a [ée]crit|on .{5,80} wrote|-{2,}\s*(message d'origine|original message)|de\s*:|from\s*:)/i)[0] ?? "";
  return cut.replace(/\s+/g, " ").trim().slice(0, 400);
}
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
      .select("id, campaign_id, prospect_id, status, replied_at")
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
    const body = await fetchReplyText(key, m.id);
    if (isSpamChallenge(body)) {
      await db.from("outreach_events").insert({ recipient_id: r.id, campaign_id: r.campaign_id, type: "AUTO_REPLY", meta: { subject: (m.subject ?? "").slice(0, 120), challenge: true } });
      auto++;
      continue;
    }
    const excerpt = replyExcerpt(body);
    const negative = isNegativeReply(excerpt);
    // Une réponse arrête les relances. Réponse positive ou neutre : on lui envoie la page de l'entreprise
    // (étape 4, mise en relation en un clic). Refus : plus aucun e-mail, adresse retirée des envois.
    await db
      .from("outreach_recipients")
      .update({
        replied_at: m.created_at,
        ...(negative ? (r.status === "PENDING" || r.status === "QUEUED" ? { status: "SENT" } : {}) : { status: "PENDING", sequence_step: 4, priority: 2, attempts: 0 }),
        updated_at: now,
      })
      .eq("id", r.id);
    if (negative) await db.from("outreach_suppressions").upsert({ kind: "EMAIL", value: email, reason: "UNSUBSCRIBE", note: "A répondu non à une campagne" }, { onConflict: "kind,value", ignoreDuplicates: true });
    await db.from("outreach_events").insert({ recipient_id: r.id, campaign_id: r.campaign_id, type: "REPLY", meta: { subject: (m.subject ?? "").slice(0, 120), negative } });
    await notifyClient(db, r.campaign_id, r.prospect_id, excerpt, negative).catch((e) => logServerError("outreach reply notify", e));
    replies++;
  }
  if (fresh.length) await db.from("platform_settings").upsert({ key: CURSOR_KEY, value: { last: fresh[fresh.length - 1].created_at }, description: "Dernière réponse de prospect traitée" });
  return { replies, auto };
}

async function fetchReplyText(key: string, id: string): Promise<string> {
  try {
    const res = await fetch(`https://api.resend.com/emails/receiving/${id}`, { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" });
    if (!res.ok) return "";
    const j = (await res.json()) as { text?: string | null; html?: string | null };
    return j.text ?? (j.html ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ");
  } catch {
    return "";
  }
}

/** Le client est prévenu dans son espace (la réponse lui arrive aussi directement par e-mail). */
async function notifyClient(db: Db, campaignId: string, prospectId: string, excerpt: string, negative: boolean) {
  const { data: camp } = await db.from("outreach_campaigns").select("boost_id").eq("id", campaignId).maybeSingle();
  if (!camp?.boost_id) return;
  const [{ data: boost }, { data: prospect }] = await Promise.all([
    db.from("visibility_boosts").select("id, company_id").eq("id", camp.boost_id).maybeSingle(),
    db.from("outreach_prospects").select("name, email").eq("id", prospectId).maybeSingle(),
  ]);
  if (!boost) return;
  const { data: members } = await db.from("company_members").select("user_id").eq("company_id", boost.company_id);
  const who = (prospect?.name ?? "Une entreprise").slice(0, 80);
  const rows = (members ?? []).map((m) => ({
    user_id: m.user_id,
    type: "campaign_reply",
    title: negative ? `${who} a répondu : pas intéressé pour le moment` : `${who} a répondu à votre campagne`,
    body: [excerpt ? `« ${excerpt.slice(0, 200)} »` : null, !negative && prospect?.email ? `Contact : ${prospect.email}. Nous lui avons envoyé votre page pour être mis en relation.` : null].filter(Boolean).join(" "),
    link: `/dashboard/visibilite/${boost.id}`,
  }));
  if (rows.length) await db.from("notifications").insert(rows);
}
