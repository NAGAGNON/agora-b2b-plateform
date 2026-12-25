import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { logServerError } from "@/lib/errors";
import { prettyCity, prettyName } from "@/lib/outreach/names";
import { ownWebsite } from "@/lib/outreach/own-website";
import { isCampaignPauseDay } from "@/lib/weekend";

type Db = SupabaseClient<Database>;
type Lead = { name: string | null; city?: string | null; phone?: string | null; email?: string | null; website?: string | null };

/** Texte de l'alerte : ce qui s'est vraiment passé (fiche regardée) et de quoi joindre l'entreprise, jamais inventé. */
export function hotLeadMessage(p: Lead, now = new Date()): { title: string; body: string } {
  const who = (prettyName(p.name) || "Une entreprise").slice(0, 80);
  const city = prettyCity(p.city);
  const site = ownWebsite(p.website);
  const reach = p.phone || site ? "appelez" : "écrivez-lui";
  const when = isCampaignPauseDay(now) ? "au prochain jour ouvré" : "aujourd'hui";
  const body = [
    `${who}${city ? ` (${city})` : ""} vient de regarder votre fiche depuis l'e-mail de votre campagne. C'est le bon moment pour proposer vos services.`,
    p.phone ? `Téléphone : ${p.phone}.` : null,
    site ? `${p.phone ? "Site" : "Son téléphone est souvent sur son site"} : ${site}` : null,
    p.email ? `E-mail : ${p.email}` : null,
  ]
    .filter(Boolean)
    .join(" ");
  return { title: `${who} a regardé votre fiche : ${reach} ${when}`, body };
}

/**
 * Entreprise « chaude » : une vraie personne a affiché la fiche du client depuis un e-mail de campagne
 * (visite confirmée, voir confirmed-visit.ts : jamais sur la simple ouverture d'un lien, que les
 * messageries vérifient toutes seules). Le client est prévenu une seule fois par entreprise.
 */
export async function notifyHotLead(db: Db, recipient: { id: string; campaign_id: string; prospect_id: string }) {
  try {
    const { count } = await db.from("outreach_events").select("id", { count: "exact", head: true }).eq("recipient_id", recipient.id).eq("type", "CLICK").eq("meta->>confirmed", "true");
    if ((count ?? 0) > 1) return; // déjà signalée
    const { data: camp } = await db.from("outreach_campaigns").select("boost_id").eq("id", recipient.campaign_id).maybeSingle();
    if (!camp?.boost_id) return;
    const [{ data: boost }, { data: p }] = await Promise.all([
      db.from("visibility_boosts").select("id, company_id").eq("id", camp.boost_id).maybeSingle(),
      db.from("outreach_prospects").select("name, email, phone, website, city").eq("id", recipient.prospect_id).maybeSingle(),
    ]);
    if (!boost || !p) return;
    const { data: members } = await db.from("company_members").select("user_id").eq("company_id", boost.company_id);
    const rows = (members ?? []).map((m) => ({ user_id: m.user_id, type: "campaign_hot_lead", ...hotLeadMessage(p), link: `/dashboard/visibilite/${boost.id}` }));
    if (rows.length) await db.from("notifications").insert(rows);
  } catch (e) {
    logServerError("outreach hot lead", e);
  }
}
