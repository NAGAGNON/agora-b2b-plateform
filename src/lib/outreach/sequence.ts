import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;

/**
 * Relances coupées (décision du fondateur, 24/12/2026) : une entreprise qui ne répond pas ne reçoit rien d'autre.
 * Un seul message par entreprise ; un second part seulement si elle répond qu'elle est intéressée (étape 4).
 */
export const FOLLOW_UPS: boolean = false;
/** Mention sous le premier message : l'entreprise sait qu'elle ne sera pas relancée. */
export const ONLY_ONE = "C'est le seul message que vous recevrez, sauf si vous nous répondez.";

/** Relances encore en file (préparées avant la coupure) : retirées, l'entreprise reste « contactée » une seule fois. */
export async function cancelFollowUps(db: Db): Promise<void> {
  if (FOLLOW_UPS) return;
  for (const step of [2, 3])
    await db
      .from("outreach_recipients")
      .update({ status: "SENT", sequence_step: step - 1, priority: 0, updated_at: new Date().toISOString() })
      .in("status", ["PENDING", "QUEUED"])
      .eq("sequence_step", step)
      .not("sent_at", "is", null);
}
