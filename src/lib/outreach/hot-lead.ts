import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { logServerError } from "@/lib/errors";

type Db = SupabaseClient<Database>;

/**
 * Entreprise « chaude » : elle vient d'ouvrir la fiche du client depuis un e-mail de campagne.
 * Le client est prévenu une seule fois par entreprise, avec de quoi l'appeler le jour même
 * (site de l'entreprise, où figure son téléphone). Jamais de numéro inventé.
 */
export async function notifyHotLead(db: Db, recipient: { id: string; campaign_id: string; prospect_id: string }) {
  try {
    const { count } = await db.from("outreach_events").select("id", { count: "exact", head: true }).eq("recipient_id", recipient.id).eq("type", "CLICK");
    if ((count ?? 0) > 1) return; // déjà signalée
    const { data: camp } = await db.from("outreach_campaigns").select("boost_id").eq("id", recipient.campaign_id).maybeSingle();
    if (!camp?.boost_id) return;
    const [{ data: boost }, { data: p }] = await Promise.all([
      db.from("visibility_boosts").select("id, company_id").eq("id", camp.boost_id).maybeSingle(),
      db.from("outreach_prospects").select("name, email, website, city").eq("id", recipient.prospect_id).maybeSingle(),
    ]);
    if (!boost || !p) return;
    const { data: members } = await db.from("company_members").select("user_id").eq("company_id", boost.company_id);
    const who = (p.name ?? "Une entreprise").slice(0, 80);
    const body = [
      `${who}${p.city ? ` (${p.city})` : ""} vient de consulter votre fiche depuis votre campagne. C'est le bon moment pour l'appeler, aujourd'hui de préférence.`,
      p.website ? `Son téléphone est sur son site : ${p.website}.` : null,
      p.email ? `E-mail : ${p.email}.` : null,
    ]
      .filter(Boolean)
      .join(" ");
    const rows = (members ?? []).map((m) => ({ user_id: m.user_id, type: "campaign_hot_lead", title: `${who} s'intéresse à vous : appelez-la aujourd'hui`, body, link: `/dashboard/visibilite/${boost.id}` }));
    if (rows.length) await db.from("notifications").insert(rows);
  } catch (e) {
    logServerError("outreach hot lead", e);
  }
}
