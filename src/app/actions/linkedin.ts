"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCompany } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/rate-limit";
import type { ActionResult } from "@/lib/validation";

const DAY = 86_400_000;

const schema = z.object({
  boostId: z.uuid(),
  recipientId: z.uuid(),
  action: z.enum(["visited", "connected", "meeting", "invited", "accepted", "not_yet", "messaged", "followed", "replied", "skip", "profile"]),
  profileUrl: z.string().trim().max(300).optional(),
});

/**
 * LinkedIn assisté : le client indique ce qu'il a fait sur LinkedIn (nous n'envoyons rien à sa place).
 * La tâche suivante revient d'elle-même au bon moment (acceptation, message, relance).
 */
export async function linkedinStep(input: z.input<typeof schema>): Promise<ActionResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Action invalide." };
  const session = await requireCompany("/dashboard/visibilite");
  if (!(await rateLimit("linkedin-step", 300, 3600))) return { ok: false, error: "Trop d'actions. Réessayez dans un moment." };
  const { boostId, recipientId, action } = parsed.data;
  const db = createAdminClient();
  // L'entreprise ne peut agir que sur sa propre campagne et ses propres destinataires
  const { data: boost } = await db.from("visibility_boosts").select("id").eq("id", boostId).eq("company_id", session.activeCompany.company.id).maybeSingle();
  if (!boost) return { ok: false, error: "Campagne introuvable." };
  const { data: rec } = await db.from("outreach_recipients").select("id, campaign_id").eq("id", recipientId).maybeSingle();
  const { data: camp } = rec ? await db.from("outreach_campaigns").select("boost_id").eq("id", rec.campaign_id).maybeSingle() : { data: null };
  if (!rec || camp?.boost_id !== boostId) return { ok: false, error: "Entreprise introuvable dans cette campagne." };

  const { data: cur } = await db.from("linkedin_steps").select("stage, invited_at").eq("boost_id", boostId).eq("recipient_id", recipientId).maybeSingle();
  const now = Date.now();
  const at = (ms: number) => new Date(now + ms).toISOString();
  const nowIso = new Date(now).toISOString();
  let patch: Record<string, unknown>;
  switch (action) {
    case "visited":
      // Méthode lemlist : visite du profil le lendemain de l'e-mail, invitation le jour suivant
      patch = { stage: "INVITE", due_at: at(DAY) };
      break;
    case "connected":
      // Déjà en relation sur LinkedIn : message directement
      patch = { stage: "MESSAGE", accepted_at: nowIso, due_at: nowIso };
      break;
    case "meeting":
      // Rendez-vous obtenu : la séquence s'arrête partout (e-mails compris) et le résultat est compté
      await db.from("outreach_recipients").update({ converted_at: nowIso }).eq("id", recipientId).is("converted_at", null);
      await db.from("audit_logs").insert({ action: "visibility.meeting", entity_type: "visibility_boost", entity_id: boostId, actor_user_id: session.userId, metadata: { recipient_id: recipientId } });
      patch = { stage: "REPLIED", replied_at: nowIso };
      break;
    case "invited":
      // Laisser 2 jours pour accepter
      patch = { stage: "WAITING", invited_at: nowIso, due_at: at(2 * DAY) };
      break;
    case "accepted":
      patch = { stage: "MESSAGE", accepted_at: nowIso, due_at: nowIso };
      break;
    case "not_yet": {
      // Toujours pas acceptée : on revérifie dans 3 jours, on abandonne au bout de 3 semaines
      const old = cur?.invited_at && now - new Date(cur.invited_at).getTime() > 21 * DAY;
      patch = old ? { stage: "DONE" } : { stage: "WAITING", due_at: at(3 * DAY) };
      break;
    }
    case "messaged":
      // Relance 5 jours plus tard sans réponse
      patch = { stage: "FOLLOWUP", messaged_at: nowIso, due_at: at(5 * DAY) };
      break;
    case "followed":
      patch = { stage: "DONE", followed_up_at: nowIso };
      break;
    case "replied":
      patch = { stage: "REPLIED", replied_at: nowIso };
      break;
    case "skip":
      patch = { stage: "SKIPPED" };
      break;
    case "profile": {
      const url = (parsed.data.profileUrl ?? "").split("?")[0];
      if (url && !/^https:\/\/([a-z]{2,3}\.)?linkedin\.com\/(in|company)\/[^/\s]+\/?$/.test(url)) return { ok: false, error: "Collez l'adresse d'un profil LinkedIn (elle commence par https://www.linkedin.com/in/)." };
      patch = { profile_url: url || null };
      break;
    }
  }
  const { error } = await db
    .from("linkedin_steps")
    .upsert({ boost_id: boostId, recipient_id: recipientId, ...(cur ? {} : { stage: "VISIT" }), ...patch, updated_by: session.userId, updated_at: nowIso }, { onConflict: "boost_id,recipient_id" });
  if (error) return { ok: false, error: "Enregistrement impossible pour le moment." };
  revalidatePath(`/dashboard/visibilite/${boostId}`);
  return { ok: true, message: "C'est noté." };
}

/** « Rendez-vous obtenu » depuis la liste « À contacter » (entreprise repérée par son adresse e-mail). */
export async function markMeeting(boostId: string, email: string): Promise<ActionResult> {
  const session = await requireCompany("/dashboard/visibilite");
  if (!z.uuid().safeParse(boostId).success || !z.email().safeParse(email).success) return { ok: false, error: "Action invalide." };
  const db = createAdminClient();
  const { data: boost } = await db.from("visibility_boosts").select("id").eq("id", boostId).eq("company_id", session.activeCompany.company.id).maybeSingle();
  if (!boost) return { ok: false, error: "Campagne introuvable." };
  const { data: camp } = await db.from("outreach_campaigns").select("id").eq("kind", "BOOST").eq("boost_id", boostId).maybeSingle();
  const { data: rec } = camp ? await db.from("outreach_recipients").select("id").eq("campaign_id", camp.id).ilike("email", email.replace(/[\\%_]/g, (c) => `\\${c}`)).limit(1).maybeSingle() : { data: null };
  if (!rec) return { ok: false, error: "Entreprise introuvable dans cette campagne." };
  return linkedinStep({ boostId, recipientId: rec.id, action: "meeting" });
}
