import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/errors";
import { notifyHotLead } from "@/lib/outreach/hot-lead";
import { outreachVisitor, track } from "@/lib/outreach/tracking";

/** Pages revues dans la même demi-heure : une seule visite. */
const SAME_VISIT_MS = 30 * 60_000;

/** Fiche présentée par une campagne de visibilité (null pour les autres campagnes). */
export async function campaignSlug(campaignId: string): Promise<string | null> {
  const { data: camp } = await createAdminClient().from("outreach_campaigns").select("kind, intro_template").eq("id", campaignId).maybeSingle();
  if (camp?.kind !== "BOOST") return null;
  try {
    const slug = (JSON.parse(camp.intro_template ?? "{}") as { slug?: string }).slug;
    return slug && /^[a-z0-9-]+$/.test(slug) ? slug : null;
  } catch {
    return null;
  }
}

/**
 * Une vraie personne est sur la fiche présentée par la campagne : l'ouverture est comptée et le client
 * prévenu. Appelé par la mesure d'audience, qui attend un geste (souris, doigt, clavier) puis 2 secondes
 * de présence. L'ouverture du lien ne suffit pas : les messageries ouvrent elles-mêmes les liens reçus
 * pour les vérifier, parfois des jours après l'envoi et avec un navigateur ordinaire (en décembre 2026,
 * 23 des 67 « entreprises intéressées » n'avaient jamais affiché la fiche). Jamais bloquant.
 */
export async function confirmCampaignVisit(token: string | undefined, path: string): Promise<boolean> {
  if (!token || !path.startsWith("/entreprises/")) return false;
  try {
    const visitor = await outreachVisitor(token);
    if (!visitor) return false;
    const slug = await campaignSlug(visitor.campaign_id);
    if (!slug || path !== `/entreprises/${slug}`) return false;
    const db = createAdminClient();
    const { count } = await db
      .from("outreach_events")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", visitor.id)
      .eq("type", "CLICK")
      .eq("meta->>confirmed", "true")
      .gt("created_at", new Date(Date.now() - SAME_VISIT_MS).toISOString());
    if (count) return false;
    await track(visitor, "CLICK", { meta: { to: "fiche", confirmed: true } });
    await notifyHotLead(db, visitor);
    return true;
  } catch (e) {
    logServerError("outreach confirmed visit", e);
    return false;
  }
}
