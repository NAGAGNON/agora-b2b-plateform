import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;
const DAY = 86_400_000;
const nowMs = () => Date.now();

/**
 * Demande de résultat par e-mail : 3 semaines après la date limite d'une réponse envoyée, une seule
 * fois, aux administrateurs de l'entreprise. Contrôlée par le réglage « application_reminders » (activé). Les rappels de date limite existent déjà
 * (offres suivies : 7 jours puis 2 jours avant).
 */
export async function processApplicationReminders(db: Db = createAdminClient(), { limit = 50 } = {}) {
  const { data: setting } = await db.from("platform_settings").select("value").eq("key", "application_reminders").maybeSingle();
  if ((setting?.value as { enabled?: boolean } | null)?.enabled !== true) return { sent: 0, skipped: "Rappels désactivés (réglage application_reminders)" };
  const before = new Date(nowMs() - 21 * DAY).toISOString();
  const { data: items } = await db
    .from("pipeline_items")
    .select("id, company_id, result_asked_at, opportunity:opportunities!inner(id, title, response_deadline)")
    .eq("stage", "RESPONSE_SENT")
    .is("result_email_at", null)
    .lt("opportunity.response_deadline", before)
    .limit(limit);
  let sent = 0;
  for (const i of items ?? []) {
    const o = Array.isArray(i.opportunity) ? i.opportunity[0] : i.opportunity;
    if (!o) continue;
    // Résultat déjà demandé sur le site récemment : pas d'e-mail en plus
    if (i.result_asked_at && new Date(i.result_asked_at).getTime() > nowMs() - 14 * DAY) {
      await db.from("pipeline_items").update({ result_email_at: new Date().toISOString() }).eq("id", i.id);
      continue;
    }
    const { data: admins } = await db.from("company_members").select("user_id").eq("company_id", i.company_id).eq("role", "COMPANY_ADMIN");
    for (const a of admins ?? []) {
      await db.rpc("notify_user", {
        p_user_id: a.user_id,
        p_type: "application_result",
        p_title: `Avez-vous eu le résultat ? ${o.title}`.slice(0, 200),
        p_body: `Vous avez répondu à « ${o.title} ». La date limite est passée depuis 3 semaines : avez-vous eu le résultat ? Indiquez-le en un clic. Si votre offre n'a pas été retenue, vous pouvez demander à l'acheteur les motifs du rejet pour progresser.`,
        p_link: `/dashboard/candidatures/${o.id}`,
        p_send_email: true,
      });
    }
    await db.from("pipeline_items").update({ result_email_at: new Date().toISOString() }).eq("id", i.id);
    sent++;
  }
  return { sent };
}

/**
 * Relance d'avancement : une candidature commencée (« en préparation »), sans activité depuis 2 jours, dont la
 * date limite n'est pas passée. Deux relances au plus, à 4 jours d'écart, aux administrateurs de l'entreprise,
 * avec un lien qui rouvre le questionnaire guidé là où la personne s'était arrêtée. Même réglage que la demande
 * de résultat (« application_reminders »).
 */
export async function processProgressNudges(db: Db = createAdminClient(), { limit = 100 } = {}) {
  const { data: setting } = await db.from("platform_settings").select("value").eq("key", "application_reminders").maybeSingle();
  if ((setting?.value as { enabled?: boolean } | null)?.enabled !== true) return { sent: 0, skipped: "Rappels désactivés (réglage application_reminders)" };
  const now = nowMs();
  const { data: items } = await db
    .from("pipeline_items")
    .select("id, company_id, docs_done, progress_nudges, progress_nudged_at, updated_at, opportunity:opportunities!inner(id, title, response_deadline)")
    .eq("stage", "RESPONSE_PREPARING")
    .lt("progress_nudges", 2)
    .lt("updated_at", new Date(now - 2 * DAY).toISOString())
    .gt("opportunity.response_deadline", new Date(now + DAY).toISOString())
    .limit(limit);
  let sent = 0;
  for (const i of items ?? []) {
    const o = Array.isArray(i.opportunity) ? i.opportunity[0] : i.opportunity;
    if (!o?.response_deadline) continue;
    if (i.progress_nudged_at && new Date(i.progress_nudged_at).getTime() > now - 4 * DAY) continue;
    const days = Math.ceil((new Date(o.response_deadline).getTime() - now) / DAY);
    const ready = (i.docs_done ?? []).filter((d: number) => d >= 20).length;
    const progress = ready ? `Vous avez déjà ${ready} pièce${ready > 1 ? "s" : ""} prête${ready > 1 ? "s" : ""}. ` : "";
    const { data: admins } = await db.from("company_members").select("user_id").eq("company_id", i.company_id).eq("role", "COMPANY_ADMIN");
    for (const a of admins ?? []) {
      await db.rpc("notify_user", {
        p_user_id: a.user_id,
        p_type: "application_progress",
        p_title: `Votre candidature vous attend : ${o.title}`.slice(0, 200),
        p_body: `${progress}Il reste ${days} jour${days > 1 ? "s" : ""} avant la date limite. Reprenez le questionnaire là où vous vous étiez arrêté : quelques minutes suffisent pour avancer.`,
        p_link: `/dashboard/candidatures/${o.id}?guide=1`,
        p_send_email: true,
      });
    }
    await db
      .from("pipeline_items")
      .update({ progress_nudges: (i.progress_nudges ?? 0) + 1, progress_nudged_at: new Date().toISOString() })
      .eq("id", i.id);
    sent++;
  }
  return { sent };
}
