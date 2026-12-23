"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCompany } from "@/lib/auth";
import { logServerError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionResult } from "@/lib/validation";

const DAY = 86_400_000;
const answer = z.object({ id: z.uuid(), outcome: z.enum(["TALKED", "NO_ANSWER", "NOT_RELEVANT"]) });

/** Le client a vu ses retours (fenêtre ou encart) : date gardée pour le suivi de l'équipe. */
export async function markReturnsSeen(ids: string[]): Promise<void> {
  const list = z.array(z.uuid()).max(10).safeParse(ids);
  if (!list.success || !list.data.length) return;
  const session = await requireCompany();
  await createAdminClient().from("company_contacts").update({ seen_at: new Date().toISOString() }).eq("company_id", session.activeCompany.company.id).in("id", list.data).is("seen_at", null);
}

/** Suite donnée par le client : échange fait, pas intéressé, ou pas de réponse (le retour revient le lendemain). */
export async function answerReturn(id: string, outcome: "TALKED" | "NO_ANSWER" | "NOT_RELEVANT"): Promise<ActionResult> {
  const v = answer.safeParse({ id, outcome });
  if (!v.success) return { ok: false, error: "Action impossible." };
  const session = await requireCompany();
  const now = Date.now();
  const at = new Date(now).toISOString();
  const tomorrow = new Date(now + 20 * 3_600_000).toISOString();
  const { data, error } = await createAdminClient()
    .from("company_contacts")
    .update(outcome === "NO_ANSWER" ? { seen_at: at, snoozed_until: tomorrow, remind_at: new Date(now + 2 * DAY).toISOString() } : { seen_at: at, handled_at: at, outcome, remind_at: null })
    .eq("id", v.data.id)
    .eq("company_id", session.activeCompany.company.id)
    .select("id");
  if (error || !data?.length) {
    if (error) logServerError("campaign return answer", error);
    return { ok: false, error: "La réponse n'a pas pu être enregistrée. Réessayez." };
  }
  revalidatePath("/dashboard", "layout");
  return { ok: true };
}
