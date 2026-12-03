import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Le visiteur (destinataire d'un e-mail de prospection) a reçu la présentation de CETTE entreprise :
 * il peut voir ses coordonnées et lui écrire sans créer de compte.
 */
export async function guestCanContact(visitor: { campaign_id: string } | null, companyId: string): Promise<boolean> {
  if (!visitor) return false;
  const db = createAdminClient();
  const { data: camp } = await db.from("outreach_campaigns").select("kind, boost_id").eq("id", visitor.campaign_id).maybeSingle();
  if (camp?.kind !== "BOOST" || !camp.boost_id) return false;
  const { data: boost } = await db.from("visibility_boosts").select("company_id").eq("id", camp.boost_id).maybeSingle();
  return boost?.company_id === companyId;
}
