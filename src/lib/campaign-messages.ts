import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;
const NOBODY = "00000000-0000-0000-0000-000000000000";

/** Personnes dont les messages ne sont jamais un « retour » de campagne : l'entreprise elle-même et l'équipe LinkProB2B. */
export async function notAProspect(db: Db, companyId: string): Promise<string[]> {
  const [{ data: members }, { data: team }] = await Promise.all([
    db.from("company_members").select("user_id").eq("company_id", companyId),
    db.from("users").select("id").eq("is_internal", true),
  ]);
  return [...(members ?? []).map((m) => m.user_id), ...(team ?? []).map((u) => u.id)].filter((x): x is string => Boolean(x));
}

/** Conversations ouvertes par d'autres entreprises depuis une date. */
export async function incomingConversations(db: Db, companyId: string, since: string, excluded: string[]): Promise<number> {
  const { count } = await db
    .from("conversations")
    .select("id", { count: "exact", head: true })
    .or(`buyer_company_id.eq.${companyId},supplier_company_id.eq.${companyId}`)
    .gte("created_at", since)
    .not("created_by", "in", `(${excluded.join(",") || NOBODY})`);
  return count ?? 0;
}
