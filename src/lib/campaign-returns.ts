import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { prettyCity, prettyName } from "@/lib/outreach/names";
import { isCampaignPauseDay } from "@/lib/weekend";
import { callScript, returnTitle, shortActivity, type CampaignReturn, type ReturnKind } from "@/lib/campaign-returns-text";

type Db = ReturnType<typeof createAdminClient>;
const DAY = 86_400_000;
/** Rappels par e-mail tant que le client n'a pas indiqué la suite : 2 jours après, puis 4 jours plus tard. Jamais plus de deux. */
const MAX_REMINDERS = 2;
const COLS = "id, kind, company, activity, city, email, phone, message, created_at";
type Row = { id: string; kind: string; company: string; activity: string | null; city: string | null; email: string; phone: string | null; message: string; created_at: string };

export const toReturn = (r: Row): CampaignReturn => ({
  id: r.id,
  kind: r.kind as ReturnKind,
  who: prettyName(r.company),
  activity: shortActivity(r.activity),
  city: r.city ? prettyCity(r.city) || null : null,
  email: r.email,
  phone: r.phone,
  quote: r.kind === "INTRO" ? null : r.message,
  at: r.created_at,
});

/** Retours sans suite indiquée, le plus récent d'abord (ceux mis en attente par le client sont masqués jusqu'à leur date). */
export async function openReturns(db: Db, companyId: string): Promise<CampaignReturn[]> {
  const { data } = await db
    .from("company_contacts")
    .select(COLS)
    .eq("company_id", companyId)
    .is("handled_at", null)
    .or(`snoozed_until.is.null,snoozed_until.lte.${new Date().toISOString()}`)
    .order("created_at", { ascending: false })
    .limit(10);
  return (data ?? []).map(toReturn);
}

/** Une réponse reçue par e-mail devient un retour à traiter dans l'espace du client. */
export async function addReplyReturn(
  db: Db,
  r: { companyId: string; recipientId: string; prospect: { name: string | null; email: string | null; city: string | null; activity: string | null; naf_label: string | null; phone: string | null } | null; from: string; kind: "REPLY" | "QUESTION"; excerpt: string; phone: string | null; at: string },
) {
  const who = (r.prospect?.name ?? r.from).slice(0, 120);
  const { error } = await db.from("company_contacts").insert({
    company_id: r.companyId,
    outreach_recipient_id: r.recipientId,
    kind: r.kind,
    name: who,
    company: who,
    email: r.from,
    phone: (r.phone ?? r.prospect?.phone ?? null)?.slice(0, 30) ?? null,
    message: r.excerpt.length >= 10 ? r.excerpt.slice(0, 2000) : `Réponse : ${r.excerpt}`.padEnd(10, "."),
    activity: r.prospect?.activity ?? r.prospect?.naf_label ?? null,
    city: r.prospect?.city ?? null,
    created_at: r.at,
    remind_at: new Date(Date.now() + 2 * DAY).toISOString(),
  });
  if (error) throw error;
}

export const RETURN_LINK = "/dashboard?retours=1";

/** Paragraphes d'un retour dans un e-mail : qui, ce qu'elle a dit, comment la joindre. */
export function returnParagraphs(r: CampaignReturn): string[] {
  const about = [r.activity, r.city].filter(Boolean).join(", ");
  return [
    `${returnTitle(r)}${about ? ` (${about})` : ""}.${r.quote ? ` Son message : « ${r.quote.slice(0, 500)} »` : ""}`,
    `Pour la joindre : ${[r.phone, r.email].filter(Boolean).join(" ou ")}`,
  ];
}

/**
 * Rappel au client qui n'a pas encore donné suite à un retour : un seul e-mail par entreprise cliente, tous ses
 * retours dedans, en journée et en semaine (rien les jours de fête).
 */
export async function remindCampaignReturns(db: Db, now = new Date()): Promise<{ rappels: number; skipped?: string }> {
  if (isCampaignPauseDay(now)) return { rappels: 0, skipped: "week-end ou jour de fête" };
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false }).format(now));
  if (process.env.OUTREACH_WEEKEND_SENDS !== "1" && (hour < 8 || hour >= 19)) return { rappels: 0, skipped: "hors de la journée" };
  const { data: due } = await db.from("company_contacts").select("company_id").is("handled_at", null).lte("remind_at", now.toISOString()).lt("reminders", MAX_REMINDERS).limit(200);
  let rappels = 0;
  for (const companyId of new Set((due ?? []).map((d) => d.company_id))) {
    const [{ data: rows }, { data: company }, { data: members }] = await Promise.all([
      db.from("company_contacts").select(`${COLS}, reminders`).eq("company_id", companyId).is("handled_at", null).lt("reminders", MAX_REMINDERS).order("created_at", { ascending: false }).limit(10),
      db.from("companies").select("name, status").eq("id", companyId).maybeSingle(),
      db.from("company_members").select("user_id").eq("company_id", companyId),
    ]);
    if (!rows?.length) continue;
    // Décompté avant l'envoi : deux passages en même temps n'envoient pas deux rappels
    let claimed = 0;
    for (const r of rows) {
      const next = r.reminders + 1;
      const { data: ok } = await db
        .from("company_contacts")
        .update({ reminders: next, remind_at: next < MAX_REMINDERS ? new Date(now.getTime() + 4 * DAY).toISOString() : null })
        .eq("id", r.id)
        .eq("reminders", r.reminders)
        .select("id");
      claimed += ok?.length ?? 0;
    }
    if (!claimed || !company || company.status !== "ACTIVE") continue;
    const { data: users } = await db.from("users").select("id, email").in("id", (members ?? []).map((m) => m.user_id)).eq("status", "ACTIVE").eq("notify_email", true);
    const list = rows.map(toReturn);
    const one = list.length === 1;
    const title = one ? returnTitle(list[0]) : `${list.length} entreprises attendent votre réponse`;
    const mails = (users ?? [])
      .filter((u) => u.email)
      .map((u) => ({
        user_id: u.id,
        to_email: u.email!,
        template: "campaign_return",
        subject: `Rappel : ${title}`,
        payload: {
          type: "campaign_return",
          title,
          paragraphs: [
            `Votre campagne de visibilité a obtenu ${one ? "un retour" : `${list.length} retours`}, et vous ne nous avez pas encore dit si vous avez pris contact.`,
            ...list.flatMap(returnParagraphs),
            `Que dire au téléphone ? « ${callScript(list[0].kind, company.name)} »`,
            "C'est déjà fait ? Indiquez-le en un clic dans votre espace et vous ne recevrez plus de rappel.",
          ],
          link: RETURN_LINK,
        },
      }));
    if (mails.length) await db.from("email_outbox").insert(mails);
    rappels += mails.length;
  }
  return { rappels };
}
