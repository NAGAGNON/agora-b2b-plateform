"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { getSession, requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { assistantTick, sharePhone, teamReply } from "@/lib/support-assistant";

/** Passage discret pendant que la personne est sur son espace (les règles sont toutes vérifiées côté serveur). */
export async function assistantPing(): Promise<void> {
  const session = await getSession();
  const companyId = session?.activeCompany?.company.id;
  if (!session || !companyId) return;
  after(() => assistantTick(session.userId, companyId).catch(() => "erreur"));
}

/** Admin : envoyer le numéro du fondateur dans la conversation (sur son accord explicite). */
export async function assistantSharePhone(fd: FormData): Promise<void> {
  await requireAdmin();
  const conv = String(fd.get("conversationId") ?? "");
  const phone = String(fd.get("phone") ?? "").trim();
  if (!/^[+\d][\d .]{7,19}$/.test(phone)) throw new Error("Numéro invalide");
  const db = createAdminClient();
  await db.from("platform_settings").upsert({ key: "private.assistant_phone", value: { phone } });
  await sharePhone(conv, phone);
  revalidatePath("/admin/assistant");
}

/** Admin : répondre soi-même dans une conversation de l'assistant. */
export async function assistantTeamReply(fd: FormData): Promise<void> {
  await requireAdmin();
  const conv = String(fd.get("conversationId") ?? "");
  const body = String(fd.get("body") ?? "").trim();
  if (body.length < 2 || body.length > 5000) throw new Error("Message vide");
  await teamReply(conv, body);
  revalidatePath("/admin/assistant");
}
