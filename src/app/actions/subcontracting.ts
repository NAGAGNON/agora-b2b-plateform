"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/errors";
import type { ActionResult } from "@/lib/validation";

/**
 * « LinkPro les contacte pour moi » (page Sous-traitance) : l'entreprise titulaire est ajoutée à la campagne
 * de visibilité en cours du membre. Elle reçoit la même présentation que les autres destinataires (séquence,
 * désinscription, liste d'opposition revérifiée à l'envoi). Jamais deux fois la même entreprise pour une offre.
 */
export async function contactWinnerForMe(prospectId: string): Promise<ActionResult<{ needCampaign?: boolean }>> {
  if (!z.string().uuid().safeParse(prospectId).success) return { ok: false, error: "Entreprise introuvable." };
  const session = await getSession();
  const company = session?.activeCompany?.company;
  if (!session || !company) return { ok: false, error: "Connectez-vous pour continuer." };
  const db = createAdminClient();
  try {
    const { data: boost } = await db.from("visibility_boosts").select("id").eq("company_id", company.id).eq("target", "COMPANY").eq("status", "ACTIVE").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!boost) return { ok: true, data: { needCampaign: true } };
    const { data: campaigns } = await db.from("outreach_campaigns").select("id").eq("boost_id", boost.id).order("created_at", { ascending: false });
    if (!campaigns?.length) return { ok: false, error: "Votre campagne démarre : réessayez dans quelques heures." };
    const { data: p } = await db.from("outreach_prospects").select("id, name, email, status, siren").eq("id", prospectId).maybeSingle();
    if (!p?.email || p.status !== "ACTIVE") return { ok: false, error: "Nous n'avons pas encore l'adresse de cette entreprise." };
    const email = p.email.toLowerCase();
    const domain = email.split("@")[1] ?? "";
    const { data: supp } = await db.from("outreach_suppressions").select("kind").or(`and(kind.eq.EMAIL,value.eq.${email}),and(kind.eq.DOMAIN,value.eq.${domain})${p.siren ? `,and(kind.eq.SIREN,value.eq.${p.siren})` : ""}`).limit(1);
    if (supp?.length) return { ok: false, error: "Cette entreprise a demandé à ne plus recevoir de présentations." };
    const { data: already } = await db.from("outreach_recipients").select("id").eq("prospect_id", p.id).in("campaign_id", campaigns.map((c) => c.id)).limit(1);
    if (already?.length) return { ok: true, message: "Déjà prévu : cette entreprise reçoit votre présentation." };
    const campaignId = campaigns[0].id;
    const { error } = await db.from("outreach_recipients").insert({
      campaign_id: campaignId,
      prospect_id: p.id,
      email,
      score: 100,
      reasons: ["Choisie par l'entreprise présentée (titulaire de marchés publics)"],
      status: "PENDING",
      variant: 1,
      subject: `${company.name} pour ${p.name}`.slice(0, 200),
    });
    if (error) throw error;
    await db.from("outreach_campaigns").update({ status: "VALIDATED", updated_at: new Date().toISOString() }).eq("id", campaignId).in("status", ["SENT", "SIMULATED", "CANCELLED"]);
    revalidatePath("/dashboard/sous-traitance");
    return { ok: true, message: "C'est noté : nous lui présentons votre entreprise au prochain envoi (jours ouvrés)." };
  } catch (e) {
    logServerError("contactWinnerForMe", e);
    return { ok: false, error: "Une erreur est survenue, réessayez." };
  }
}
