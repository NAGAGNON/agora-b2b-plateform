import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { resultDue } from "@/lib/result-due";

type Db = ReturnType<typeof createAdminClient>;
const DAY = 86_400_000;
const nowMs = () => Date.now();

/**
 * Demande de résultat par e-mail : 3 semaines après la date limite d'une réponse envoyée (6 semaines après
 * le dépôt si l'offre n'a pas de date limite), sauf si l'avis de résultat a déjà été trouvé ; une seule fois, aux administrateurs de l'entreprise. Contrôlée par le réglage « application_reminders » (activé). Les rappels de date limite existent déjà
 * (offres suivies : 7 jours puis 2 jours avant).
 */
export async function processApplicationReminders(db: Db = createAdminClient(), { limit = 50 } = {}) {
  const { data: setting } = await db.from("platform_settings").select("value").eq("key", "application_reminders").maybeSingle();
  if ((setting?.value as { enabled?: boolean } | null)?.enabled !== true) return { sent: 0, skipped: "Rappels désactivés (réglage application_reminders)" };
  const { data: sentItems } = await db
    .from("pipeline_items")
    .select("id, company_id, submitted_at, result_asked_at, opportunity:opportunities!inner(id, title, response_deadline)")
    .eq("stage", "RESPONSE_SENT")
    .is("result_email_at", null)
    .is("award", null)
    .order("submitted_at", { ascending: true })
    .limit(1000);
  const items = (sentItems ?? [])
    .filter((i) => resultDue((Array.isArray(i.opportunity) ? i.opportunity[0] : i.opportunity)?.response_deadline, i.submitted_at, nowMs()))
    .slice(0, limit);
  let sent = 0;
  for (const i of items) {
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
        p_body: `Vous avez répondu à « ${o.title} ». ${o.response_deadline ? "La date limite est passée depuis 3 semaines" : "Votre dépôt date de plus de 6 semaines"} : avez-vous eu le résultat ? Indiquez-le en un clic. Si votre offre n'a pas été retenue, vous pouvez demander à l'acheteur les motifs du rejet pour progresser.`,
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
 * date limite n'est pas passée. Deux relances au plus, à 7 jours d'écart, regroupées en un seul e-mail par personne, aux administrateurs de l'entreprise,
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
  // UN SEUL e-mail par personne, toutes ses candidatures en attente dedans, et au plus une fois par semaine
  // (décision du fondateur le 10/12 : jamais un e-mail par candidature)
  const byUser = new Map<string, { title: string; days: number; id: string }[]>();
  const nudged: string[] = [];
  const counts = new Map<string, number>();
  for (const i of items ?? []) {
    const o = Array.isArray(i.opportunity) ? i.opportunity[0] : i.opportunity;
    if (!o?.response_deadline) continue;
    if (i.progress_nudged_at && new Date(i.progress_nudged_at).getTime() > now - 7 * DAY) continue;
    const days = Math.ceil((new Date(o.response_deadline).getTime() - now) / DAY);
    const { data: admins } = await db.from("company_members").select("user_id").eq("company_id", i.company_id).eq("role", "COMPANY_ADMIN");
    for (const a of admins ?? []) {
      if (!a.user_id) continue;
      if (!byUser.has(a.user_id)) byUser.set(a.user_id, []);
      byUser.get(a.user_id)!.push({ title: o.title, days, id: o.id });
    }
    nudged.push(i.id);
    counts.set(i.id, i.progress_nudges ?? 0);
  }
  let sent = 0;
  for (const [userId, list] of byUser) {
    const { count } = await db.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("type", "application_progress").gte("created_at", new Date(now - 7 * DAY).toISOString());
    if (count) continue;
    list.sort((a, b) => a.days - b.days);
    const lines = list.slice(0, 8).map((x) => `• ${x.title.slice(0, 90)} : ${x.days} jour${x.days > 1 ? "s" : ""} avant la date limite`);
    const more = list.length > 8 ? `\n… et ${list.length - 8} autre${list.length - 8 > 1 ? "s" : ""}.` : "";
    await db.rpc("notify_user", {
      p_user_id: userId,
      p_type: "application_progress",
      p_title: list.length > 1 ? `${list.length} candidatures vous attendent` : `Votre candidature vous attend : ${list[0].title}`.slice(0, 200),
      p_body: `${lines.join("\n")}${more}\nReprenez là où vous vous étiez arrêté : tout est gardé.`,
      p_link: list.length > 1 ? "/dashboard/candidatures" : `/dashboard/candidatures/${list[0].id}?guide=1`,
      p_send_email: true,
    });
    sent++;
  }
  for (const id of nudged) {
    await db.from("pipeline_items").update({ progress_nudges: (counts.get(id) ?? 0) + 1, progress_nudged_at: new Date().toISOString() }).eq("id", id);
  }
  return { sent };
}
