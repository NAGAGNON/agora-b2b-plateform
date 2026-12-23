"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/auth";
import { actionError } from "@/lib/errors";
import { flushEmailsAfterResponse } from "@/lib/email/flush";
import { messageSchema, parseForm, type ActionResult } from "@/lib/validation";
import { ASSISTANT_COMPANY_ID, assistantReply } from "@/lib/support-assistant";

const startSchema = z.object({
  opportunityId: z.uuid(),
  supplierCompanyId: z.uuid(),
  body: z.string().trim().min(1, "Message vide").max(5000),
});

/** Ouvre (ou reprend) la conversation liée à une opportunité — règles vérifiées en base. */
export async function startConversation(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const parsed = parseForm(startSchema, fd);
  if (!parsed.success) return parsed.result;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_conversation", {
    p_opportunity_id: parsed.data.opportunityId,
    p_supplier_company_id: parsed.data.supplierCompanyId,
    p_body: parsed.data.body,
  });
  if (error || !data) return actionError(error);
  await supabase.rpc("track_event", { p_event_name: "contact_company", p_properties: { opportunity_id: parsed.data.opportunityId } });
  redirect(`/dashboard/messages/${data}`);
}

export async function sendMessage(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const parsed = parseForm(messageSchema, fd);
  if (!parsed.success) return parsed.result;
  const supabase = await createClient();
  const { conversationId, body } = parsed.data;
  // Pièce jointe déjà envoyée au stockage et vérifiée (voir actions/uploads.ts).
  const attachmentPath = typeof fd.get("attachmentPath") === "string" && fd.get("attachmentPath") ? String(fd.get("attachmentPath")) : undefined;
  const attachmentName = attachmentPath ? String(fd.get("attachmentName") ?? "piece-jointe").slice(0, 200) : undefined;
  const { error } = await supabase.rpc("send_message", {
    p_conversation_id: conversationId,
    p_body: body,
    p_attachment_path: attachmentPath,
    p_attachment_name: attachmentName,
  });
  if (error) return actionError(error);
  flushEmailsAfterResponse();
  // Conversation avec l'assistant : la réponse est préparée juste après l'envoi.
  const { data: conv } = await supabase.from("conversations").select("buyer_company_id").eq("id", conversationId).maybeSingle();
  if (conv?.buyer_company_id === ASSISTANT_COMPANY_ID) after(() => assistantReply(conversationId).catch(() => "erreur"));
  revalidatePath(`/dashboard/messages/${conversationId}`);
  revalidatePath("/dashboard/messages");
  return { ok: true };
}

const directSchema = z.object({
  targetCompanyId: z.uuid(),
  body: z.string().trim().min(10, "Votre message est trop court (10 caractères au moins).").max(5000),
});

/** Écrire à une entreprise de l'annuaire : la conversation directe s'ouvre (ou reprend) dans la messagerie. */
export async function contactCompany(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const parsed = parseForm(directSchema, fd);
  if (!parsed.success) return parsed.result;
  const session = await getSession();
  if (!session) return { ok: false, error: "Connectez-vous pour écrire à cette entreprise." };
  if (!session.activeCompany) return { ok: false, error: "Créez d'abord le profil de votre entreprise pour écrire aux autres entreprises." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("contact_company", {
    p_target_company_id: parsed.data.targetCompanyId,
    p_company_id: session.activeCompany.company.id,
    p_body: parsed.data.body,
  });
  if (error || !data) return actionError(error);
  flushEmailsAfterResponse();
  revalidatePath("/dashboard/messages");
  redirect(`/dashboard/messages/${data}`);
}


/**
 * « Être mis en relation » : un clic envoie une demande déjà rédigée, au nom de l'entreprise du membre, dans la
 * messagerie. Une conversation déjà ouverte avec cette entreprise n'est jamais relancée par ce bouton.
 */
export async function askIntroduction(targetCompanyId: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(targetCompanyId).success) return { ok: false, error: "Entreprise introuvable." };
  const session = await getSession();
  if (!session) return { ok: false, error: "Connectez-vous pour contacter cette entreprise." };
  const mine = session.activeCompany?.company;
  if (!mine) return { ok: false, error: "Créez d'abord le profil de votre entreprise pour contacter les autres entreprises." };
  const supabase = await createClient();
  const { data: open } = await supabase
    .from("conversations")
    .select("id")
    .eq("direct", true)
    .or(`and(buyer_company_id.eq.${mine.id},supplier_company_id.eq.${targetCompanyId}),and(buyer_company_id.eq.${targetCompanyId},supplier_company_id.eq.${mine.id})`)
    .maybeSingle();
  if (!open) {
    const { error } = await supabase.rpc("contact_company", {
      p_target_company_id: targetCompanyId,
      p_company_id: mine.id,
      p_body: `Bonjour,\n\nVotre entreprise nous intéresse et nous aimerions être mis en relation avec vous. Pouvez-vous nous dire quand vous êtes disponible pour échanger ?\n\n${mine.name}`,
    });
    if (error) return actionError(error);
    flushEmailsAfterResponse();
    revalidatePath("/dashboard/messages");
  }
  return { ok: true, message: "Votre demande est envoyée. La réponse arrivera dans votre messagerie." };
}

/** Couper (ou rétablir) les e-mails d'une conversation pour soi ; la notification sur le site reste. */
export async function setConversationEmails(conversationId: string, muted: boolean): Promise<ActionResult> {
  if (!z.uuid().safeParse(conversationId).success) return { ok: false, error: "Conversation introuvable." };
  const session = await getSession();
  if (!session) return { ok: false, error: "Connexion requise." };
  const supabase = await createClient();
  const { error } = muted
    ? await supabase.from("conversation_email_mutes").upsert({ user_id: session.userId, conversation_id: conversationId }, { onConflict: "user_id,conversation_id" })
    : await supabase.from("conversation_email_mutes").delete().eq("user_id", session.userId).eq("conversation_id", conversationId);
  if (error) return actionError(error);
  revalidatePath(`/dashboard/messages/${conversationId}`);
  return { ok: true };
}
