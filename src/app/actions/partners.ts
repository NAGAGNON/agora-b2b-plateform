"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession, requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { actionError } from "@/lib/errors";
import { flushEmailsAfterResponse } from "@/lib/email/flush";
import { PARTNERS } from "@/lib/partners";
import type { ActionResult } from "@/lib/validation";

const EVENTS = ["shown", "opened", "dismissed", "later", "service_click"] as const;

/** Suivi des affichages et clics de l'encart partenaire (aucune donnée personnelle en dehors du compte). */
export async function trackPartner(partnerKey: string, event: (typeof EVENTS)[number], opportunityId: string | null, stage: string | null, service?: string | null): Promise<void> {
  const p = PARTNERS.find((x) => x.key === partnerKey);
  if (!p || !EVENTS.includes(event)) return;
  const session = await getSession();
  if (!session) return;
  const db = createAdminClient();
  // Les comptes internes (fondateur, équipe) ne sont pas comptés.
  const { data: me } = await db.from("users").select("is_internal").eq("id", session.userId).maybeSingle();
  if (me?.is_internal) return;
  await db.from("partner_events").insert({
    partner_company_id: p.companyId,
    company_id: session.activeCompany?.company.id ?? null,
    user_id: session.userId,
    opportunity_id: opportunityId && z.uuid().safeParse(opportunityId).success ? opportunityId : null,
    event,
    service: service?.slice(0, 40) ?? null,
    stage: stage?.slice(0, 40) ?? null,
  });
}

const contactSchema = z.object({
  partner: z.string().min(1).max(40),
  service: z.string().max(40).optional().default(""),
  opportunityId: z.string().optional().default(""),
  stage: z.string().max(40).optional().default(""),
  body: z.string().trim().min(10, "Votre message est trop court (10 caractères au moins).").max(5000),
});

/** Écrire au partenaire : la conversation s'ouvre dans la messagerie et le contact est suivi (commission). */
export async function contactPartner(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const parsed = contactSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Message invalide" };
  const p = PARTNERS.find((x) => x.key === parsed.data.partner);
  if (!p) return { ok: false, error: "Partenaire introuvable." };
  const session = await getSession();
  if (!session) return { ok: false, error: "Connectez-vous pour écrire." };
  if (!session.activeCompany) return { ok: false, error: "Créez d'abord le profil de votre entreprise." };
  const companyId = session.activeCompany.company.id;
  const supabase = await createClient();
  const { data: conversationId, error } = await supabase.rpc("contact_company", { p_target_company_id: p.companyId, p_company_id: companyId, p_body: parsed.data.body });
  if (error || !conversationId) return actionError(error);
  const opp = z.uuid().safeParse(parsed.data.opportunityId).success ? parsed.data.opportunityId : null;
  const admin = createAdminClient();
  await admin.from("partner_events").insert({ partner_company_id: p.companyId, company_id: companyId, user_id: session.userId, opportunity_id: opp, event: "message_sent", service: parsed.data.service || null, stage: parsed.data.stage || null });
  const { data: existing } = await admin.from("partner_leads").select("id, status").eq("partner_company_id", p.companyId).eq("company_id", companyId).maybeSingle();
  if (existing) {
    await admin.from("partner_leads").update({ conversation_id: conversationId, service: parsed.data.service || null, opportunity_id: opp, updated_at: new Date().toISOString() }).eq("id", existing.id);
  } else {
    await admin.from("partner_leads").insert({ partner_company_id: p.companyId, company_id: companyId, user_id: session.userId, opportunity_id: opp, service: parsed.data.service || null, conversation_id: conversationId, commission_rate: p.commission });
  }
  flushEmailsAfterResponse();
  revalidatePath("/admin/partenaires");
  redirect(`/dashboard/messages/${conversationId}`);
}

const leadSchema = z.object({
  id: z.uuid(),
  status: z.enum(["NOUVEAU", "EN_DISCUSSION", "DEVIS", "CLIENT", "PERDU"]),
  amount: z.string().optional().default(""),
  note: z.string().max(1000).optional().default(""),
});

/** Équipe : statut commercial du contact (client signé, montant → commission due). */
export async function updatePartnerLead(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const parsed = leadSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, error: "Données invalides" };
  const amount = parsed.data.amount.trim() ? Number(parsed.data.amount.replace(",", ".").replace(/\s/g, "")) : null;
  if (amount !== null && (!Number.isFinite(amount) || amount < 0)) return { ok: false, error: "Montant invalide" };
  const { error } = await createAdminClient().from("partner_leads").update({ status: parsed.data.status, amount_eur: amount, note: parsed.data.note || null, updated_at: new Date().toISOString() }).eq("id", parsed.data.id);
  if (error) return actionError(error);
  revalidatePath("/admin/partenaires");
  return { ok: true };
}
