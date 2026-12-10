import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/errors";

type Db = ReturnType<typeof createAdminClient>;
const TEAM_COMPANY_ID = "8357f5c1-d2a5-4f55-b419-f8fd88b6a305";
const TEAM_USER_ID = "800d1cd0-198b-47a5-8bae-29218e3e2124";

export const welcomeText = (offer: string | null) =>
  `Bonjour,\n\nBienvenue sur LinkProB2B ! ${
    offer
      ? `J'ai vu que vous aviez déjà regardé des offres, notamment « ${offer} ». Bravo pour ce démarrage.`
      : "J'ai vu que vous aviez déjà commencé à regarder les offres. Bravo pour ce démarrage."
  }\n\nPour répondre à une offre, cliquez sur « Je postule à cette offre » : on vous pose une question à la fois, on vous dit quelles pièces fournir et on vous aide à préparer les documents (DC1, DC2, mémoire technique). Vous pouvez vous arrêter quand vous voulez, tout est gardé.\n\nSi une étape vous bloque ou si vous avez une question sur un marché, répondez-moi simplement ici, je vous aide.\n\nBonne journée,\nL'équipe LinkProB2B`;

/**
 * Message de bienvenue personnel (messagerie LinkPro), une seule fois par entreprise, aux nouveaux inscrits
 * (moins de 3 jours) qui sont vraiment actifs : au moins une fiche de candidature ouverte ou 5 offres consultées
 * dans les dernières 24 h. En journée seulement (8 h – 20 h, heure de Paris). Comptes de l'équipe exclus.
 */
export async function welcomeActiveNewcomers(db: Db = createAdminClient(), now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("fr-FR", { hour: "numeric", hour12: false, timeZone: "Europe/Paris" }).format(now));
  if (hour < 8 || hour >= 20) return { sent: 0, skipped: "hors des heures de journée" };
  const since = new Date(now.getTime() - 3 * 86_400_000).toISOString();
  const day = new Date(now.getTime() - 86_400_000).toISOString();
  const { data: users } = await db.from("users").select("id").gte("created_at", since).eq("status", "ACTIVE").eq("is_internal", false).limit(200);
  let sent = 0;
  for (const u of users ?? []) {
    try {
      const { data: ev } = await db.from("analytics_events").select("event_name, properties, created_at").eq("user_id", u.id).in("event_name", ["view_application", "view_opportunity"]).gte("created_at", day).order("created_at", { ascending: false }).limit(200);
      const apps = (ev ?? []).filter((e) => e.event_name === "view_application");
      const views = (ev ?? []).filter((e) => e.event_name === "view_opportunity");
      if (apps.length < 1 && views.length < 5) continue;
      const { data: mem } = await db.from("company_members").select("company_id").eq("user_id", u.id).limit(1).maybeSingle();
      if (!mem?.company_id || mem.company_id === TEAM_COMPANY_ID) continue;
      const { data: already } = await db.from("audit_logs").select("id").eq("action", "newcomer.welcomed").eq("entity_id", mem.company_id).limit(1).maybeSingle();
      if (already) continue;
      const { data: conv0 } = await db
        .from("conversations")
        .select("id")
        .eq("direct", true)
        .or(`and(buyer_company_id.eq.${TEAM_COMPANY_ID},supplier_company_id.eq.${mem.company_id}),and(buyer_company_id.eq.${mem.company_id},supplier_company_id.eq.${TEAM_COMPANY_ID})`)
        .limit(1)
        .maybeSingle();
      // Déjà en conversation avec l'équipe : pas de message automatique en plus
      if (conv0) continue;
      const props = (apps[0] ?? views[0])?.properties as Record<string, unknown> | null;
      const oppId = (props?.opportunity_id ?? props?.id) as string | undefined;
      const { data: opp } = oppId ? await db.from("opportunities").select("title").eq("id", oppId).maybeSingle() : { data: null };
      const offer = opp?.title ? (opp.title.length > 80 ? `${opp.title.slice(0, 79).trimEnd()}…` : opp.title) : null;
      // Enregistré avant l'envoi : jamais deux messages de bienvenue
      await db.from("audit_logs").insert({ action: "newcomer.welcomed", entity_type: "company", entity_id: mem.company_id, metadata: { user_id: u.id, auto: true } });
      const { data: conv, error: ce } = await db
        .from("conversations")
        .insert({ buyer_company_id: TEAM_COMPANY_ID, supplier_company_id: mem.company_id, subject: "Bienvenue sur LinkProB2B", created_by: TEAM_USER_ID, direct: true, last_message_at: now.toISOString() })
        .select("id")
        .single();
      if (ce) throw ce;
      const { error } = await db.from("messages").insert({ conversation_id: conv.id, sender_user_id: TEAM_USER_ID, sender_company_id: TEAM_COMPANY_ID, body: welcomeText(offer) });
      if (error) throw error;
      await db.rpc("notify_user", { p_user_id: u.id, p_type: "new_message", p_title: "Nouveau message de LinkProB2B", p_body: "Bienvenue sur LinkProB2B : un message vous attend dans votre messagerie.", p_link: `/dashboard/messages/${conv.id}`, p_send_email: true });
      sent++;
    } catch (e) {
      logServerError("newcomer welcome", e);
    }
  }
  return { sent };
}
